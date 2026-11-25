// ============================================================
// GMIS — Server-Side Payment Verification Edge Function
// Path: supabase/functions/verify-payment/index.ts
// Deployed on Platform Master Project (arbgvtpjcvfcckepdhef)
//
// TRUST MODEL (see migrations/phase0/PAYMENT_ARCHITECTURE.md):
//   * The browser only sends an institution SLUG (a public identifier),
//     a transaction REFERENCE and a JWT / signed Paystack webhook.
//   * The institution is resolved SERVER-SIDE from the master
//     `organizations` table. The tenant URL and service-role key are
//     read from that trusted mapping (plaintext column or Vault), never
//     from the request.
//   * Gateway secrets are read from the tenant's server-only
//     `payment_gateway_secrets` table with the tenant SERVICE ROLE key.
//   * Amount, currency, gateway and payment ownership are derived from
//     tenant DB rows + a direct Paystack API verification. No browser-
//     supplied price, status or ownership is ever trusted.
// ============================================================

import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

async function hmacSha512Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

type AuditInput = {
  tenantAdmin: any;
  paymentId?: string | null;
  reference: string;
  callerKind: "jwt" | "webhook";
  outcome: "verified" | "rejected" | "already_verified";
  detail: string;
  gateway?: string;
  gatewayStatus?: string | null;
  amountMinor?: number | null;
  currencyCode?: string | null;
};

async function writeAudit({
  tenantAdmin, paymentId, reference, callerKind, outcome, detail,
  gateway = "paystack", gatewayStatus = null, amountMinor = null, currencyCode = null,
}: AuditInput) {
  try {
    await tenantAdmin.from("payment_verification_logs").insert({
      payment_id: paymentId ?? null,
      reference,
      gateway,
      gateway_status: gatewayStatus,
      amount_minor: amountMinor,
      currency_code: currencyCode,
      caller_kind: callerKind,
      outcome,
      detail: String(detail).slice(0, 500),
    });
  } catch {
    // Auditing must never turn a successful verification into a failure;
    // the atomic payment UPDATE remains the authoritative result.
  }
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });

  const masterUrl = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const masterKey = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!masterUrl || !masterKey) return json(500, { error: "Missing platform configuration" });

  const masterDb = createClient(masterUrl, masterKey, { auth: { persistSession: false } });
  const rawBody = await req.text();
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(rawBody || "{}");
  } catch {
    return json(400, { error: "Invalid JSON payload" });
  }

  const reqUrl = new URL(req.url);
  // Slug is a PUBLIC identifier. It is resolved server-side against the
  // trusted master mapping; the caller cannot supply a tenant URL or key.
  const orgSlug = String(
    reqUrl.searchParams.get("org") || body.orgSlug || body.slug || "",
  ).trim().toLowerCase();

  const paystackSig = req.headers.get("x-paystack-signature") || "";
  const isWebhook = Boolean(paystackSig);

  const reference = String(
    isWebhook
      ? ((body.data as Record<string, unknown> | undefined)?.reference ?? "")
      : (body.reference ?? ""),
  ).trim();

  if (!orgSlug || !reference) {
    return json(400, { error: "orgSlug and reference are required" });
  }

  // ── 1. Resolve organization + tenant service credentials ──
  const { data: org, error: orgErr } = await masterDb
    .from("organizations")
    .select("id, slug, status, supabase_url, supabase_service_key, vault_service_key_id")
    .eq("slug", orgSlug)
    .maybeSingle();

  if (orgErr || !org || org.status !== "approved" || !org.supabase_url) {
    return json(404, { error: "Approved organization portal not found" });
  }

  let tenantServiceKey = (org as any).supabase_service_key as string | null;
  if (!tenantServiceKey && (org as any).vault_service_key_id) {
    const { data: vaultRow } = await masterDb
      .from("vault.decrypted_secrets" as any)
      .select("decrypted_secret")
      .eq("id", (org as any).vault_service_key_id)
      .maybeSingle();
    tenantServiceKey = (vaultRow as any)?.decrypted_secret ?? null;

    if (!tenantServiceKey) {
      const { data: rpcSecret } = await masterDb.rpc("read_vault_secret", {
        p_secret_id: (org as any).vault_service_key_id,
      });
      tenantServiceKey = typeof rpcSecret === "string" ? rpcSecret : null;
    }
  }

  if (!tenantServiceKey) {
    return json(500, { error: "Tenant service credentials are not configured on master Vault" });
  }

  const tenantAdmin = createClient(org.supabase_url, tenantServiceKey, {
    auth: { persistSession: false },
  });

  // ── 2. Load server-only gateway configuration ────────────
  const { data: gwRow } = await tenantAdmin
    .from("payment_gateways")
    .select("id, gateway, is_enabled")
    .eq("gateway", "paystack")
    .maybeSingle();

  if (!gwRow?.id || !gwRow.is_enabled) {
    return json(409, { error: "Paystack is not enabled for this institution" });
  }

  const { data: secRow } = await tenantAdmin
    .from("payment_gateway_secrets")
    .select("credentials")
    .eq("gateway_id", gwRow.id)
    .maybeSingle();

  const credentials = ((secRow as any)?.credentials ?? {}) as Record<string, unknown>;
  const secretKey = String(credentials.secret_key ?? "").trim();
  // Paystack signs webhooks with the webhook secret when configured,
  // otherwise with the secret key. Never exposed to clients.
  const webhookSecret = String(credentials.webhook_secret ?? "").trim() || secretKey;

  if (!secretKey) {
    // Plaintext org_settings.paystack_secret_key is deliberately NOT read
    // here: the Phase 0 migration scrubs it into payment_gateway_secrets.
    return json(500, { error: "Paystack secret key is not configured for this institution" });
  }

  // ── 3. Authenticate BEFORE exposing any payment data ─────
  // Webhook: constant-time HMAC-SHA512 verification of the raw body.
  // JWT: verify the bearer token against the TENANT auth project.
  let callerUid: string | null = null;
  if (isWebhook) {
    const expectedSig = await hmacSha512Hex(webhookSecret, rawBody);
    if (!timingSafeEqualHex(expectedSig.toLowerCase(), paystackSig.toLowerCase())) {
      return json(401, { error: "Invalid webhook signature" });
    }
    if (body.event !== "charge.success") {
      return json(200, { ignored: true, event: body.event });
    }
  } else {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) return json(401, { error: "Missing authorization bearer token" });

    const { data: authData, error: userErr } = await tenantAdmin.auth.getUser(token);
    callerUid = authData?.user?.id ?? null;
    if (userErr || !callerUid) return json(401, { error: "Invalid user session" });
  }

  // ── 4. Load the pending payment ───────────────────────────
  const { data: payment, error: payErr } = await tenantAdmin
    .from("student_payments")
    .select("id, student_id, amount, reference, status, gateway, currency_code")
    .eq("reference", reference)
    .maybeSingle();

  if (payErr || !payment) {
    return json(404, { error: "Payment reference not found" });
  }

  if (payment.status === "success") {
    return json(200, { success: true, status: "success", already_verified: true, reference });
  }
  if (payment.status !== "pending") {
    return json(409, { error: `Cannot verify payment in state '${payment.status}'` });
  }

  // Gateway & currency are authoritative server-side values written by
  // initiate_student_payment(). A browser-supplied gateway is ignored.
  if (String(payment.gateway ?? "paystack").toLowerCase() !== "paystack") {
    await writeAudit({
      tenantAdmin, paymentId: payment.id, reference,
      callerKind: isWebhook ? "webhook" : "jwt", outcome: "rejected",
      detail: "Payment was not initiated through Paystack",
      gateway: String(payment.gateway ?? "unknown"),
    });
    return json(409, { error: "Payment gateway mismatch" });
  }

  // ── 5. Verify payment ownership (JWT callers) ─────────────
  // Webhooks are authenticated by Paystack HMAC; ownership is instead
  // confirmed below by matching the verified customer email to the
  // student record of the server-loaded payment.
  if (!isWebhook && callerUid) {
    const { data: studentOwner } = await tenantAdmin
      .from("students")
      .select("id")
      .eq("id", payment.student_id)
      .or(`supabase_uid.eq.${callerUid},parent_supabase_uid.eq.${callerUid}`)
      .maybeSingle();

    const { data: adminOwner } = !studentOwner
      ? await tenantAdmin
          .from("admin_users")
          .select("id")
          .eq("supabase_uid", callerUid)
          .eq("is_active", true)
          .maybeSingle()
      : { data: null };

    if (!studentOwner && !adminOwner) {
      await writeAudit({
        tenantAdmin, paymentId: payment.id, reference, callerKind: "jwt",
        outcome: "rejected", detail: "Caller does not own this payment record",
      });
      return json(403, { error: "Forbidden: caller does not own this payment record" });
    }
  }

  // ── 6. Direct server-side verification against Paystack ───
  const verifyRes = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: {
        Authorization: `Bearer ${secretKey}`,
        "Content-Type": "application/json",
      },
    },
  );

  const verifyJson = await verifyRes.json().catch(() => null);
  const tx = verifyJson?.data;
  if (!verifyRes.ok || !verifyJson?.status || !tx) {
    await writeAudit({
      tenantAdmin, paymentId: payment.id, reference,
      callerKind: isWebhook ? "webhook" : "jwt", outcome: "rejected",
      detail: "Gateway verification request failed",
    });
    return json(502, { error: verifyJson?.message || "Gateway verification failed" });
  }

  const actualMinorUnits = Number(tx.amount || 0);
  const actualCurrency = String(tx.currency || "").toUpperCase();
  const expectedMinorUnits = Math.round(Number(payment.amount) * 100);
  const expectedCurrency = String(payment.currency_code ?? "NGN").toUpperCase();
  const txReference = String(tx.reference || "").trim();

  if (tx.status !== "success") {
    if (tx.status === "failed" || tx.status === "abandoned") {
      await tenantAdmin
        .from("student_payments")
        .update({ status: "failed" })
        .eq("id", payment.id)
        .eq("status", "pending");
    }
    await writeAudit({
      tenantAdmin, paymentId: payment.id, reference,
      callerKind: isWebhook ? "webhook" : "jwt", outcome: "rejected",
      detail: `Gateway status ${tx.status}`, gatewayStatus: String(tx.status),
      amountMinor: actualMinorUnits, currencyCode: actualCurrency,
    });
    return json(400, { error: `Transaction not successful (${tx.status})`, status: tx.status });
  }

  if (
    txReference !== reference ||
    actualMinorUnits !== expectedMinorUnits ||
    actualCurrency !== expectedCurrency
  ) {
    await writeAudit({
      tenantAdmin, paymentId: payment.id, reference,
      callerKind: isWebhook ? "webhook" : "jwt", outcome: "rejected",
      detail: "Gateway reference/amount/currency mismatch against server invoice",
      gatewayStatus: String(tx.status), amountMinor: actualMinorUnits, currencyCode: actualCurrency,
    });
    return json(400, {
      error: "Payment reference, amount or currency mismatch against server invoice",
      expected_minor_units: expectedMinorUnits,
      actual_minor_units: actualMinorUnits,
      expected_currency: expectedCurrency,
      actual_currency: actualCurrency,
    });
  }

  // Webhook ownership: verified Paystack customer email must match the
  // server-loaded student record. Prevents applying a valid transaction
  // for one student to another student's pending reference.
  if (isWebhook) {
    const { data: student } = await tenantAdmin
      .from("students")
      .select("email")
      .eq("id", payment.student_id)
      .maybeSingle();
    const customerEmail = String((tx.customer as Record<string, unknown> | undefined)?.email ?? "")
      .trim().toLowerCase();
    const studentEmail = String((student as any)?.email ?? "").trim().toLowerCase();
    if (!studentEmail || !customerEmail || customerEmail !== studentEmail) {
      await writeAudit({
        tenantAdmin, paymentId: payment.id, reference, callerKind: "webhook",
        outcome: "rejected", detail: "Verified customer email does not match payment owner",
        gatewayStatus: String(tx.status), amountMinor: actualMinorUnits, currencyCode: actualCurrency,
      });
      return json(403, { error: "Verified transaction owner does not match payment record" });
    }
  }

  // ── 7. Atomic transition pending -> success ───────────────
  const { data: updated, error: updErr } = await tenantAdmin
    .from("student_payments")
    .update({
      status: "success",
      paystack_ref: String(tx.id || tx.reference || reference),
      paid_at: tx.paid_at || new Date().toISOString(),
      verified_at: new Date().toISOString(),
      gateway_payload_hash: await hmacSha512Hex(webhookSecret, JSON.stringify(tx)),
    })
    .eq("id", payment.id)
    .eq("status", "pending")
    .select("id, reference, status, paid_at")
    .maybeSingle();

  if (updErr || !updated) {
    await writeAudit({
      tenantAdmin, paymentId: payment.id, reference,
      callerKind: isWebhook ? "webhook" : "jwt", outcome: "rejected",
      detail: "Concurrent finalization conflict",
    });
    return json(409, { error: updErr?.message || "Payment already finalized concurrently" });
  }

  await writeAudit({
    tenantAdmin, paymentId: payment.id, reference,
    callerKind: isWebhook ? "webhook" : "jwt", outcome: "verified",
    detail: "Verified and finalized", gatewayStatus: String(tx.status),
    amountMinor: actualMinorUnits, currencyCode: actualCurrency,
  });

  return json(200, { success: true, payment: updated });
});
