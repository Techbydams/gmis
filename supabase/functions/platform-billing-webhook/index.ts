// ============================================================
// GMIS — platform-billing-webhook (Paystack → GMIS subscriptions)
// Set as the webhook URL on the DAMS Paystack account (NOT a school's).
// Deploy with --no-verify-jwt; every request must carry a valid
// x-paystack-signature (HMAC-SHA512 of the raw body with
// PLATFORM_PAYSTACK_SECRET_KEY). Events are idempotent via billing_events.
//
// charge.success          → payment applied, portal opens (unless master-locked)
// subscription.create     → store subscription code + email token (server-only)
// invoice.payment_failed  → status 'attention' (portal stays open until period end + grace)
// subscription.not_renew  → status 'non_renewing'
// subscription.disable    → status 'cancelled'
// Platform owners are e-mailed for payments and failures.
// ============================================================

import { CORS_HEADERS, hmacHex, json, timingSafeEqual } from "../_shared/payments.ts";
import { applyPayment, masterClient, paystackSecret, planById, planByPaystackCode } from "../_shared/platformBilling.ts";
import { detailEmail, platformNotifyRecipients, sendEmail } from "../_shared/email.ts";

type Any = Record<string, any>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const secret = paystackSecret();
  const master = masterClient();
  if (!secret || !master) return json(500, { error: "Billing not configured" });

  const raw = await req.text();
  const sig = (req.headers.get("x-paystack-signature") || "").toLowerCase();
  if (!sig || !timingSafeEqual(await hmacHex("SHA-512", secret, raw), sig)) {
    return json(401, { error: "Invalid signature" });
  }

  let evt: Any;
  try { evt = JSON.parse(raw); } catch { return json(400, { error: "Invalid JSON" }); }
  const event = String(evt?.event ?? "");
  const d: Any = evt?.data ?? {};

  // Find the school: our metadata first, then Paystack customer / subscription codes.
  const findOrgId = async (): Promise<string | null> => {
    const metaOrg = d?.metadata?.org_id;
    if (metaOrg && d?.metadata?.kind === "gmis_subscription") return String(metaOrg);
    const subCode  = d?.subscription_code ?? d?.subscription?.subscription_code;
    const custCode = d?.customer?.customer_code;
    if (subCode) {
      const { data } = await master.from("org_subscriptions").select("org_id").eq("provider_subscription_code", subCode).maybeSingle();
      if (data?.org_id) return data.org_id;
    }
    if (custCode) {
      const { data } = await master.from("org_subscriptions").select("org_id").eq("provider_customer_code", custCode).maybeSingle();
      if (data?.org_id) return data.org_id;
    }
    return null;
  };

  const log = async (key: string, orgId: string | null, outcome: string, detail: string) => {
    await master.from("billing_events").insert({
      provider: "paystack", event_key: key, event, org_id: orgId, reference: d?.reference ?? null,
      amount_minor: typeof d?.amount === "number" ? d.amount : null,
      currency_code: d?.currency ? String(d.currency).toUpperCase() : null, outcome, detail: detail.slice(0, 500),
    }).then(() => {}, () => {});
  };

  const notify = async (orgId: string, title: string, intro: string, rows: [string, unknown][]) => {
    const { data: org } = await master.from("organizations").select("name, slug").eq("id", orgId).maybeSingle();
    const mail = detailEmail(title, intro, [["School", org?.name], ["Portal", org ? `${org.slug}.gmis.app` : ""], ...rows],
      { label: "Open the platform console", url: "https://gmis.app/console/dashboard" });
    await sendEmail({ to: platformNotifyRecipients(), subject: `${title}: ${org?.name ?? "school"}`, ...mail });
  };

  try {
    const orgId = await findOrgId();

    if (event === "charge.success") {
      // Only subscription charges belong here (school fee payments go to the school's own account).
      const isOurs = d?.metadata?.kind === "gmis_subscription" || Boolean(d?.plan?.plan_code);
      if (!isOurs || !orgId) { await log(`ignored:${event}:${d?.reference}`, orgId, "ignored", "Not a GMIS subscription charge"); return json(200, { ok: true }); }
      const plan = (d?.metadata?.plan_id ? await planById(master, String(d.metadata.plan_id)) : null)
        ?? (d?.plan?.plan_code ? await planByPaystackCode(master, d.plan.plan_code) : null);
      if (!plan) { await log(`noplan:${d?.reference}`, orgId, "rejected", "Unknown plan"); return json(200, { ok: true }); }
      const currency = String(d?.currency ?? "").toUpperCase();
      if (Number(d?.amount) < plan.price_minor || currency !== plan.currency_code) {
        await log(`mismatch:${d?.reference}`, orgId, "rejected", `Amount/currency mismatch: ${d?.amount} ${currency}`);
        return json(200, { ok: true });
      }
      const fresh = await applyPayment(master, {
        eventKey: `charge.success:${d.reference}`, event, orgId, plan, reference: String(d.reference),
        amountMinor: Number(d.amount), currency, paidAt: new Date(d?.paid_at ?? Date.now()),
        customerCode: d?.customer?.customer_code ?? null,
      });
      if (fresh) {
        await notify(orgId, "Subscription payment received", "A school paid for GMIS. Its portal is open (unless you locked it).",
          [["Plan", plan.name], ["Amount", `${currency} ${(Number(d.amount) / 10 ** (plan.currency_minor_units ?? 2)).toFixed(plan.currency_minor_units ?? 2)}`], ["Reference", d.reference]]);
      }
      return json(200, { ok: true });
    }

    if (!orgId) { await log(`unmatched:${event}:${d?.subscription_code ?? d?.id ?? crypto.randomUUID()}`, null, "ignored", "No matching school"); return json(200, { ok: true }); }

    if (event === "subscription.create") {
      await master.from("org_subscriptions").upsert({
        org_id: orgId, provider: "paystack", provider_subscription_code: d?.subscription_code ?? null,
        provider_customer_code: d?.customer?.customer_code ?? null, status: "active",
        ...(d?.next_payment_date ? { current_period_end: d.next_payment_date } : {}),
        updated_at: new Date().toISOString(),
      }, { onConflict: "org_id" });
      if (d?.email_token) {
        await master.from("org_billing_secrets").upsert({ org_id: orgId, provider_email_token: d.email_token, updated_at: new Date().toISOString() }, { onConflict: "org_id" });
      }
      await log(`subscription.create:${d?.subscription_code}`, orgId, "processed", "Auto-renewal set up");
      return json(200, { ok: true });
    }

    if (event === "invoice.payment_failed") {
      await master.from("org_subscriptions").update({ status: "attention", last_failure_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("org_id", orgId);
      await log(`invoice.payment_failed:${d?.invoice_code ?? d?.id}`, orgId, "processed", "Renewal charge failed");
      await notify(orgId, "Subscription renewal failed", "Paystack could not charge this school's card. The portal stays open until the paid period plus grace ends.",
        [["Invoice", d?.invoice_code ?? ""], ["Next attempt / due", d?.subscription?.next_payment_date ?? ""]]);
      return json(200, { ok: true });
    }

    if (event === "subscription.not_renew" || event === "subscription.disable") {
      const status = event === "subscription.disable" ? "cancelled" : "non_renewing";
      await master.from("org_subscriptions").update({ status, updated_at: new Date().toISOString() }).eq("org_id", orgId);
      await log(`${event}:${d?.subscription_code}:${d?.status ?? ""}`, orgId, "processed", `Subscription ${status}`);
      return json(200, { ok: true });
    }

    await log(`other:${event}:${d?.id ?? crypto.randomUUID()}`, orgId, "ignored", "Event not used");
    return json(200, { ok: true });
  } catch (e) {
    // 500 makes Paystack retry; idempotency keys make the retry safe.
    if (Deno.env.get("GMIS_DEBUG") === "1") console.error("platform-billing-webhook", e);
    return json(500, { error: "Processing failed" });
  }
});
