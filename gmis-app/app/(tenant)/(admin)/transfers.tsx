/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/transfers — approve or reject bank-transfer receipts (Phase 6b, 0012).

import { useCallback, useEffect, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Button, Card, EmptyState, Input, Text, useToast } from "@/components/ui";
import { formatMoney } from "@/lib/helpers";
import { proofUrl, reviewTransfer, PAYMENT_STATUS } from "@/lib/payments/api";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { PremiumSkeleton } from "@/components/premium/Kit";

interface Row {
  id: string; reference: string; amount: number; currency_code: string; status: string; created_at: string;
  proof_path: string | null; payer_note: string | null; review_note: string | null;
  students: { first_name: string; last_name: string; matric_number: string | null; admission_number: string | null } | null;
  fee_types: { name: string } | null;
}

export default function AdminTransfers() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();
  const [ready, setReady] = useState<boolean | null>(null);
  const [tab, setTab] = useState<"under_review" | "decided">("under_review");
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    let q = db.from("student_payments")
      .select("id, reference, amount, currency_code, status, created_at, proof_path, payer_note, review_note, students(first_name, last_name, matric_number, admission_number), fee_types(name)")
      .eq("gateway", "bank_transfer").order("created_at", { ascending: false }).limit(200);
    q = tab === "under_review" ? q.eq("status", "under_review") : q.in("status", ["success", "failed"]);
    const { data, error } = await q;
    if (error) { setReady(!/proof_path|column/.test(error.message)); return; }
    setReady(true);
    setRows((data ?? []) as unknown as Row[]);
  }, [db, tab]);
  useEffect(() => { load(); }, [load]);

  const open = async (path: string) => {
    try {
      const url = await proofUrl(db!, path);
      if (Platform.OS === "web") window.open(url, "_blank", "noopener"); else await Linking.openURL(url);
    } catch (e: any) { showToast({ message: e?.message || "Could not open the receipt", variant: "error" }); }
  };

  const decide = async (r: Row, approve: boolean) => {
    setBusy(r.id);
    try {
      await reviewTransfer(db!, r.id, approve, notes[r.id] ?? "");
      showToast({ message: approve ? "Payment approved" : "Transfer rejected", variant: approve ? "success" : "info" });
      load();
    } catch (e: any) { showToast({ message: e?.message || "Could not save", variant: "error" }); }
    finally { setBusy(null); }
  };

  return (
    <AppShell role="admin" user={{ name: user?.email || "Admin", role: "admin" }} schoolName={tenant?.name || ""}
      pageTitle="Bank transfers" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        <View style={[layout.row, { gap: spacing[2] }]}>
          <Button label="To review" size="sm" variant={tab === "under_review" ? "primary" : "ghost"} onPress={() => setTab("under_review")} />
          <Button label="Decided" size="sm" variant={tab === "decided" ? "primary" : "ghost"} onPress={() => setTab("decided")} />
        </View>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Bank transfer payments" /> : rows.length === 0 ? (
          <EmptyState icon="nav-payments" title={tab === "under_review" ? "Nothing to review" : "No decisions yet"}
            description={tab === "under_review" ? "Receipts that payers upload appear here." : "Approved and rejected transfers appear here."} />
        ) : rows.map((r) => (
          <Card key={r.id}>
            <View style={[layout.rowBetween, { gap: spacing[3] }]}>
              <View style={layout.fill}>
                <Text variant="label" weight="semibold" color="primary">
                  {r.students ? `${r.students.first_name} ${r.students.last_name}` : "—"} · {r.fee_types?.name ?? "Fee"}
                </Text>
                <Text variant="micro" color="muted">
                  {r.students?.admission_number || r.students?.matric_number || ""} · {r.reference} · {new Date(r.created_at).toLocaleDateString()}
                </Text>
              </View>
              <View style={{ alignItems: "flex-end", gap: spacing[1] }}>
                <Text variant="label" weight="bold" color="primary">{formatMoney(r.amount)}</Text>
                <Badge label={PAYMENT_STATUS[r.status]?.label ?? r.status} variant={PAYMENT_STATUS[r.status]?.variant ?? "gray"} size="xs" />
              </View>
            </View>
            {r.payer_note ? <Text variant="caption" color="secondary" style={{ marginTop: spacing[2] }}>Payer: {r.payer_note}</Text> : null}
            {r.review_note && tab === "decided" ? <Text variant="caption" color="muted" style={{ marginTop: spacing[1] }}>Note: {r.review_note}</Text> : null}
            <View style={[layout.row, { gap: spacing[2], marginTop: spacing[3], flexWrap: "wrap", alignItems: "flex-end" }]}>
              {r.proof_path ? <Button label="View receipt" variant="ghost" size="sm" onPress={() => open(r.proof_path!)} /> : null}
              {tab === "under_review" ? (
                <>
                  <View style={{ flex: 1, minWidth: 180 }}>
                    <Input label="Note (required to reject)" value={notes[r.id] ?? ""} onChangeText={(v) => setNotes({ ...notes, [r.id]: v })} />
                  </View>
                  <Button label="Reject" variant="ghost" size="sm" loading={busy === r.id} onPress={() => decide(r, false)} />
                  <Button label="Approve" variant="primary" size="sm" loading={busy === r.id} onPress={() => decide(r, true)} />
                </>
              ) : null}
            </View>
          </Card>
        ))}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
