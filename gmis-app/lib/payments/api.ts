/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Fee payments across gateways (Phase 6b, migration 0012).
//   Online (Paystack, Flutterwave, Stripe): initiate_student_payment → hosted
//   checkout from the create-payment-checkout function → verify-payment.
//   Bank transfer: initiate → upload proof to the private payment-proofs
//   bucket → submit_bank_transfer_proof → an admin approves in the app.
// The client never decides amounts, currencies or paid status.

import { Linking, Platform } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import * as DocumentPicker from "expo-document-picker";
import { supabase as master } from "@/lib/supabase";

export type GatewayKey = "paystack" | "flutterwave" | "stripe" | "bank_transfer";
export const ONLINE_GATEWAYS: GatewayKey[] = ["paystack", "flutterwave", "stripe"];

export const GATEWAY_LABEL: Record<GatewayKey, string> = {
  paystack: "Paystack", flutterwave: "Flutterwave", stripe: "Card (Stripe)", bank_transfer: "Bank transfer",
};

export interface PayOption { gateway: GatewayKey; label: string; instructions: string | null; isDefault: boolean }

/** Gateways this school has switched on, default first. Legacy Paystack-only schools still work. */
export async function loadPayOptions(db: SupabaseClient): Promise<PayOption[]> {
  const { data } = await db.from("payment_gateways_public")
    .select("gateway, is_enabled, is_default, public_config").eq("is_enabled", true);
  const rows = ((data ?? []) as any[]).filter((r) => r.gateway in GATEWAY_LABEL);
  const opts = rows
    .filter((r) => r.gateway === "bank_transfer" || r.public_config?.has_secret)
    .map((r) => ({
      gateway: r.gateway as GatewayKey,
      label: String(r.public_config?.display_name || GATEWAY_LABEL[r.gateway as GatewayKey]),
      instructions: r.public_config?.instructions ? String(r.public_config.instructions) : null,
      isDefault: !!r.is_default,
    }));
  if (!opts.length && !(data ?? []).length) {
    const { data: cfg } = await db.from("org_settings_public").select("paystack_public_key").limit(1).maybeSingle();
    if ((cfg as any)?.paystack_public_key) opts.push({ gateway: "paystack", label: "Paystack", instructions: null, isDefault: true });
  }
  return opts.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

export interface Invoice { id: string; reference: string; amount: number; currency_code: string; gateway: GatewayKey }

export async function createInvoice(db: SupabaseClient, studentId: string, feeStructureId: string, gateway: GatewayKey): Promise<Invoice> {
  const { data, error } = await db.rpc("initiate_student_payment", {
    p_student_id: studentId, p_fee_structure_id: feeStructureId, p_gateway: gateway,
  });
  if (error) throw new Error(friendlyPaymentError(error.message));
  return data as Invoice;
}

async function bearer(db: SupabaseClient) {
  const { data } = await db.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Your session has expired. Sign in again.");
  return { Authorization: `Bearer ${token}` };
}

/** Where the gateway sends the payer back: the page they paid from (web) or the app (native). */
export function paymentReturnUrl(): string {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    const u = new URL(window.location.href);
    ["ref", "reference", "trxref", "tx_ref", "transaction_id", "status"].forEach((k) => u.searchParams.delete(k));
    return u.toString();
  }
  return "gmis://payments";
}

/** Open the hosted checkout. Web: same tab (the gateway returns with ?ref=). Native: system browser. */
export async function openCheckout(db: SupabaseClient, slug: string, reference: string, returnUrl: string) {
  const { data, error } = await master.functions.invoke("create-payment-checkout", {
    headers: await bearer(db), body: { orgSlug: slug, reference, returnUrl },
  });
  const url = (data as any)?.url as string | undefined;
  if (error || !url) throw new Error((data as any)?.error || "Could not open the payment page. Try again.");
  if (Platform.OS === "web" && typeof window !== "undefined") window.location.assign(url);
  else await Linking.openURL(url);
}

export type VerifyResult = { paid: boolean; message: string };

export async function verifyPayment(db: SupabaseClient, slug: string, reference: string): Promise<VerifyResult> {
  const { data, error } = await master.functions.invoke("verify-payment", {
    headers: await bearer(db), body: { orgSlug: slug, reference },
  });
  if ((data as any)?.success) return { paid: true, message: "Payment confirmed" };
  return { paid: false, message: (data as any)?.error || error?.message || "Payment not confirmed yet" };
}

/** Bank transfer: pick a receipt, upload it to {student}/{payment}/, then submit for review. */
export async function submitTransferProof(db: SupabaseClient, studentId: string, paymentId: string, note: string): Promise<boolean> {
  const res = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true,
  });
  if (res.canceled || !res.assets?.length) return false;
  const a = res.assets[0];
  if ((a.size ?? 0) > 5 * 1024 * 1024) throw new Error("The receipt must be 5 MB or smaller");
  const safe = a.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const path = `${studentId}/${paymentId}/${Date.now()}-${safe}`;
  const body: Blob | ArrayBuffer = (a as any).file ?? (await fetch(a.uri).then((r) => r.arrayBuffer()));
  const up = await db.storage.from("payment-proofs").upload(path, body, { contentType: a.mimeType || "application/octet-stream" });
  if (up.error) throw up.error;
  const { error } = await db.rpc("submit_bank_transfer_proof", { p_payment_id: paymentId, p_proof_path: path, p_note: note || null });
  if (error) throw new Error(friendlyPaymentError(error.message));
  return true;
}

export async function proofUrl(db: SupabaseClient, path: string): Promise<string> {
  const { data, error } = await db.storage.from("payment-proofs").createSignedUrl(path, 300);
  if (error || !data?.signedUrl) throw error ?? new Error("Could not open the receipt");
  return data.signedUrl;
}

export async function reviewTransfer(db: SupabaseClient, paymentId: string, approve: boolean, note: string) {
  const { error } = await db.rpc("review_bank_transfer", { p_payment_id: paymentId, p_approve: approve, p_note: note || null });
  if (error) throw new Error(friendlyPaymentError(error.message));
}

export function friendlyPaymentError(msg: string): string {
  if (msg.startsWith("rate_limited")) return "Too many attempts. Wait a few minutes and try again.";
  if (msg.startsWith("gateway_unavailable")) return "That payment method isn't available for this school. Choose another.";
  return msg;
}

export const PAYMENT_STATUS: Record<string, { label: string; variant: "green" | "amber" | "red" | "blue" | "gray" }> = {
  success: { label: "Paid", variant: "green" },
  pending: { label: "Pending", variant: "amber" },
  under_review: { label: "Under review", variant: "blue" },
  failed: { label: "Failed", variant: "red" },
  refunded: { label: "Refunded", variant: "gray" },
};
