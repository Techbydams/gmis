/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Age-safe gate (Phase 5): learners in early-years / primary stages do not get
// the social feed or elections. RLS enforces it; this shows a friendly screen.

import { useEffect, useState, type ReactNode } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { AppShell } from "@/components/layout";
import { EmptyState, Spinner } from "@/components/ui";
import { layout } from "@/styles/shared";

export function useIsMinorLearner(): boolean | null {
  const { tenantDb: db } = useTenant();
  const { user } = useAuth();
  const [minor, setMinor] = useState<boolean | null>(null);
  useEffect(() => {
    if (!db || !user) return;
    db.rpc("caller_is_minor_student").then(({ data, error }) => setMinor(error ? false : data === true));
  }, [db, user]);
  return minor;
}

export function AgeGate({ feature, children }: { feature: string; children: ReactNode }) {
  const minor = useIsMinorLearner();
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant } = useTenant();
  if (minor === null) return <View style={[layout.fill, layout.centred]}><Spinner size="lg" /></View>;
  if (!minor) return <>{children}</>;
  return (
    <AppShell role="student" user={{ name: user?.email || "Learner", role: "student" }} schoolName={tenant?.name || ""}
      pageTitle={feature} onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <View style={[layout.fill, layout.centred]}>
        <EmptyState icon="nav-dashboard" title={`${feature} isn't available yet`}
          description="This part of the app is for older learners. Your teachers and parents can tell you more."
          actionLabel="Back to dashboard" onAction={() => router.replace("/(tenant)/(student)/dashboard")} />
      </View>
    </AppShell>
  );
}
