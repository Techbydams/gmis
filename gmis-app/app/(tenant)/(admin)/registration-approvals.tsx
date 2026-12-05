/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/registration-approvals — course registrations and requests waiting for a decision (0014).

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { PremiumSkeleton } from "@/components/premium/Kit";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { ApprovalQueue } from "@/components/registration/ApprovalQueue";
import { hasRegistrationEngine } from "@/lib/registration/api";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export default function AdminRegistrationApprovals() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => { if (db) hasRegistrationEngine(db).then(setReady); }, [db]);
  return (
    <AppShell role="admin" user={{ name: user?.email || "Admin", role: "admin" }} schoolName={tenant?.name || ""} pageTitle="Registration approvals"
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Registration approvals" /> : <ApprovalQueue db={db} role="admin" />}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
