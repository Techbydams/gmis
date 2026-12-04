// ============================================================
// GMIS — platform-billing (school admin ↔ GMIS subscription)
// POST /platform-billing  Authorization: Bearer <TENANT user JWT>
// Body: { orgSlug, action: "status" | "checkout" | "verify" | "cancel", planId?, reference?, returnUrl? }
//
// Deploy with --no-verify-jwt: the caller's JWT belongs to the school's own
// Supabase project, so it is verified here against that project and the
// caller must be an active row in that school's admin_users.
// Students and staff can never reach billing details through this function.
// Secrets: PLATFORM_PAYSTACK_SECRET_KEY, PLATFORM_SERVICE_ROLE_KEY (or SUPABASE_*).
// ============================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { CORS_HEADERS, json, safeReturnUrl } from "../_shared/payments.ts";
import {
  PAYSTACK_PLAN_CURRENCIES, applyPayment, ensurePaystackPlan, masterClient, paystack,
  paystackSecret, planById, planByPaystackCode,
} from "../_shared/platformBilling.ts";

interface Org {
  id: string; slug: string; name: string; status: string; supabase_url: string | null;
  supabase_service_key: string | null; vault_service_key_id: string | null;
  access_override: string | null; billing_grace_days: number; plan_id: string | null; billing_email: string | null;
}

async function resolveCaller(master: SupabaseClient, slug: string, token: string) {
  const { data: org } = await master.from("organizations")
    .select("id, slug, name, status, supabase_url, supabase_service_key, vault_service_key_id, access_override, billing_grace_days, plan_id, billing_email")
    .eq("slug", slug).maybeSingle();
  if (!org || (org as Org).status !== "approved" || !(org as Org).supabase_url) return { error: json(404, { error: "School not found" }) };

  let key = (org as Org).supabase_service_key;
  if (!key && (org as Org).vault_service_key_id) {
    const { data } = await master.rpc("read_vault_secret", { p_secret_id: (org as Org).vault_service_key_id });
    key = typeof data === "string" ? data : null;
  }
  if (!key) return { error: json(500, { error: "School credentials are not configured" }) };

  const tenant = createClient((org as Org).supabase_url!, key, { auth: { persistSession: false } });
  const { data: auth } = await tenant.auth.getUser(token);
  const uid = auth?.user?.id;
  if (!uid) return { error: json(401, { error: "Sign in again to manage billing" }) };

  const { data: admin } = await tenant.from("admin_users")
    .select("id, email, full_name").eq("supabase_uid", uid).eq("is_active", true).maybeSingle();
  // Not an admin: respond like any other refusal, revealing nothing about billing.
  if (!admin) return { error: json(403, { error: "Only school administrators can manage this" }) };

  return { org: org as Org, tenant, admin: admin as { id: string; email: string | null; full_name: string | null }, email: auth.user!.email ?? null };
}

async function usage(tenant: SupabaseClient) {
  const count = async (table: string) => {
    const { count } = await tenant.from(table).select("id", { count: "exact", head: true });
    return count ?? 0;
  };
  const [students, staff] = await Promise.all([count("students"), count("lecturers")]);
  return { students, staff };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const master = masterClient();
  if (!master) return json(500, { error: "Missing platform configuration" });

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(401, { error: "Missing authorization bearer token" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Invalid JSON" }); }
  const slug   = String(body.orgSlug ?? "").toLowerCase().trim();
  const action = String(body.action ?? "status");
  if (!/^[a-z0-9-]{3,48}$/.test(slug)) return json(400, { error: "Invalid school" });

  const ctx = await resolveCaller(master, slug, token);
  if ("error" in ctx) return ctx.error;
  const { org, tenant, admin, email } = ctx;

  // ── status ────────────────────────────────────────────────
  if (action === "status") {
    const [{ data: access }, { data: sub }, { data: plans }, use] = await Promise.all([
      master.rpc("org_portal_access", { p_org_id: org.id }),
      master.from("org_subscriptions")
        .select("plan_id, status, billing_cycle, currency_code, amount_minor, current_period_end, last_payment_at, provider_subscription_code, source")
        .eq("org_id", org.id).maybeSingle(),
      master.from("subscription_plans")
        .select("id, name, plan_key, billing_cycle, currency_code, currency_minor_units, price_minor, max_students, max_lecturers, description, sort_order")
        .eq("is_active", true).order("sort_order").order("price_minor"),
      usage(tenant),
    ]);
    const planId = (sub as any)?.plan_id ?? org.plan_id;
    const current = planId ? await planById(master, planId) : null;
    const reason = org.access_override === "locked" ? "locked"
      : org.access_override === "open" ? "complimentary"
      : access === "open" ? "paid" : "payment_required";
    return json(200, {
      access, reason,
      graceDays: org.billing_grace_days,
      subscription: sub ? {
        status: (sub as any).status, cycle: (sub as any).billing_cycle, currency: (sub as any).currency_code,
        amountMinor: (sub as any).amount_minor, periodEnd: (sub as any).current_period_end,
        lastPaymentAt: (sub as any).last_payment_at, autoRenew: Boolean((sub as any).provider_subscription_code) && (sub as any).status === "active",
        source: (sub as any).source,
      } : null,
      plan: current ? { id: current.id, name: current.name, maxStudents: current.max_students, maxStaff: current.max_lecturers } : null,
      plans: plans ?? [],
      usage: use,
      billingConfigured: Boolean(paystackSecret()),
    });
  }

  // ── checkout: start (or change) a recurring subscription ──
  if (action === "checkout") {
    if (org.access_override === "locked") return json(409, { error: "This portal is locked. Contact GMIS support." });
    const plan = await planById(master, String(body.planId ?? ""));
    if (!plan || !plan.is_active) return json(404, { error: "That plan is not available" });
    if (!PAYSTACK_PLAN_CURRENCIES.has(plan.currency_code)) {
      return json(400, { error: `Online card billing is not available in ${plan.currency_code} yet. Contact GMIS to pay by invoice.` });
    }
    const payer = (admin.email || email || "").trim().toLowerCase();
    if (!payer) return json(400, { error: "Your admin account has no e-mail address" });
    const use = await usage(tenant);
    if (plan.max_students != null && use.students > plan.max_students) {
      return json(400, { error: `You have ${use.students} students; ${plan.name} allows ${plan.max_students}. Pick a larger plan.` });
    }
    try {
      const planCode = await ensurePaystackPlan(master, plan);
      const reference = `GMIS-SUB-${slug}-${crypto.randomUUID().slice(0, 8)}`.toUpperCase();
      const callback = safeReturnUrl(body.returnUrl) ?? `https://${slug}.gmis.app/billing`;
      const tx = await paystack("/transaction/initialize", {
        method: "POST",
        body: {
          email: payer, amount: plan.price_minor, currency: plan.currency_code, plan: planCode, reference,
          callback_url: callback,
          metadata: { kind: "gmis_subscription", org_id: org.id, plan_id: plan.id, slug },
        },
      });
      await master.from("organizations").update({ billing_email: payer }).eq("id", org.id);
      return json(200, { url: tx?.authorization_url, reference });
    } catch (e) {
      return json(502, { error: e instanceof Error && e.message === "billing_not_configured"
        ? "Online billing is not switched on yet. Contact GMIS." : "Could not start checkout. Try again." });
    }
  }

  // ── verify: confirm a checkout as soon as the admin returns ──
  if (action === "verify") {
    const reference = String(body.reference ?? "").trim();
    if (!/^GMIS-SUB-[A-Z0-9-]{3,80}$/.test(reference)) return json(400, { error: "Invalid reference" });
    try {
      const tx = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
      if (tx?.status !== "success") return json(200, { paid: false, message: "Payment not confirmed yet" });
      const meta = (tx?.metadata ?? {}) as Record<string, unknown>;
      if (meta.org_id !== org.id) return json(403, { error: "That payment belongs to another school" });
      const plan = (meta.plan_id ? await planById(master, String(meta.plan_id)) : null)
        ?? (tx?.plan?.plan_code ? await planByPaystackCode(master, tx.plan.plan_code) : null);
      if (!plan) return json(400, { error: "Unknown plan on payment" });
      if (Number(tx.amount) < plan.price_minor || String(tx.currency).toUpperCase() !== plan.currency_code) {
        return json(400, { error: "Payment amount does not match the plan" });
      }
      await applyPayment(master, {
        eventKey: `charge.success:${reference}`, event: "charge.success", orgId: org.id, plan, reference,
        amountMinor: Number(tx.amount), currency: plan.currency_code, paidAt: new Date(tx.paid_at ?? Date.now()),
        customerCode: tx?.customer?.customer_code ?? null,
      });
      return json(200, { paid: true, message: "Payment confirmed. Your portal is open." });
    } catch {
      return json(502, { error: "Could not confirm the payment yet. It will update automatically." });
    }
  }

  // ── cancel: stop auto-renewal (access runs to the end of the paid period) ──
  if (action === "cancel") {
    const { data: sub } = await master.from("org_subscriptions").select("provider_subscription_code").eq("org_id", org.id).maybeSingle();
    const { data: sec } = await master.from("org_billing_secrets").select("provider_email_token").eq("org_id", org.id).maybeSingle();
    const code = (sub as any)?.provider_subscription_code, tok = (sec as any)?.provider_email_token;
    if (!code || !tok) return json(400, { error: "There is no automatic renewal to cancel" });
    try {
      await paystack("/subscription/disable", { method: "POST", body: { code, token: tok } });
      await master.from("org_subscriptions").update({ status: "non_renewing", updated_at: new Date().toISOString() }).eq("org_id", org.id);
      return json(200, { ok: true, message: "Automatic renewal is off. Access continues until the end of the paid period." });
    } catch {
      return json(502, { error: "Could not cancel right now. Try again." });
    }
  }

  return json(400, { error: "Unknown action" });
});
