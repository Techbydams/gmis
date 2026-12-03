/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(lecturer)/results
// Grading-engine schools (migration 0007): component-based score entry.
// Others keep the legacy CA/Exam screen unchanged.

import { View } from "react-native";
import { AppShell } from "@/components/layout";
import { Spinner } from "@/components/ui";
import { layout } from "@/styles/shared";
import { useTenant } from "@/context/TenantContext";
import { useGradingEngine } from "@/lib/grading/api";
import { ScoreEntryScreen } from "@/components/grading/ScoreEntryScreen";
import LegacyLecturerResultsScreen from "@/components/grading/LegacyLecturerResultsScreen";

export default function LecturerResultsRoute() {
  const { tenant } = useTenant();
  const { available, db } = useGradingEngine();

  if (available === null || !db) {
    return (
      <AppShell role="lecturer" user={{ name: "Lecturer", role: "lecturer" }} schoolName={tenant?.name || ""} pageTitle="Results">
        <View style={[layout.fill, layout.centred]}><Spinner size="lg" /></View>
      </AppShell>
    );
  }
  return available ? <ScoreEntryScreen db={db} /> : <LegacyLecturerResultsScreen />;
}
