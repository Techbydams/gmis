// ============================================================
// GMIS — Hosted checkout for a pending fee payment (Phase 6b)
// Path: supabase/functions/create-payment-checkout/index.ts
// Deployed on the Platform Master Project, like verify-payment.
//
//   POST /create-payment-checkout   Authorization: Bearer <tenant user JWT>
//   body: { orgSlug, reference, returnUrl }
//
// The invoice must already exist (initiate_student_payment). This function
// only opens the gateway's hosted page for it: Paystack, Flutterwave or
// Stripe Checkout. The amount, currency and gateway are read from the
// server-side invoice; the client supplies none of them. Returns { url }.
// Completion is confirmed only by verify-payment.
// ============================================================

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  corsHeaders, ONLINE_GATEWAYS, type Gateway, callerOwnsPayment, gatewayAmount, json, loadGateway, safeReturnUrl, tenantFromSlug,
} from "../_shared/payments.ts";

serve(async (req) => {
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, req.headers.get("origin") ?? undefined);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req.headers.get("origin") ?? undefined) });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return respond(400, { error: "Invalid JSON" }); }
  const slug = String(body.orgSlug ?? "").trim().toLowerCase();
  const reference = String(body.reference ?? "").trim();
  const returnBase = safeReturnUrl(body.returnUrl);
  if (!slug || !/^GMIS-[A-F0-9]{32}$/.test(reference)) return respond(400, { error: "orgSlug and a valid reference are required" });
  if (!returnBase) return respond(400, { error: "returnUrl must be a GMIS portal or app address" });

  const t = await tenantFromSlug(slug);
  if ("error" in t) return t.error;
  const db = t.db;

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return respond(401, { error: "Missing authorization bearer token" });
  const { data: auth } = await db.auth.getUser(token);
  const uid = auth?.user?.id;
  if (!uid) return respond(401, { error: "Invalid user session" });

  const { data: p } = await db.from("student_payments")
    .select("id, student_id, amount, currency_code, gateway, status, reference, fee_types(name)")
    .eq("reference", reference).maybeSingle();
  if (!p || !(await callerOwnsPayment(db, uid, p.student_id))) return respond(404, { error: "Payment not found" });
  if (p.status !== "pending") return respond(409, { error: `Payment is already ${p.status}` });
  const gateway = String(p.gateway) as Gateway;
  if (!ONLINE_GATEWAYS.includes(gateway)) return respond(409, { error: "This payment does not use an online gateway" });

  const cfg = await loadGateway(db, gateway);
  const secret = String(cfg?.secrets.secret_key ?? "").trim();
  if (!cfg?.enabled || !secret) return respond(409, { error: `${gateway} is not set up for this school` });

  const { data: student } = await db.from("students").select("email, first_name, last_name").eq("id", p.student_id).maybeSingle();
  const email = String(student?.email ?? auth.user?.email ?? "").trim();
  if (!email) return respond(409, { error: "The learner needs an email address on file to pay online" });

  const currency = String(p.currency_code).toUpperCase();
  const amount = gatewayAmount(gateway, Number(p.amount), currency);
  const title = String((p as any).fee_types?.name ?? "School fees").slice(0, 120);
  const ret = new URL(returnBase);
  ret.searchParams.set("ref", reference);
  const returnUrl = ret.toString();

  let url: string | null = null;
  let checkoutRef: string | null = null;

  if (gateway === "paystack") {
    const r = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, amount, currency, reference, callback_url: returnUrl }),
    });
    const j = await r.json().catch(() => null);
    url = j?.data?.authorization_url ?? null;
  } else if (gateway === "flutterwave") {
    const r = await fetch("https://api.flutterwave.com/v3/payments", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        tx_ref: reference, amount, currency, redirect_url: returnUrl,
        customer: { email, name: `${student?.first_name ?? ""} ${student?.last_name ?? ""}`.trim() },
        customizations: { title },
      }),
    });
    const j = await r.json().catch(() => null);
    url = j?.data?.link ?? null;
  } else {
    const form = new URLSearchParams({
      mode: "payment",
      success_url: returnUrl,
      cancel_url: returnUrl,
      client_reference_id: reference,
      customer_email: email,
      "metadata[reference]": reference,
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": currency.toLowerCase(),
      "line_items[0][price_data][unit_amount]": String(amount),
      "line_items[0][price_data][product_data][name]": title,
    });
    const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": reference },
      body: form,
    });
    const j = await r.json().catch(() => null);
    url = j?.url ?? null;
    checkoutRef = j?.id ?? null;
  }

  if (!url) return respond(502, { error: "The payment provider did not open a checkout. Try again shortly." });
  if (checkoutRef) await db.from("student_payments").update({ checkout_ref: checkoutRef }).eq("id", p.id).eq("status", "pending");
  return respond(200, { url, gateway, reference });
});
