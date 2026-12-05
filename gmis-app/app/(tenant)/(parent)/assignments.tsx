/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(parent)/assignments — wards' assignments, submissions and grades (read-only).

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote } from "@/components/academic/shared";
import { LearnerAssignments } from "@/components/assignments/LearnerAssignments";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { hasAssignments } from "@/lib/assignments/api";
import { loadMyWards } from "@/lib/guardians/api";
import { PremiumSkeleton } from "@/components/premium/Kit";

export default function ParentAssignments() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const [ready, setReady] = useState<boolean | null>(null);
  const [wards, setWards] = useState<{ value: string; label: string }[]>([]);
  const [selected, setSelected] = useState("");

  useEffect(() => {
    if (!db || !user) return;
    (async () => {
      const ok = await hasAssignments(db);
      if (ok) {
        const data = (await loadMyWards(db, user.id).catch(() => [])).map((w) => ({ id: w.student_id, first_name: w.first_name, last_name: w.last_name }));
        const list = ((data ?? []) as any[]).map((s) => ({ value: s.id, label: `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim() }));
        setWards(list); setSelected(list[0]?.value ?? "");
      }
      setReady(ok);
    })();
  }, [db, user]);

  return (
    <AppShell role="parent" user={{ name: user?.email || "Parent", role: "parent" }} schoolName={tenant?.name || ""}
      pageTitle="Assignments" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Assignments" /> : wards.length === 0 ? (
          <Card><EmptyNote icon="user-parent" text={`No ${terms.learnerPlural.toLowerCase()} are linked to your account.`} /></Card>
        ) : (
          <>
            {wards.length > 1 && <SelectModal label={terms.learner} value={selected} options={wards} onChange={setSelected} />}
            {selected ? <LearnerAssignments key={selected} db={db} studentId={selected} canSubmit={false} /> : null}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
