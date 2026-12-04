/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(student)/report-cards — the learner's published report cards.

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Spinner } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PublishedCardsList } from "@/components/reports/PublishedCardsList";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { hasReportCards } from "@/lib/reports/options";

export default function StudentReportCards() {
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const [studentId, setStudentId] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (!db || !user) return;
    (async () => {
      const ok = await hasReportCards(db);
      if (ok) {
        const { data } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
        setStudentId((data as any)?.id ?? null);
      }
      setReady(ok);
    })();
  }, [db, user]);

  return (
    <AppShell role="student" user={{ name: user?.email?.split("@")[0] || terms.learner, role: "student" }} schoolName={tenant?.name || ""}
      pageTitle={terms.resultPlural} onLogout={async () => signOut()}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <Spinner size="lg" /> : !ready ? <UpgradeNotice feature={terms.resultPlural} />
          : studentId ? <PublishedCardsList db={db} studentId={studentId} /> : null}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
