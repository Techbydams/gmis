/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Choose how to pay one fee (Phase 6b). Shows only the methods the school
// enabled. Online methods open the gateway's hosted page; bank transfer
// shows the school's instructions and takes a receipt for admin review.

import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BottomSheet, Button, Input, Text, useToast } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { brand, spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  ONLINE_GATEWAYS, createInvoice, openCheckout, paymentReturnUrl, submitTransferProof, verifyPayment,
  type GatewayKey, type PayOption,
} from "@/lib/payments/api";

export interface PayableFee { id: string; name: string; amountLabel: string }

export function PayFeeSheet({ db, slug, studentId, fee, options, onClose, onDone }: {
  db: SupabaseClient; slug: string; studentId: string; fee: PayableFee | null; options: PayOption[];
  onClose: () => void; onDone: () => void;
}) {
  const { colors } = useTheme();
  const { showToast } = useToast();
  const [choice, setChoice] = useState<GatewayKey | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { setChoice(options[0]?.gateway ?? null); setNote(""); }, [fee?.id, options]);
  const picked = options.find((o) => o.gateway === choice) ?? null;

  const go = async () => {
    if (!fee || !picked) return;
    setBusy(true);
    try {
      const inv = await createInvoice(db, studentId, fee.id, picked.gateway);
      if (ONLINE_GATEWAYS.includes(picked.gateway)) {
        rememberPending(inv.reference);
        await openCheckout(db, slug, inv.reference, paymentReturnUrl());
      } else {
        const sent = await submitTransferProof(db, studentId, inv.id, note);
        showToast(sent
          ? { message: "Receipt sent. The bursary will confirm your payment.", variant: "success" }
          : { message: "Transfer saved. Upload your receipt from Payment history when ready.", variant: "info" });
        onDone();
      }
    } catch (e: any) {
      showToast({ message: e?.message || "Payment could not start", variant: "error" });
    } finally { setBusy(false); }
  };

  return (
    <BottomSheet visible={!!fee} onClose={onClose} scrollable>
      <View style={{ padding: spacing[5], gap: spacing[4] }}>
        <View>
          <Text variant="subtitle" color="primary">Pay {fee?.name}</Text>
          <Text variant="title" weight="bold" color="primary" style={{ marginTop: spacing[1] }}>{fee?.amountLabel}</Text>
        </View>

        {options.length === 0 ? (
          <Text variant="caption" color="muted">Your school hasn't set up a payment method yet. Contact the bursary.</Text>
        ) : (
          <View style={{ gap: spacing[2] }} accessibilityRole="radiogroup">
            {options.map((o) => {
              const on = o.gateway === choice;
              return (
                <Pressable key={o.gateway} onPress={() => setChoice(o.gateway)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                  style={[layout.row, {
                    gap: spacing[3], padding: spacing[4], borderRadius: radius.lg, borderWidth: on ? 2 : 1,
                    borderColor: on ? brand.blue : colors.border.DEFAULT, backgroundColor: colors.bg.card,
                  }]}>
                  <Icon name={o.gateway === "bank_transfer" ? "nav-fees" : "nav-paystack"} size="md" color={on ? brand.blue : colors.text.muted} />
                  <View style={layout.fill}>
                    <Text variant="label" weight="semibold" color="primary">{o.label}</Text>
                    <Text variant="micro" color="muted">
                      {o.gateway === "bank_transfer" ? "Pay at your bank, then upload the receipt" : "Card, bank or mobile money on a secure page"}
                    </Text>
                  </View>
                  <View style={{ width: 18, height: 18, borderRadius: radius.full, borderWidth: 2,
                    borderColor: on ? brand.blue : colors.border.strong, backgroundColor: on ? brand.blue : "transparent" }} />
                </Pressable>
              );
            })}
          </View>
        )}

        {picked?.gateway === "bank_transfer" ? (
          <View style={{ gap: spacing[3] }}>
            {picked.instructions ? (
              <View style={{ padding: spacing[4], borderRadius: radius.lg, backgroundColor: colors.bg.secondary }}>
                <Text variant="label" weight="semibold" color="primary">How to pay</Text>
                <Text variant="caption" color="secondary" selectable style={{ marginTop: spacing[1] }}>{picked.instructions}</Text>
              </View>
            ) : null}
            <Input label="Note for the bursary (optional)" value={note} onChangeText={setNote} placeholder="Bank, date, depositor name" />
          </View>
        ) : null}

        <Button
          label={picked?.gateway === "bank_transfer" ? "Upload receipt" : `Continue to ${picked?.label ?? "payment"}`}
          variant="primary" loading={busy} disabled={!picked} onPress={go} />
        <Text variant="micro" color="muted" align="center">
          The amount is set by your school. Your payment is confirmed directly with the provider.
        </Text>
      </View>
    </BottomSheet>
  );
}

// ── Returning from a hosted checkout ────────────────────────
// Web: the gateway sends the payer back with ?ref=… (Flutterwave adds tx_ref,
// Paystack adds reference). Native: when the app becomes active again we
// check the last reference opened from this device.
let pendingRef: string | null = null;
const rememberPending = (ref: string) => { pendingRef = ref; };

export function useCheckoutReturn(db: SupabaseClient | null, slug: string | null, onSettled: () => void) {
  const params = useLocalSearchParams<{ ref?: string; reference?: string; tx_ref?: string }>();
  const router = useRouter();
  const { showToast } = useToast();
  const checking = useRef(false);

  const check = async (ref: string) => {
    if (!db || !slug || checking.current) return;
    checking.current = true;
    try {
      const r = await verifyPayment(db, slug, ref);
      showToast({ message: r.paid ? "Payment confirmed" : r.message, variant: r.paid ? "success" : "warning" });
      if (r.paid || pendingRef === ref) pendingRef = null;
      onSettled();
    } finally { checking.current = false; }
  };

  const fromUrl = String(params.ref || params.reference || params.tx_ref || "");
  useEffect(() => {
    if (!fromUrl || !/^GMIS-[A-F0-9]{32}$/.test(fromUrl)) return;
    check(fromUrl).then(() => router.setParams({ ref: undefined, reference: undefined, tx_ref: undefined } as any));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromUrl, db, slug]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active" && pendingRef) check(pendingRef); });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, slug]);
}
