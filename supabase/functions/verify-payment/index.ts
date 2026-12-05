// ============================================================
// GMIS — Server-Side Payment Verification Edge Function
// Path: supabase/functions/verify-payment/index.ts
// Deployed on Platform Master Project (arbgvtpjcvfcckepdhef)
//
// Gateways: Paystack, Flutterwave, Stripe (Phase 6b). Bank transfers are
// approved by an admin in the app (review_bank_transfer), never here.
//
// Callers:
//   * App (JWT):  POST ?org=<slug>  body { reference }   Authorization: Bearer <tenant JWT>
//   * Webhooks:   POST ?org=<slug>  signed by the gateway:
//       Paystack    x-paystack-signature = HMAC-SHA512(webhook_secret || secret_key, rawBody)
//       Flutterwave verif-hash           = the school's configured secret hash (webhook_secret)
//       Stripe      stripe-signature     = t=<ts>,v1=HMAC-SHA256(webhook_secret, "<ts>.<rawBody>"), 5 min tolerance
//
// TRUST MODEL (see migrations/phase0/PAYMENT_ARCHITECTURE.md): the tenant
// is resolved server-side from the slug; secrets come from the tenant's
// server-only payment_gateway_secrets; amount, currency, gateway and owner
// come from the student_payments invoice; every success is re-confirmed
// with the gateway's own API before the atomic pending → success update.
// ============================================================

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  corsHeaders, type Gateway, callerOwnsPayment, gatewayAmount, hmacHex, json, loadGateway, tenantFromSlug,
  timingSafeEqual, writeAudit,
} from "../_shared/payments.ts";

const STRIPE_TOLERANCE_SECONDS = 300;

interface Confirmed {
  ok: boolean;              // gateway says paid
  failed: boolean;          // gateway says definitively failed/abandoned
  status: string;
  amount: number;           // in the gateway's own unit (see gatewayAmount)
  currency: string;
  reference: string;        // our reference as the gateway reports it
  gatewayId: string;
  email: string;
  raw: unknown;
}

async function confirmWithGateway(gateway: Gateway, secret: string, reference: string, checkoutRef: string | null): Promise<Confirmed | null> {
  if (gateway === "paystack") {
    const r = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${secret}` } });
    const j = await r.json().catch(() => null);
    const tx = j?.data;
    if (!r.ok || !j?.status || !tx) return null;
    return {
      ok: tx.status === "success", failed: tx.status === "failed" || tx.status === "abandoned", status: String(tx.status),
      amount: Number(tx.amount || 0), currency: String(tx.currency || "").toUpperCase(),
      reference: String(tx.reference || ""), gatewayId: String(tx.id || tx.reference || reference),
      email: String(tx.customer?.email ?? "").trim().toLowerCase(), raw: tx,
    };
  }
  if (gateway === "flutterwave") {
    const r = await fetch(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${secret}` } });
    const j = await r.json().catch(() => null);
    const tx = j?.data;
    if (!r.ok || j?.status !== "success" || !tx) return null;
    return {
      ok: tx.status === "successful", failed: tx.status === "failed" || tx.status === "cancelled", status: String(tx.status),
      amount: Math.round(Number(tx.amount || 0) * 100) / 100, currency: String(tx.currency || "").toUpperCase(),
      reference: String(tx.tx_ref || ""), gatewayId: String(tx.id || reference),
      email: String(tx.customer?.email ?? "").trim().toLowerCase(), raw: tx,
    };
  }
  // Stripe Checkout
  if (!checkoutRef) return null;
  const r = await fetch(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(checkoutRef)}`,
    { headers: { Authorization: `Bearer ${secret}` } });
  const s = await r.json().catch(() => null);
  if (!r.ok || !s?.id) return null;
  return {
    ok: s.payment_status === "paid" && s.status === "complete", failed: s.status === "expired", status: `${s.status}/${s.payment_status}`,
    amount: Number(s.amount_total || 0), currency: String(s.currency || "").toUpperCase(),
    reference: String(s.client_reference_id || ""), gatewayId: String(s.payment_intent || s.id),
    email: String(s.customer_details?.email ?? "").trim().toLowerCase(), raw: s,
  };
}

/** Identify a webhook, check its signature, and return the reference it is about. */
async function readWebhook(req: Request, rawBody: string, body: any, secrets: (g: Gateway) => Promise<Record<string, string> | null>):
  Promise<{ gateway: Gateway; reference: string; checkoutRef: string | null; ignore?: string } | { error: Response } | null> {
  const paystackSig = req.headers.get("x-paystack-signature");
  const flwHash = req.headers.get("verif-hash");
  const stripeSig = req.headers.get("stripe-signature");

  if (paystackSig) {
    const s = await secrets("paystack");
    const key = String(s?.webhook_secret || s?.secret_key || "").trim();
    if (!key || !timingSafeEqual((await hmacHex("SHA-512", key, rawBody)).toLowerCase(), paystackSig.toLowerCase())) {
      return { error: json(401, { error: "Invalid webhook signature" }) };
    }
    return { gateway: "paystack", reference: String(body?.data?.reference ?? ""), checkoutRef: null,
             ignore: body?.event !== "charge.success" ? String(body?.event) : undefined };
  }
  if (flwHash) {
    const s = await secrets("flutterwave");
    const key = String(s?.webhook_secret ?? "").trim();
    if (!key || !timingSafeEqual(key, flwHash.trim())) return { error: json(401, { error: "Invalid webhook signature" }) };
    return { gateway: "flutterwave", reference: String(body?.data?.tx_ref ?? body?.txRef ?? ""), checkoutRef: null,
             ignore: body?.event && body.event !== "charge.completed" ? String(body.event) : undefined };
  }
  if (stripeSig) {
    const s = await secrets("stripe");
    const key = String(s?.webhook_secret ?? "").trim();
    const parts = Object.fromEntries(stripeSig.split(",").map((kv) => kv.split("=") as [string, string]));
    const ts = Number(parts.t);
    const v1s = stripeSig.split(",").filter((kv) => kv.startsWith("v1=")).map((kv) => kv.slice(3));
    if (!key || !ts || !v1s.length) return { error: json(401, { error: "Invalid webhook signature" }) };
    if (Math.abs(Date.now() / 1000 - ts) > STRIPE_TOLERANCE_SECONDS) return { error: json(401, { error: "Stale webhook" }) };
    const expected = await hmacHex("SHA-256", key, `${parts.t}.${rawBody}`);
    if (!v1s.some((v) => timingSafeEqual(expected, v.toLowerCase()))) return { error: json(401, { error: "Invalid webhook signature" }) };
    const obj = body?.data?.object ?? {};
    const handled = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];
    return { gateway: "stripe", reference: String(obj.client_reference_id ?? ""), checkoutRef: obj.id ? String(obj.id) : null,
             ignore: handled.includes(body?.type) ? undefined : String(body?.type) };
  }
  return null;
}

serve(async (req: Request) => {
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, req.headers.get("origin") ?? undefined);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req.headers.get("origin") ?? undefined) });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });

  const rawBody = await req.text();
  let body: any = {};
  try { body = JSON.parse(rawBody || "{}"); } catch { return respond(400, { error: "Invalid JSON payload" }); }

  const slug = String(new URL(req.url).searchParams.get("org") || body.orgSlug || body.slug || "").trim().toLowerCase();
  if (!slug) return respond(400, { error: "orgSlug is required" });
  const t = await tenantFromSlug(slug);
  if ("error" in t) return t.error;
  const db = t.db;

  // ── 1. Authenticate: gateway webhook signature, or tenant user JWT ──
  const hook = await readWebhook(req, rawBody, body, async (g) => (await loadGateway(db, g))?.secrets ?? null);
  if (hook && "error" in hook) return hook.error;
  if (hook?.ignore) return respond(200, { ignored: true, event: hook.ignore });

  const isWebhook = !!hook;
  const callerKind = isWebhook ? "webhook" : "jwt";
  let callerUid: string | null = null;
  if (!isWebhook) {
    const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return respond(401, { error: "Missing authorization bearer token" });
    const { data: authData, error } = await db.auth.getUser(token);
    callerUid = authData?.user?.id ?? null;
    if (error || !callerUid) return respond(401, { error: "Invalid user session" });
  }

  const reference = String(isWebhook ? hook!.reference : body.reference ?? "").trim();
  if (!reference) return respond(400, { error: "reference is required" });

  // ── 2. Load the server-side invoice ──
  const { data: payment } = await db.from("student_payments")
    .select("id, student_id, amount, reference, status, gateway, currency_code, checkout_ref")
    .eq("reference", reference).maybeSingle();
  if (!payment) return respond(404, { error: "Payment reference not found" });
  const gateway = String(payment.gateway ?? "paystack").toLowerCase() as Gateway;

  if (callerUid && !(await callerOwnsPayment(db, callerUid, payment.student_id))) {
    await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "rejected", detail: "Caller does not own this payment record" });
    return respond(403, { error: "Forbidden: caller does not own this payment record" });
  }
  if (payment.status === "success") return respond(200, { success: true, status: "success", already_verified: true, reference });
  if (payment.status !== "pending") return respond(409, { error: `Cannot verify payment in state '${payment.status}'` });
  if (!["paystack", "flutterwave", "stripe"].includes(gateway) || (isWebhook && hook!.gateway !== gateway)) {
    await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "rejected", detail: "Payment gateway mismatch" });
    return respond(409, { error: "Payment gateway mismatch" });
  }
  const checkoutRef = payment.checkout_ref ?? hook?.checkoutRef ?? null;
  if (gateway === "stripe" && hook?.checkoutRef && payment.checkout_ref && hook.checkoutRef !== payment.checkout_ref) {
    return respond(409, { error: "Checkout session mismatch" });
  }

  // ── 3. Re-confirm with the gateway's own API ──
  const cfg = await loadGateway(db, gateway);
  const secret = String(cfg?.secrets.secret_key ?? "").trim();
  if (!cfg?.enabled || !secret) return respond(409, { error: `${gateway} is not enabled for this institution` });

  const tx = await confirmWithGateway(gateway, secret, reference, checkoutRef);
  if (!tx) {
    await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "rejected", detail: "Gateway verification request failed" });
    return respond(502, { error: "Gateway verification failed" });
  }
  if (!tx.ok) {
    if (tx.failed) await db.from("student_payments").update({ status: "failed" }).eq("id", payment.id).eq("status", "pending");
    await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "rejected",
      detail: `Gateway status ${tx.status}`, gatewayStatus: tx.status, amountMinor: tx.amount, currencyCode: tx.currency });
    return respond(400, { error: `Transaction not successful (${tx.status})`, status: tx.status });
  }

  const expectedCurrency = String(payment.currency_code ?? "").toUpperCase();
  const expectedAmount = gatewayAmount(gateway, Number(payment.amount), expectedCurrency);
  if (tx.reference !== reference || tx.amount !== expectedAmount || tx.currency !== expectedCurrency) {
    await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "rejected",
      detail: "Gateway reference/amount/currency mismatch against server invoice",
      gatewayStatus: tx.status, amountMinor: tx.amount, currencyCode: tx.currency });
    return respond(400, { error: "Payment reference, amount or currency mismatch against server invoice" });
  }

  // Paystack webhooks additionally match the verified customer email to the learner (Phase 0 rule).
  if (isWebhook && gateway === "paystack") {
    const { data: student } = await db.from("students").select("email").eq("id", payment.student_id).maybeSingle();
    const studentEmail = String(student?.email ?? "").trim().toLowerCase();
    if (!studentEmail || studentEmail !== tx.email) {
      await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind: "webhook", outcome: "rejected",
        detail: "Verified customer email does not match payment owner", gatewayStatus: tx.status });
      return respond(403, { error: "Verified transaction owner does not match payment record" });
    }
  }

  // ── 4. Atomic pending → success ──
  const { data: updated, error: updErr } = await db.from("student_payments")
    .update({
      status: "success",
      paystack_ref: tx.gatewayId,           // legacy column name: holds any gateway's transaction id
      paid_at: new Date().toISOString(),
      verified_at: new Date().toISOString(),
      gateway_payload_hash: await hmacHex("SHA-512", secret, JSON.stringify(tx.raw)),
    })
    .eq("id", payment.id).eq("status", "pending")
    .select("id, reference, status, paid_at").maybeSingle();

  if (updErr || !updated) {
    await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "rejected", detail: "Concurrent finalization conflict" });
    return respond(409, { error: "Payment already finalized concurrently" });
  }
  await writeAudit(db, { paymentId: payment.id, reference, gateway, callerKind, outcome: "verified",
    detail: "Verified and finalized", gatewayStatus: tx.status, amountMinor: tx.amount, currencyCode: tx.currency });
  return respond(200, { success: true, payment: updated });
});
