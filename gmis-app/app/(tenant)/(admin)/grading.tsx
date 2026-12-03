/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/grading
// Schools with the grading engine (migration 0007) get the Grading Studio;
// others keep the legacy grading_system table editor unchanged.

import { View } from "react-native";
import { AppShell } from "@/components/layout";
import { Spinner } from "@/components/ui";
import { layout } from "@/styles/shared";
import { useTenant } from "@/context/TenantContext";
import { useGradingEngine } from "@/lib/grading/api";
import { GradingStudio } from "@/components/grading/GradingStudio";
import LegacyGradingScreen from "@/components/grading/LegacyGradingScreen";

export default function AdminGradingRoute() {
  const { tenant } = useTenant();
  const { available, db } = useGradingEngine();

  if (available === null || !db) {
    return (
      <AppShell role="admin" user={{ name: "Admin", role: "admin" }} schoolName={tenant?.name || ""} pageTitle="Grading">
        <View style={[layout.fill, layout.centred]}><Spinner size="lg" /></View>
      </AppShell>
    );
  }
  return available ? <GradingStudio db={db} /> : <LegacyGradingScreen />;
}
