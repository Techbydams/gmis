/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(student)/progress — degree progress against the programme curriculum,
// plus the fee statement (0014).

import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Card, EmptyState, Spinner, Text } from "@/components/ui";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { formatMoney } from "@/lib/helpers";
import { PAYMENT_STATUS } from "@/lib/payments/api";
import { brand, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { hasRegistrationEngine, loadLedger, loadProgress, type Ledger, type Progress } from "@/lib/registration/api";

const STATUS: Record<string, { label: string; variant: "green" | "red" | "blue" | "gray" }> = {
  passed: { label: "Passed", variant: "green" }, failed: { label: "To retake", variant: "red" },
  in_progress: { label: "In progress", variant: "blue" }, not_taken: { label: "Not taken", variant: "gray" },
};

export default function StudentProgress() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const [ready, setReady] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [ledger, setLedger] = useState<Ledger | null>(null);

  const load = useCallback(async () => {
    if (!db || !user) return;
    if (!(await hasRegistrationEngine(db))) { setReady(false); return; }
    const { data: s } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
    if ((s as any)?.id) {
      const [p, l] = await Promise.all([loadProgress(db, (s as any).id), loadLedger(db, (s as any).id)]);
      setProgress(p); setLedger(l);
    }
    setReady(true);
  }, [db, user]);
  useEffect(() => { load(); }, [load]);

  const pct = progress && progress.credits_required > 0 ? Math.min(100, Math.round((progress.credits_passed / progress.credits_required) * 100)) : 0;
  const byLevel = new Map<string, Progress["courses"]>();
  for (const c of progress?.courses ?? []) { const k = c.level || "Other"; byLevel.set(k, [...(byLevel.get(k) ?? []), c]); }

  return (
    <AppShell role="student" user={{ name: user?.email?.split("@")[0] || "Student", role: "student" }} schoolName={tenant?.name || ""}
      pageTitle="Progress & statement" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null ? <Spinner size="lg" /> : !ready ? <UpgradeNotice feature="Degree progress and statement" /> : (
          <>
            <Card>
              <Text variant="subtitle" color="primary">{progress?.programme ?? "Programme progress"}</Text>
              {!progress?.courses.length ? (
                <Text variant="caption" color="muted" style={{ marginTop: spacing[2] }}>Your programme's course list hasn't been set up yet.</Text>
              ) : (
                <>
                  <Text variant="caption" color="muted" style={{ marginTop: spacing[1] }}>
                    {progress.credits_passed} of {progress.credits_required} required credits passed · {pct}%
                  </Text>
                  <View style={{ height: 8, borderRadius: radius.full, backgroundColor: colors.border.DEFAULT, marginTop: spacing[2], overflow: "hidden" }}>
                    <View style={{ height: "100%", width: `${pct}%` as any, backgroundColor: brand.blue }} />
                  </View>
                </>
              )}
            </Card>
            {[...byLevel.entries()].map(([level, list]) => (
              <Card key={level}>
                <Text variant="label" weight="bold" color="primary" style={{ marginBottom: spacing[2] }}>{level === "Other" ? "Other" : `Level ${level}`}</Text>
                {list.map((c) => (
                  <View key={c.course_id} style={[layout.rowBetween, { gap: spacing[2], paddingVertical: spacing[2], borderBottomWidth: 1, borderBottomColor: colors.border.subtle }]}>
                    <View style={layout.fill}>
                      <Text variant="label" color="primary">{c.code} · {c.name}</Text>
                      <Text variant="micro" color="muted">{c.credits} credits{c.compulsory ? " · required" : " · elective"}</Text>
                    </View>
                    <Badge label={STATUS[c.status].label} variant={STATUS[c.status].variant} size="xs" />
                  </View>
                ))}
              </Card>
            ))}

            <Text variant="subtitle" color="primary">Fee statement</Text>
            {!ledger ? <EmptyState icon="nav-payments" title="No statement yet" description="Your fee items and payments appear here." /> : (
              <Card>
                <View style={[layout.row, { gap: spacing[4], flexWrap: "wrap", marginBottom: spacing[3] }]}>
                  <View><Text variant="micro" color="muted">Charged</Text><Text variant="label" weight="bold" color="primary">{formatMoney(ledger.total_charged)}</Text></View>
                  <View><Text variant="micro" color="muted">Paid</Text><Text variant="label" weight="bold" style={{ color: colors.status.success }}>{formatMoney(ledger.total_paid)}</Text></View>
                  <View><Text variant="micro" color="muted">Balance</Text><Text variant="label" weight="bold" style={{ color: ledger.total_charged - ledger.total_paid > 0 ? colors.status.warning : colors.status.success }}>{formatMoney(Math.max(0, ledger.total_charged - ledger.total_paid))}</Text></View>
                </View>
                {ledger.items.map((i) => (
                  <View key={i.fee_structure_id} style={[layout.rowBetween, { gap: spacing[2], paddingVertical: spacing[2], borderBottomWidth: 1, borderBottomColor: colors.border.subtle }]}>
                    <View style={layout.fill}>
                      <Text variant="label" color="primary">{i.name}</Text>
                      <Text variant="micro" color="muted">{[i.session, i.semester].filter(Boolean).join(" · ")}</Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text variant="label" color="primary">{formatMoney(i.charged)}</Text>
                      <Text variant="micro" style={{ color: i.paid >= i.charged ? colors.status.success : colors.text.muted }}>
                        {i.paid >= i.charged ? "Paid" : `Paid ${formatMoney(i.paid)}`}
                      </Text>
                    </View>
                  </View>
                ))}
                {ledger.payments.length ? <Text variant="label" weight="semibold" color="primary" style={{ marginTop: spacing[3] }}>Payments</Text> : null}
                {ledger.payments.map((p) => (
                  <View key={p.id} style={[layout.rowBetween, { gap: spacing[2], paddingVertical: spacing[2] }]}>
                    <View style={layout.fill}>
                      <Text variant="mono" color="muted">{p.reference}</Text>
                      <Text variant="micro" color="muted">{new Date(p.paid_at ?? p.created_at).toLocaleDateString()}</Text>
                    </View>
                    <Text variant="label" color="primary">{formatMoney(p.amount)}</Text>
                    <Badge label={PAYMENT_STATUS[p.status]?.label ?? p.status} variant={PAYMENT_STATUS[p.status]?.variant ?? "gray"} size="xs" />
                  </View>
                ))}
              </Card>
            )}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
