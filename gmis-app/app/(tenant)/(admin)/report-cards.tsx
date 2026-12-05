/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/report-cards — generate, review, comment, publish, print.

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import {  } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { ReportCardsBoard } from "@/components/reports/ReportCardsBoard";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { hasReportCards, loadPeriodOptions, loadSectionOptions, type Option } from "@/lib/reports/options";
import { PremiumSkeleton } from "@/components/premium/Kit";

export default function AdminReportCards() {
  const router = useRouter();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const [ready, setReady] = useState<boolean | null>(null);
  const [sections, setSections] = useState<Option[]>([]);
  const [periods, setPeriods] = useState<Option[]>([]);

  useEffect(() => {
    if (!db) return;
    (async () => {
      const ok = await hasReportCards(db);
      if (ok) {
        const [s, p] = await Promise.all([loadSectionOptions(db), loadPeriodOptions(db)]);
        setSections(s); setPeriods(p);
      }
      setReady(ok);
    })();
  }, [db]);

  return (
    <AppShell role="admin" user={{ name: "Admin", role: "admin" }} schoolName={tenant?.name || ""}
      pageTitle={terms.resultPlural} pageSubtitle="Generate, review, comment and publish" showBack onBack={() => router.back()}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature={terms.resultPlural} /> : (
          <ReportCardsBoard db={db} mode="admin" sections={sections} periods={periods} />
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
