/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// School subscription to GMIS (admin only). Talks to the platform
// `platform-billing` Edge Function with the admin's TENANT session;
// the function checks the caller is an active admin of this school.
// Students and staff never call this.
// ============================================================

import { Linking, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase as master } from "@/lib/supabase";

export interface BillingPlan {
  id: string; name: string; plan_key: string | null; billing_cycle: string;
  currency_code: string; currency_minor_units: number; price_minor: number;
  max_students: number | null; max_lecturers: number | null; description: string | null;
}

export interface BillingStatus {
  access: "open" | "restricted";
  reason: "paid" | "complimentary" | "payment_required" | "locked";
  graceDays: number;
  subscription: {
    status: string; cycle: string | null; currency: string | null; amountMinor: number | null;
    periodEnd: string | null; lastPaymentAt: string | null; autoRenew: boolean; source: string;
  } | null;
  plan: { id: string; name: string; maxStudents: number | null; maxStaff: number | null } | null;
  plans: BillingPlan[];
  usage: { students: number; staff: number };
  billingConfigured: boolean;
}

async function call<T>(db: SupabaseClient, body: Record<string, unknown>): Promise<T> {
  const { data: s } = await db.auth.getSession();
  const token = s?.session?.access_token;
  if (!token) throw new Error("Your session has expired. Sign in again.");
  const { data, error } = await master.functions.invoke("platform-billing", {
    headers: { Authorization: `Bearer ${token}` }, body,
  });
  if ((data as any)?.error) throw new Error((data as any).error);
  if (error) throw new Error("Could not reach GMIS billing. Check your connection.");
  return data as T;
}

export const fetchBillingStatus = (db: SupabaseClient, slug: string) =>
  call<BillingStatus>(db, { orgSlug: slug, action: "status" });

export function billingReturnUrl(): string {
  if (Platform.OS === "web" && typeof window !== "undefined") return `${window.location.origin}${window.location.pathname}`;
  return "gmis://billing";
}

/** Opens Paystack checkout. Paystack keeps the card and renews automatically. */
export async function startSubscription(db: SupabaseClient, slug: string, planId: string) {
  const r = await call<{ url?: string }>(db, { orgSlug: slug, action: "checkout", planId, returnUrl: billingReturnUrl() });
  if (!r.url) throw new Error("Could not open the payment page. Try again.");
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(r.url);
  else await Linking.openURL(r.url);
}

export const verifySubscriptionPayment = (db: SupabaseClient, slug: string, reference: string) =>
  call<{ paid: boolean; message: string }>(db, { orgSlug: slug, action: "verify", reference });

export const cancelAutoRenew = (db: SupabaseClient, slug: string) =>
  call<{ ok: boolean; message: string }>(db, { orgSlug: slug, action: "cancel" });

/** Drop the cached org row so the portal picks up its new access state at once. */
export async function clearOrgCache(slug: string) {
  try { await AsyncStorage.removeItem(`gmis:org_cache:${slug}`); } catch { /* ignore */ }
}
