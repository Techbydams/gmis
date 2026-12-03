/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Admin › Grading Studio (Phase 3): scales, assessment structures,
// distinctions, per-stage defaults and rankings.

import { useCallback, useState } from "react";
import { ScrollView, RefreshControl, View } from "react-native";
import { useRouter } from "expo-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { AppShell } from "@/components/layout";
import { Spinner, useToast } from "@/components/ui";
import { brand, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { Segmented, describeDbError } from "@/components/academic/shared";
import { loadScales, loadBlueprints, loadAwards, getGradingConfig, type ScaleRow, type BlueprintRow, type AwardRow } from "@/lib/grading/api";
import { ScalesPanel } from "./ScalesPanel";
import { BlueprintsPanel } from "./BlueprintsPanel";
import { AwardsPanel } from "./AwardsPanel";
import { DefaultsPanel } from "./DefaultsPanel";

type Tab = "scales" | "structures" | "awards" | "defaults";

export function GradingStudio({ db }: { db: SupabaseClient }) {
  const router = useRouter();
  const { tenant } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();

  const [tab, setTab] = useState<Tab>("scales");
  const [scales, setScales] = useState<ScaleRow[]>([]);
  const [blueprints, setBlueprints] = useState<BlueprintRow[]>([]);
  const [awards, setAwards] = useState<AwardRow[]>([]);
  const [rankings, setRankings] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, b, a, cfg] = await Promise.all([loadScales(db), loadBlueprints(db), loadAwards(db), getGradingConfig(db)]);
      setScales(s); setBlueprints(b); setAwards(a); setRankings(!!cfg?.enable_rankings);
    } catch (e: any) {
      showToast({ message: describeDbError(e), variant: "error" });
    } finally { setLoading(false); setRefreshing(false); }
  }, [db, showToast]);

  useAutoLoad(() => { load(); }, [db], { hasData: scales.length > 0 });

  const shellUser = { name: "Admin", role: "admin" as const };

  return (
    <AppShell role="admin" user={shellUser} schoolName={tenant?.name || ""} pageTitle="Grading"
      pageSubtitle="Scales, assessment structures, distinctions" showBack onBack={() => router.back()}>
      {loading ? (
        <View style={[layout.fill, layout.centred]}><Spinner size="lg" label="Loading grading setup..." /></View>
      ) : (
        <ScrollView
          style={[layout.fill, { backgroundColor: colors.bg.primary }]}
          contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={brand.blue} />}
        >
          <Segmented<Tab>
            value={tab}
            onChange={setTab}
            options={[
              { value: "scales", label: "Scales" },
              { value: "structures", label: "Assessments" },
              { value: "awards", label: "Distinctions" },
              { value: "defaults", label: "Defaults" },
            ]}
          />
          {tab === "scales" && <ScalesPanel db={db} scales={scales} onChanged={load} />}
          {tab === "structures" && <BlueprintsPanel db={db} blueprints={blueprints} scales={scales} onChanged={load} />}
          {tab === "awards" && <AwardsPanel db={db} scales={scales} awards={awards} onChanged={load} />}
          {tab === "defaults" && <DefaultsPanel db={db} scales={scales} blueprints={blueprints} rankings={rankings} onChanged={load} />}
          <View style={{ height: spacing[8] }} />
        </ScrollView>
      )}
    </AppShell>
  );
}
