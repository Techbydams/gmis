/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// GMIS — Admin › School Structure (Phase 2)
// Route: /(tenant)/(admin)/structure
// Stages & levels · Classes/arms · Subjects · Starter templates.
// Tertiary faculties/departments/courses remain in Academic Setup.
// ============================================================

import { useCallback, useState } from "react";
import { ScrollView, RefreshControl, View } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card, Text, Spinner, Button, useToast } from "@/components/ui";
import { brand, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { Segmented, describeDbError } from "@/components/academic/shared";
import { StagesLevelsPanel } from "@/components/academic/StagesLevelsPanel";
import { ClassSectionsPanel } from "@/components/academic/ClassSectionsPanel";
import { LearningUnitsPanel } from "@/components/academic/LearningUnitsPanel";
import { TemplatesPanel } from "@/components/academic/TemplatesPanel";
import type { Stage, Level, Session, TeacherLite, LearningUnit } from "@/components/academic/types";

type Tab = "levels" | "classes" | "units" | "templates";

export default function SchoolStructure() {
  const router = useRouter();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const { showToast } = useToast();

  const [tab, setTab] = useState<Tab>("levels");
  const [stages, setStages] = useState<Stage[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [teachers, setTeachers] = useState<TeacherLite[]>([]);
  const [units, setUnits] = useState<LearningUnit[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const [st, lv, se, te, un] = await Promise.all([
      db.from("education_stages").select("id, stage_key, name, short_label, age_tier, sort_order, is_active").order("sort_order"),
      db.from("academic_levels").select("id, stage_id, level_code, name, sequence_order, is_terminal, is_active, next_level_id").order("sequence_order"),
      db.from("academic_sessions").select("id, name, start_year, end_year, is_current").order("start_year", { ascending: false }),
      db.from("lecturers").select("id, full_name, is_active").order("full_name"),
      db.from("courses").select("id, course_code, course_name, unit_type, enrollment_mode, stage_id, level_id, credit_units, is_compulsory, lecturer_id, is_active").order("course_name"),
    ]);
    // A tenant without the Phase 2 schema (0003/0006) can't use this screen yet.
    if (st.error?.code === "42P01" || lv.error?.code === "42703") { setUnavailable(true); }
    else if (st.error || lv.error) showToast({ message: describeDbError(st.error ?? lv.error), variant: "error" });
    setStages((st.data ?? []) as Stage[]);
    setLevels((lv.data ?? []) as Level[]);
    setSessions((se.data ?? []) as Session[]);
    setTeachers((te.data ?? []) as TeacherLite[]);
    setUnits((un.data ?? []) as LearningUnit[]);
    setLoading(false);
    setRefreshing(false);
  }, [db, showToast]);

  useAutoLoad(() => { if (db) load(); }, [db], { hasData: stages.length > 0 });

  const shellUser = { name: "Admin", role: "admin" as const };
  const title = "School structure";

  if (loading) {
    return (
      <AppShell role="admin" user={shellUser} schoolName={tenant?.name || ""} pageTitle={title} showBack onBack={() => router.back()}>
        <View style={[layout.fill, layout.centred]}><Spinner size="lg" label="Loading structure..." /></View>
      </AppShell>
    );
  }

  return (
    <AppShell role="admin" user={shellUser} schoolName={tenant?.name || ""} pageTitle={title}
      pageSubtitle={`Stages, ${terms.cohortPlural.toLowerCase()}, ${terms.sectionPlural.toLowerCase()} and ${terms.unitPlural.toLowerCase()}`}
      showBack onBack={() => router.back()}>
      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={brand.blue} />}
      >
        {unavailable ? (
          <Card variant="warning">
            <Text variant="label" color="primary">This school's database hasn't been upgraded to the multi-level structure yet.</Text>
            <Text variant="caption" color="muted">Ask GMIS support to apply the Phase 2 upgrade. Your existing faculties, departments and courses keep working in Academic Setup.</Text>
            <View style={{ marginTop: spacing[3], alignSelf: "flex-start" }}>
              <Button label="Open Academic Setup" size="sm" variant="secondary" onPress={() => router.push("/(tenant)/(admin)/academic")} />
            </View>
          </Card>
        ) : (
          <>
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              options={[
                { value: "levels", label: `Stages & ${terms.cohortPlural.toLowerCase()}` },
                { value: "classes", label: terms.sectionPlural },
                { value: "units", label: terms.unitPlural },
                { value: "templates", label: "Templates" },
              ]}
            />
            {db && tab === "levels" && (
              <StagesLevelsPanel db={db} stages={stages} levels={levels} onChanged={load} cohortWord={terms.cohort} />
            )}
            {db && tab === "classes" && (
              <ClassSectionsPanel db={db} stages={stages} levels={levels} sessions={sessions} teachers={teachers}
                terms={{ cohort: terms.cohort, section: terms.section, sectionPlural: terms.sectionPlural, educator: terms.educator, unitPlural: terms.unitPlural, cycle: terms.cycle }} />
            )}
            {db && tab === "units" && (
              <LearningUnitsPanel db={db} stages={stages} levels={levels} units={units} teachers={teachers} onChanged={load}
                terms={{ unit: terms.unit, unitPlural: terms.unitPlural, educator: terms.educator, cohort: terms.cohort }} />
            )}
            {db && tab === "templates" && (
              <TemplatesPanel db={db} onApplied={() => { load(); setTab("levels"); }} category={tenant?.config?.institutionCategory ?? null} />
            )}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
