// ============================================================
// GMIS — Student Payments
// Route: /(tenant)/(student)/payments
// Pay with any gateway the school enabled (Phase 6b): hosted checkout or bank transfer + receipt.
// Tables: fee_structure, student_payments, org_settings
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useMemo } from "react";
import { View, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from "react-native";
import { useAuth }   from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { formatMoney, formatDate, escapeHtml } from "@/lib/helpers";
import { outputDocument } from "@/lib/print/output";
import { loadPayOptions, submitTransferProof, PAYMENT_STATUS, type PayOption } from "@/lib/payments/api";
import { PayFeeSheet, useCheckoutReturn, type PayableFee } from "@/components/payments/PayFeeSheet";
import { Text, Card, Badge, Button, StatCard, SkeletonDashboard, useToast } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { useStudentShellUser } from "@/hooks/useStudentShellUser";
import { AppShell } from "@/components/layout";
import { useTheme }    from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { brand, spacing, radius, fontSize, fontWeight } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface FeeItem {
  id: string; amount: number; session: string; is_active: boolean;
  paystack_subaccount?: string;
  fee_types: { id: string; name: string; description: string };
}
interface Payment {
  id: string; amount: number; status: string; reference: string;
  paid_at: string | null; created_at: string; fee_type_id: string; gateway: string; review_note: string | null;
  fee_types: { name: string };
}

export default function StudentPayments() {
  const { user, signOut }  = useAuth();
  const { tenant, slug }   = useTenant();
  const { colors }         = useTheme();
  const { pagePadding }    = useResponsive();

  const [studentId,   setStudentId]   = useState<string|null>(null);
  const [feeItems,    setFeeItems]    = useState<FeeItem[]>([]);
  const [payments,    setPayments]    = useState<Payment[]>([]);
  const [options,     setOptions]     = useState<PayOption[]>([]);
  const [sheetFee,    setSheetFee]    = useState<PayableFee | null>(null);
  const [loading,     setLoading]     = useState(true);
  const [refreshing,  setRefreshing]  = useState(false);
  const [uploading,   setUploading]   = useState<string|null>(null);
  const [totals,      setTotals]      = useState({ total: 0, paid: 0, outstanding: 0 });
  const { showToast } = useToast();

  const db = useMemo(() => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null, [tenant, slug]);

  useAutoLoad(() => { if (db && user) loadAll(); }, [db, user], { hasData: feeItems.length > 0 || payments.length > 0 });

  const loadAll = async (isRefresh = false) => {
    if (!db || !user) return;
    if (!isRefresh) setLoading(true);
    try {
      setOptions(await loadPayOptions(db));

      const { data: s } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
      if (!s) { setLoading(false); return; }
      setStudentId((s as any).id);

      const [feesRes, paidRes] = await Promise.all([
        db.from("fee_structure").select("*, fee_types(id, name, description)").eq("is_active", true),
        db.from("student_payments").select("*, fee_types(name)").eq("student_id", (s as any).id).order("created_at", { ascending: false }),
      ]);

      const fees = (feesRes.data || []) as FeeItem[];
      const paid = (paidRes.data || []) as Payment[];
      setFeeItems(fees);
      setPayments(paid);

      const totalAmt = fees.reduce((a, f) => a + f.amount, 0);
      const paidAmt  = paid.filter((p) => p.status === "success").reduce((a, p) => a + p.amount, 0);
      setTotals({ total: totalAmt, paid: paidAmt, outstanding: totalAmt - paidAmt });
    } finally { setLoading(false); setRefreshing(false); }
  };

  const isPaid = (feeTypeId: string) => payments.some((p) => p.status === "success" && p.fee_type_id === feeTypeId);

  useCheckoutReturn(db, slug, () => loadAll(true));

  const pay = (fee: FeeItem) => setSheetFee({ id: fee.id, name: fee.fee_types?.name ?? "Fee", amountLabel: formatMoney(fee.amount) });

  const uploadReceipt = async (p: Payment) => {
    if (!db || !studentId) return;
    setUploading(p.id);
    try {
      if (await submitTransferProof(db, studentId, p.id, "")) {
        showToast({ message: "Receipt sent. The bursary will confirm your payment.", variant: "success" });
        loadAll(true);
      }
    } catch (e: any) {
      showToast({ message: e?.message || "Could not upload the receipt", variant: "error" });
    } finally { setUploading(null); }
  };

  const printReceipt = (p: Payment) => {
    const date = p.paid_at ? new Date(p.paid_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—";
    const safeSchool = escapeHtml(tenant?.name || slug || "");
    const safeFee    = escapeHtml(p.fee_types?.name || "—");
    const safeRef    = escapeHtml(p.reference);
    const safeDate   = escapeHtml(date);
    const html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<title>Payment Receipt - ${safeRef}</title>
<style>
  body { font-family: Arial, sans-serif; max-width: 600px; margin: 40px auto; padding: 0 20px; color: #1e293b; }
  .header { text-align: center; border-bottom: 2px solid #2d6cff; padding-bottom: 20px; margin-bottom: 24px; }
  .logo { font-size: 24px; font-weight: 900; color: #2d6cff; }
  .school { font-size: 16px; font-weight: bold; margin-top: 8px; }
  .badge { background: #dcfce7; color: #16a34a; padding: 4px 12px; border-radius: 99px; font-size: 13px; font-weight: bold; display: inline-block; margin-top: 8px; }
  .row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid #e2e8f0; }
  .label { color: #64748b; font-size: 14px; }
  .value { font-size: 14px; font-weight: 600; }
  .amount { font-size: 28px; font-weight: 900; color: #2d6cff; text-align: center; margin: 20px 0; }
  .footer { text-align: center; font-size: 12px; color: #94a3b8; margin-top: 32px; }
  @media print { button { display: none !important; } }
</style></head><body>
<div class="header">
  <div class="logo">GMIS</div>
  <div class="school">${safeSchool}</div>
  <div class="badge">✓ Payment Confirmed</div>
</div>
<div class="amount">${escapeHtml(formatMoney(p.amount))}</div>
<div class="row"><span class="label">Fee Type</span><span class="value">${safeFee}</span></div>
<div class="row"><span class="label">Reference</span><span class="value" style="font-family:monospace">${safeRef}</span></div>
<div class="row"><span class="label">Payment Date</span><span class="value">${safeDate}</span></div>
<div class="row"><span class="label">Status</span><span class="value" style="color:#16a34a">Paid</span></div>
<div class="footer">Generated by GMIS · ${safeSchool} · This is an official payment receipt.</div>

</body></html>`;

    // Web: print dialog (Save as PDF). iOS/Android: real PDF + share sheet.
    outputDocument(html, { title: "Receipt" }).catch(() =>
      showToast({ message: "Could not create the document. Please try again.", variant: "error" }));
  };

  const shellUser = useStudentShellUser();

  if (loading) {
    return (
      <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} pageTitle="Payments">
        <SkeletonDashboard />
      </AppShell>
    );
  }

  // Payment progress (0–100%)
  const progress = totals.total > 0 ? Math.min(100, (totals.paid / totals.total) * 100) : 0;
  const hasOutstanding = totals.outstanding > 0;

  return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} pageTitle="Payments" onLogout={async () => signOut()}>
      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(true); }} tintColor={brand.blue} />}
      >

        {/* ── Outstanding balance hero ─────────────────────── */}
        {totals.total > 0 && (
          <View
            style={[
              styles.heroCard,
              {
                backgroundColor: hasOutstanding ? colors.status.errorBg  : colors.status.successBg,
                borderColor:     hasOutstanding ? colors.status.errorBorder : colors.status.successBorder,
              },
            ]}
          >
            {/* Left accent bar */}
            <View
              style={[
                styles.heroAccent,
                { backgroundColor: hasOutstanding ? colors.status.error : colors.status.success },
              ]}
            />
            <View style={[layout.fill, { paddingLeft: spacing[4] }]}>
              <Text style={{ fontSize: fontSize.sm, color: hasOutstanding ? colors.status.error : colors.status.success, fontWeight: fontWeight.semibold }}>
                {hasOutstanding ? "Outstanding balance" : "All fees cleared"}
              </Text>
              <Text style={{ fontSize: fontSize["3xl"], fontWeight: fontWeight.black, color: colors.text.primary, marginTop: spacing[1] }}>
                {formatMoney(hasOutstanding ? totals.outstanding : totals.paid)}
              </Text>
              {/* Progress bar */}
              {totals.total > 0 && (
                <View style={[styles.progressTrack, { backgroundColor: colors.border.DEFAULT, marginTop: spacing[3] }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width:           `${progress}%` as any,
                        backgroundColor: hasOutstanding ? colors.status.success : colors.status.success,
                      },
                    ]}
                  />
                </View>
              )}
              <View style={[layout.rowBetween, { marginTop: spacing[1] }]}>
                <Text style={{ fontSize: fontSize["2xs"], color: colors.text.muted }}>
                  Paid {formatMoney(totals.paid)} of {formatMoney(totals.total)}
                </Text>
                <Text style={{ fontSize: fontSize["2xs"], color: colors.text.muted, fontWeight: fontWeight.semibold }}>
                  {Math.round(progress)}%
                </Text>
              </View>
            </View>
          </View>
        )}

        {/* ── Notices ──────────────────────────────────────── */}
        {options.length === 0 && (
          <Card variant="warning">
            <View style={[layout.row, { gap: spacing[2] }]}>
              <Icon name="status-warning" size="md" color={colors.status.warning} />
              <Text style={{ flex: 1, fontSize: fontSize.sm, color: colors.status.warning, lineHeight: 20 }}>
                Online payment isn't set up for your school yet. Contact the bursary.
              </Text>
            </View>
          </Card>
        )}

        {/* ── Fee structure ─────────────────────────────────── */}
        <Card>
          <Text variant="label" weight="bold" color="primary" style={{ marginBottom: spacing[4] }}>
            Fee structure — {new Date().getFullYear()}/{new Date().getFullYear() + 1}
          </Text>
          {feeItems.length === 0 ? (
            <Text variant="caption" color="muted" align="center">No fee items configured yet.</Text>
          ) : (
            feeItems.map((fee, idx) => {
              const paid = isPaid(fee.fee_types?.id);
              return (
                <View
                  key={fee.id}
                  style={[
                    styles.feeRow,
                    { borderBottomColor: colors.border.subtle },
                    idx === feeItems.length - 1 && { borderBottomWidth: 0 },
                  ]}
                >
                  <View style={layout.fill}>
                    <Text variant="label" weight="semibold" color="primary">{fee.fee_types?.name}</Text>
                    {fee.fee_types?.description && (
                      <Text variant="caption" color="muted">{fee.fee_types.description}</Text>
                    )}
                  </View>
                  <Text style={{ fontSize: fontSize.base, fontWeight: fontWeight.bold, color: colors.text.primary, marginRight: spacing[3] }}>
                    {formatMoney(fee.amount)}
                  </Text>
                  {paid ? (
                    <Badge label="Paid" variant="green" dot />
                  ) : (
                    <Button label="Pay now" variant="primary" size="sm" disabled={options.length === 0} onPress={() => pay(fee)} />
                  )}
                </View>
              );
            })
          )}
        </Card>

        {/* ── Payment history ───────────────────────────────── */}
        {payments.length > 0 && (
          <Card>
            <Text variant="label" weight="bold" color="primary" style={{ marginBottom: spacing[4] }}>Payment history</Text>
            {payments.map((p, idx) => (
              <View
                key={p.id}
                style={[
                  styles.histRow,
                  { borderBottomColor: colors.border.subtle },
                  idx === payments.length - 1 && { borderBottomWidth: 0 },
                ]}
              >
                <View style={layout.fill}>
                  <Text variant="label" color="primary">{p.fee_types?.name || "—"}</Text>
                  <Text variant="mono" color="muted" style={{ fontSize: fontSize["2xs"] }}>{p.reference}</Text>
                  {p.status === "failed" && p.review_note ? <Text variant="micro" color="muted">Bursary: {p.review_note}</Text> : null}
                </View>
                <View style={{ alignItems: "flex-end" as any, gap: spacing[1] }}>
                  <Text style={{ fontSize: fontSize.base, fontWeight: fontWeight.bold, color: colors.text.primary }}>
                    {formatMoney(p.amount)}
                  </Text>
                  <View style={[layout.row, { gap: spacing[2] }]}>
                    <Badge label={PAYMENT_STATUS[p.status]?.label ?? p.status} variant={PAYMENT_STATUS[p.status]?.variant ?? "gray"} size="sm" />
                    {p.status === "pending" && p.gateway === "bank_transfer" && (
                      <Button label="Upload receipt" variant="ghost" size="sm" loading={uploading === p.id} onPress={() => uploadReceipt(p)} />
                    )}
                    {p.status === "success" && (
                      <TouchableOpacity onPress={() => printReceipt(p)} activeOpacity={0.7}
                        style={[styles.receiptBtn, { backgroundColor: brand.blueAlpha10, borderColor: brand.blueAlpha30 }]}>
                        <Icon name="action-print" size="xs" color={brand.blue} />
                        <Text style={{ fontSize: fontSize["2xs"], color: brand.blue, fontWeight: fontWeight.bold }}>Receipt</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </View>
            ))}
          </Card>
        )}

        <Text variant="micro" color="muted" align="center">
          GMIS takes zero cut from student payments. All transactions go directly to {tenant?.name}.
        </Text>
      </ScrollView>
      {db && slug && studentId ? (
        <PayFeeSheet db={db} slug={slug} studentId={studentId} fee={sheetFee} options={options}
          onClose={() => setSheetFee(null)} onDone={() => { setSheetFee(null); loadAll(true); }} />
      ) : null}
    </AppShell>
  );
}

const styles = StyleSheet.create({
  heroCard: {
    flexDirection:    "row",
    borderRadius:     radius.xl,
    borderWidth:      1,
    paddingVertical:  spacing[4],
    paddingRight:     spacing[4],
    overflow:         "hidden",
  },
  heroAccent: {
    width: spacing[1],
    borderRadius: radius.xs,
  },
  progressTrack: {
    height:       spacing[1] + 2,
    borderRadius: radius.full,
    overflow:     "hidden",
  },
  progressFill: {
    height:       "100%",
    borderRadius: radius.full,
  },
  feeRow:     { flexDirection: "row", alignItems: "center", paddingVertical: spacing[3], borderBottomWidth: 1 },
  histRow:    { flexDirection: "row", alignItems: "flex-start", paddingVertical: spacing[3], borderBottomWidth: 1 },
  receiptBtn: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: spacing[2], paddingVertical: 3, borderRadius: radius.full, borderWidth: 1 },
});
