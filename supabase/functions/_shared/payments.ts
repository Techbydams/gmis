// ============================================================
// GMIS — shared payment helpers for Edge Functions (Phase 6b)
// Used by create-payment-checkout and verify-payment.
//
// Trust model (unchanged from Phase 0):
//   * The tenant is resolved server-side from the master `organizations`
//     row for a PUBLIC slug; tenant URL + service key never come from a client.
//   * Gateway secrets come from the tenant's server-only
//     payment_gateway_secrets table.
//   * Amount, currency, gateway and owner come from the tenant's
//     student_payments row written by initiate_student_payment().
// ============================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export type Gateway = "paystack" | "flutterwave" | "stripe";
export const ONLINE_GATEWAYS: Gateway[] = ["paystack", "flutterwave", "stripe"];

const CORS_BASE = {
  "Vary": "Origin",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-paystack-signature, verif-hash, stripe-signature",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function corsHeaders(origin?: string): Record<string, string> {
  const value = origin?.trim() ?? "";
  const allowed = /^https:\/\/(?:gmis\.app|[a-z0-9-]+\.gmis\.app)$/i.test(value);
  return { ...CORS_BASE, "Access-Control-Allow-Origin": allowed ? value : "https://gmis.app" };
}

export const CORS_HEADERS = corsHeaders();

export const json = (status: number, body: Record<string, unknown>, origin?: string) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

// ISO 4217 currencies with no minor unit, as Stripe expects them
// (https://docs.stripe.com/currencies#zero-decimal).
const STRIPE_ZERO_DECIMAL = new Set([
  "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF",
]);

/** Amount the gateway API uses, from the stored major-unit amount. */
export function gatewayAmount(gateway: Gateway, amount: number, currency: string): number {
  const c = currency.toUpperCase();
  if (gateway === "flutterwave") return Math.round(amount * 100) / 100; // major units
  if (gateway === "stripe" && STRIPE_ZERO_DECIMAL.has(c)) return Math.round(amount);
  return Math.round(amount * 100); // Paystack subunits; Stripe two-decimal currencies
}

export async function hmacHex(hash: "SHA-256" | "SHA-512", secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Resolve an approved tenant from its public slug and return a service client. */
export async function tenantFromSlug(slug: string): Promise<{ db: SupabaseClient; slug: string } | { error: Response }> {
  const masterUrl = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const masterKey = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!masterUrl || !masterKey) return { error: json(500, { error: "Missing platform configuration" }) };
  const master = createClient(masterUrl, masterKey, { auth: { persistSession: false } });
  const { data: org } = await master.from("organizations")
    .select("slug, status, supabase_url, supabase_service_key, vault_service_key_id")
    .eq("slug", slug).maybeSingle();
  if (!org || org.status !== "approved" || !org.supabase_url) {
    return { error: json(404, { error: "Approved organization portal not found" }) };
  }
  let key = (org as any).supabase_service_key as string | null;
  if (!key && (org as any).vault_service_key_id) {
    const { data } = await master.rpc("read_vault_secret", { p_secret_id: (org as any).vault_service_key_id });
    key = typeof data === "string" ? data : null;
  }
  if (!key) return { error: json(500, { error: "Tenant service credentials are not configured" }) };
  return { db: createClient(org.supabase_url, key, { auth: { persistSession: false } }), slug };
}

export interface GatewayConfig { enabled: boolean; publicConfig: Record<string, unknown>; secrets: Record<string, string> }

export async function loadGateway(db: SupabaseClient, gateway: string): Promise<GatewayConfig | null> {
  const { data: gw } = await db.from("payment_gateways").select("id, is_enabled, credentials").eq("gateway", gateway).maybeSingle();
  if (!gw?.id) return null;
  const { data: sec } = await db.from("payment_gateway_secrets").select("credentials").eq("gateway_id", gw.id).maybeSingle();
  return {
    enabled: !!gw.is_enabled,
    publicConfig: (gw.credentials ?? {}) as Record<string, unknown>,
    secrets: ((sec as any)?.credentials ?? {}) as Record<string, string>,
  };
}

/** Caller must be the learner, a guardian allowed to pay, or an active admin. */
export async function callerOwnsPayment(db: SupabaseClient, callerUid: string, studentId: string): Promise<boolean> {
  const { data: s } = await db.from("students").select("id").eq("id", studentId)
    .or(`supabase_uid.eq.${callerUid},parent_supabase_uid.eq.${callerUid}`).maybeSingle();
  if (s) return true;
  const { data: g } = await db.from("student_guardians")
    .select("id, guardians!inner(supabase_uid)")
    .eq("student_id", studentId).eq("is_active", true).eq("can_make_payments", true)
    .not("verified_at", "is", null).eq("guardians.supabase_uid", callerUid).maybeSingle();
  if (g) return true;
  const { data: a } = await db.from("admin_users").select("id").eq("supabase_uid", callerUid).eq("is_active", true).maybeSingle();
  return !!a;
}

/** Only GMIS portals and the native app may be used as checkout return addresses. */
export function safeReturnUrl(raw: unknown): string | null {
  try {
    const u = new URL(String(raw ?? ""));
    if (u.protocol === "gmis:") return u.toString();
    if (u.protocol === "https:" && (u.hostname === "gmis.app" || u.hostname.endsWith(".gmis.app"))) return u.toString();
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return u.toString();
  } catch { /* fall through */ }
  return null;
}

export type AuditInput = {
  paymentId?: string | null; reference: string; gateway: string; callerKind: "jwt" | "webhook";
  outcome: "verified" | "rejected" | "already_verified"; detail: string;
  gatewayStatus?: string | null; amountMinor?: number | null; currencyCode?: string | null;
};

export async function writeAudit(db: SupabaseClient, a: AuditInput) {
  try {
    await db.from("payment_verification_logs").insert({
      payment_id: a.paymentId ?? null, reference: a.reference, gateway: a.gateway,
      gateway_status: a.gatewayStatus ?? null, amount_minor: a.amountMinor ?? null,
      currency_code: a.currencyCode ?? null, caller_kind: a.callerKind, outcome: a.outcome,
      detail: String(a.detail).slice(0, 500),
    });
  } catch { /* auditing never turns a result into a failure */ }
}
