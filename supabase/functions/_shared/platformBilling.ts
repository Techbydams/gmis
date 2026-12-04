// ============================================================
// GMIS — institution subscription billing (platform DB, Paystack)
// Shared by platform-billing (school admin) and platform-billing-webhook.
//
// DAMS bills schools with its OWN Paystack account
// (PLATFORM_PAYSTACK_SECRET_KEY). Paystack stores the card and charges it
// every cycle (Subscriptions API); GMIS only keeps Paystack's customer /
// subscription codes. The email_token that can cancel a subscription
// lives in org_billing_secrets (service role only).
// ============================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export const PAYSTACK = "https://api.paystack.co";
// Currencies Paystack supports for recurring plans.
export const PAYSTACK_PLAN_CURRENCIES = new Set(["NGN", "GHS", "ZAR", "KES", "USD"]);

export const CYCLE_TO_PAYSTACK: Record<string, string> = {
  monthly: "monthly", quarterly: "quarterly", biannual: "biannually", yearly: "annually",
};
const CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, biannual: 6, yearly: 12 };

export function masterClient(): SupabaseClient | null {
  const url = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function paystackSecret(): string | null {
  return Deno.env.get("PLATFORM_PAYSTACK_SECRET_KEY") || null;
}

export async function paystack(path: string, init: { method?: string; body?: unknown } = {}) {
  const secret = paystackSecret();
  if (!secret) throw new Error("billing_not_configured");
  const res = await fetch(`${PAYSTACK}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.status === false) throw new Error(j?.message || `paystack_${res.status}`);
  return j?.data;
}

export interface PlanRow {
  id: string; name: string; plan_key: string | null; billing_cycle: string;
  currency_code: string; currency_minor_units: number; price_minor: number;
  max_students: number | null; max_lecturers: number | null; is_active: boolean;
  provider_plan_codes: Record<string, string> | null; description: string | null;
}

/** Create the Paystack plan for a GMIS plan the first time it is sold. */
export async function ensurePaystackPlan(master: SupabaseClient, plan: PlanRow): Promise<string> {
  const existing = plan.provider_plan_codes?.paystack;
  if (existing) return existing;
  const interval = CYCLE_TO_PAYSTACK[plan.billing_cycle];
  if (!interval) throw new Error("unsupported_cycle");
  const created = await paystack("/plan", {
    method: "POST",
    body: { name: `GMIS ${plan.name}`, interval, amount: plan.price_minor, currency: plan.currency_code },
  });
  const code = String(created?.plan_code ?? "");
  if (!code) throw new Error("paystack_plan_failed");
  await master.from("subscription_plans")
    .update({ provider_plan_codes: { ...(plan.provider_plan_codes ?? {}), paystack: code }, updated_at: new Date().toISOString() })
    .eq("id", plan.id);
  return code;
}

function addMonths(d: Date, n: number) { const x = new Date(d); x.setUTCMonth(x.getUTCMonth() + n); return x; }

/**
 * Apply one successful payment. Idempotent on `eventKey` (billing_events unique).
 * Returns false if this event was already processed.
 */
export async function applyPayment(master: SupabaseClient, p: {
  eventKey: string; event: string; orgId: string; plan: PlanRow; reference: string;
  amountMinor: number; currency: string; paidAt: Date; customerCode?: string | null;
  subscriptionCode?: string | null; nextPaymentDate?: string | null;
}): Promise<boolean> {
  const ins = await master.from("billing_events").insert({
    provider: "paystack", event_key: p.eventKey, event: p.event, org_id: p.orgId, reference: p.reference,
    amount_minor: p.amountMinor, currency_code: p.currency, outcome: "processed",
  });
  if (ins.error) {
    if (String(ins.error.code) === "23505") return false; // already processed
    throw new Error(ins.error.message);
  }

  const { data: sub } = await master.from("org_subscriptions").select("current_period_end").eq("org_id", p.orgId).maybeSingle();
  const now  = new Date();
  const base = sub?.current_period_end && new Date(sub.current_period_end) > now ? new Date(sub.current_period_end) : now;
  const fromProvider = p.nextPaymentDate ? new Date(p.nextPaymentDate) : null;
  const end = fromProvider && fromProvider > now ? fromProvider : addMonths(base, CYCLE_MONTHS[p.plan.billing_cycle] ?? 1);

  const row: Record<string, unknown> = {
    org_id: p.orgId, plan_id: p.plan.id, status: "active", billing_cycle: p.plan.billing_cycle,
    currency_code: p.currency, amount_minor: p.amountMinor, provider: "paystack", source: "provider",
    current_period_end: end.toISOString(), last_payment_at: p.paidAt.toISOString(), last_reference: p.reference,
    updated_at: now.toISOString(),
  };
  if (p.customerCode) row.provider_customer_code = p.customerCode;
  if (p.subscriptionCode) row.provider_subscription_code = p.subscriptionCode;
  await master.from("org_subscriptions").upsert(row, { onConflict: "org_id" });

  await master.from("organizations").update({
    plan_id: p.plan.id, payment_status: "paid", last_payment_at: p.paidAt.toISOString(),
    subscription_end: end.toISOString(),
  }).eq("id", p.orgId);

  await master.from("org_payments").insert({
    org_id: p.orgId, plan_id: p.plan.id,
    amount_ngn: p.currency === "NGN" ? p.amountMinor / 100 : 0,
    reference: p.reference, status: "success",
    billing_period_start: base.toISOString(), billing_period_end: end.toISOString(), paid_at: p.paidAt.toISOString(),
  }).then(() => {}, () => {});
  return true;
}

export async function planById(master: SupabaseClient, id: string): Promise<PlanRow | null> {
  const { data } = await master.from("subscription_plans").select("*").eq("id", id).maybeSingle();
  return (data as PlanRow | null) ?? null;
}

export async function planByPaystackCode(master: SupabaseClient, code: string): Promise<PlanRow | null> {
  const { data } = await master.from("subscription_plans").select("*").contains("provider_plan_codes", { paystack: code }).maybeSingle();
  return (data as PlanRow | null) ?? null;
}
