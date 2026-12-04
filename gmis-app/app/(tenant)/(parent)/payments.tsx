// ============================================================
// GMIS — Parent: Ward's Payment Status
// Route: /(tenant)/(parent)/payments?ward=<student_id>
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useEffect, useMemo } from "react";
import { View, ScrollView, StyleSheet } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useAuth }         from "@/context/AuthContext";
import { useTenant }       from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { formatMoney }     from "@/lib/helpers";
import { Text, Card, Badge, Button, Spinner, EmptyState } from "@/components/ui";
import { loadPayOptions, PAYMENT_STATUS, type PayOption } from "@/lib/payments/api";
import { PayFeeSheet, useCheckoutReturn, type PayableFee } from "@/components/payments/PayFeeSheet";
import { Icon } from "@/components/ui/Icon";
import { AppShell } from "@/components/layout";
import { useTheme }      from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { brand, spacing, radius, fontSize, fontWeight } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export default function ParentPayments() {
  const router           = useRouter();
  const { ward }         = useLocalSearchParams<{ ward: string }>();
  const { user, signOut }= useAuth();
  const { tenant, slug } = useTenant();
  const { colors }       = useTheme();
  const { pagePadding }  = useResponsive();

  const [student,  setStudent]  = useState<any>(null);
  const [payments, setPayments] = useState<any[]>([]);
  const [fees,     setFees]     = useState<any[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [options,  setOptions]  = useState<PayOption[]>([]);
  const [sheetFee, setSheetFee] = useState<PayableFee | null>(null);

  const db = useMemo(() =>
    tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null,
  [tenant, slug]);

  useEffect(() => { if (db && ward) load(); }, [db, ward]);
  useCheckoutReturn(db, slug, () => load());

  const load = async () => {
    if (!db || !ward) return;

    const [sRes, pRes, fRes] = await Promise.allSettled([
      db.from("students").select("first_name, last_name, matric_number, level").eq("id", ward).maybeSingle(),
      db.from("student_payments")
        .select("id, amount, status, reference, paid_at, gateway, fee_type_id, fee_structure_id, fee_structure(name, amount), fee_types(name)")
        .eq("student_id", ward).order("paid_at", { ascending: false }),
      db.from("fee_structure").select("id, fee_type_id, name, amount, is_active, fee_types(name)").eq("is_active", true),
    ]);

    if (sRes.status === "fulfilled" && sRes.value.data) setStudent(sRes.value.data);
    if (pRes.status === "fulfilled") setPayments(pRes.value.data || []);
    if (fRes.status === "fulfilled") setFees(fRes.value.data || []);
    if (db) setOptions(await loadPayOptions(db).catch(() => []));
    setLoading(false);
  };

  const totalFees   = fees.reduce((a: number, f: any) => a + (f.amount || 0), 0);
  const paidAmount  = payments.filter((p) => p.status === "success").reduce((a: number, p: any) => a + (p.amount || 0), 0);
  const paidCount   = payments.filter((p) => p.status === "success").length;
  const allPaid     = fees.length > 0 && paidCount >= fees.length;

  const shellUser = { name: user?.email || "Parent", role: "parent" as const };

  return (
    <AppShell role="parent" user={shellUser} schoolName={tenant?.name || ""} pageTitle="Fee Status"
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}
        showsVerticalScrollIndicator={false}
      >
        {loading ? (
          <View style={[layout.centred, { paddingVertical: spacing[12] }]}><Spinner size="lg" /></View>
        ) : (
          <>
            {/* Summary */}
            {student && (
              <Card>
                <Text variant="subtitle" weight="bold" color="primary">{student.first_name} {student.last_name}</Text>
                <Text variant="caption" color="muted">{student.matric_number} · {student.level} Level</Text>
                <View style={[layout.row, { gap: spacing[4], marginTop: spacing[3], flexWrap: "wrap" }]}>
                  <View>
                    <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.black, color: allPaid ? colors.status.success : colors.status.warning }}>
                      {formatMoney(paidAmount)}
                    </Text>
                    <Text variant="micro" color="muted">Paid</Text>
                  </View>
                  <View>
                    <Text style={{ fontSize: fontSize.lg, fontWeight: fontWeight.black, color: colors.text.primary }}>
                      {formatMoney(totalFees)}
                    </Text>
                    <Text variant="micro" color="muted">Total fees</Text>
                  </View>
                  <View>
                    <Badge
                      label={allPaid ? "Fully Paid" : `${paidCount}/${fees.length} items`}
                      variant={allPaid ? "green" : "amber"}
                    />
                  </View>
                </View>
              </Card>
            )}

            {/* Fee items */}
            {fees.length > 0 && (
              <Card>
                <Text variant="label" weight="bold" color="primary" style={{ marginBottom: spacing[3] }}>Fee Items</Text>
                {fees.map((fee: any, i: number) => {
                  const paid = payments.some((p) => {
                    const feeStruct = p.fee_structure as any;
                    return p.status === "success" && (
                      p.fee_structure_id === fee.id ||
                      (fee.fee_type_id && p.fee_type_id === fee.fee_type_id) ||
                      feeStruct?.name === fee.name
                    );
                  });
                  return (
                    <View key={fee.id} style={[styles.feeRow, { borderBottomColor: colors.border.subtle, borderBottomWidth: i < fees.length - 1 ? 1 : 0 }]}>
                      <View style={[styles.statusDot, { backgroundColor: paid ? colors.status.success : colors.border.DEFAULT }]}>
                        {paid && <Icon name="ui-check" size="xs" color="#fff" />}
                      </View>
                      <View style={layout.fill}>
                        <Text variant="label" weight="semibold" color="primary">{fee.name || fee.fee_types?.name || "Fee Item"}</Text>
                        <Text variant="micro" color="muted">{formatMoney(fee.amount)}</Text>
                      </View>
                      {paid || options.length === 0 ? (
                        <Badge label={paid ? "Paid" : "Unpaid"} variant={paid ? "green" : "red"} size="sm" />
                      ) : (
                        <Button label="Pay" variant="primary" size="sm"
                          onPress={() => setSheetFee({ id: fee.id, name: fee.name || fee.fee_types?.name || "Fee", amountLabel: formatMoney(fee.amount) })} />
                      )}
                    </View>
                  );
                })}
              </Card>
            )}

            {/* Payment history */}
            {payments.length === 0 ? (
              <EmptyState icon="nav-payments" title="No payments yet" description="No payment records found for your ward." />
            ) : (
              <Card>
                <Text variant="label" weight="bold" color="primary" style={{ marginBottom: spacing[3] }}>Payment History</Text>
                {payments.map((p: any, i: number) => {
                  const isSuccess = p.status === "success";
                  return (
                    <View key={p.id} style={[styles.payRow, { borderBottomColor: colors.border.subtle, borderBottomWidth: i < payments.length - 1 ? 1 : 0 }]}>
                      <View style={[styles.payIcon, { backgroundColor: isSuccess ? colors.status.successBg : colors.status.warningBg }]}>
                        <Icon name="nav-payments" size="sm" color={isSuccess ? colors.status.success : colors.status.warning} />
                      </View>
                      <View style={layout.fill}>
                        <Text variant="label" weight="semibold" color="primary">
                          {(p.fee_structure as any)?.name || (p.fee_types as any)?.name || "Payment"}
                        </Text>
                        <Text variant="micro" color="muted">
                          {p.reference || ""}
                          {p.paid_at ? ` · ${new Date(p.paid_at).toLocaleDateString()}` : ""}
                        </Text>
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <Text style={{ fontSize: fontSize.sm, fontWeight: fontWeight.bold, color: isSuccess ? colors.status.success : colors.text.secondary }}>
                          {formatMoney(p.amount)}
                        </Text>
                        <Badge label={PAYMENT_STATUS[p.status]?.label ?? p.status} variant={PAYMENT_STATUS[p.status]?.variant ?? "gray"} size="sm" />
                      </View>
                    </View>
                  );
                })}
              </Card>
            )}
          </>
        )}
      </ScrollView>
      {db && slug && ward ? (
        <PayFeeSheet db={db} slug={slug} studentId={ward} fee={sheetFee} options={options}
          onClose={() => setSheetFee(null)} onDone={() => { setSheetFee(null); load(); }} />
      ) : null}
    </AppShell>
  );
}

const styles = StyleSheet.create({
  feeRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3] },
  statusDot: { width: spacing[6], height: spacing[6], borderRadius: radius.full, alignItems: "center", justifyContent: "center", flexShrink: 0 },
  payRow: { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingVertical: spacing[3] },
  payIcon: { width: spacing[10], height: spacing[10], borderRadius: radius.lg, alignItems: "center", justifyContent: "center", flexShrink: 0 },
});
