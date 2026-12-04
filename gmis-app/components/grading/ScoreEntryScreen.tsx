/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Lecturer/teacher › score entry (Phase 3). Columns come from the subject's
// assessment structure; totals/grades are previewed with the same engine the
// server uses, and saved through submit_assessment_scores (server computes the
// stored grade). Submitting locks the results.

import { useCallback, useEffect, useMemo, useState } from "react";
import { View, ScrollView, TextInput, StyleSheet, Alert, RefreshControl } from "react-native";
import { useRouter } from "expo-router";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Text, Card, Badge, Button, Spinner, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { brand, spacing, radius, fontSize } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote, describeDbError } from "@/components/academic/shared";
import { rollup, type AssessmentComponent, type GradingScale } from "@/lib/grading/engine";
import { loadScales, resolveForCourse } from "@/lib/grading/api";

interface CourseOpt { id: string; code: string; name: string; sectionId: string | null }
interface PeriodOpt { id: string; label: string; is_current: boolean }
interface StudentRow { id: string; name: string; identifier: string }
type Grid = Record<string, Record<string, string>>; // studentId → componentId → raw input

export function ScoreEntryScreen({ db }: { db: SupabaseClient }) {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const { showToast } = useToast();

  const [lecturerName, setLecturerName] = useState("");
  const [courses, setCourses] = useState<CourseOpt[]>([]);
  const [periods, setPeriods] = useState<PeriodOpt[]>([]);
  const [courseKey, setCourseKey] = useState("");
  const [periodId, setPeriodId] = useState("");
  const [components, setComponents] = useState<AssessmentComponent[]>([]);
  const [scale, setScale] = useState<GradingScale | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [grid, setGrid] = useState<Grid>({});
  const [locked, setLocked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [saving, setSaving] = useState<"draft" | "final" | null>(null);

  const course = courses.find((c) => `${c.id}|${c.sectionId ?? ""}` === courseKey) ?? null;

  // ── courses (owned + allocated) and periods ─────────────
  const loadBase = useCallback(async () => {
    if (!user) return;
    const { data: lec } = await db.from("lecturers").select("id, full_name").eq("supabase_uid", user.id).maybeSingle();
    if (!lec) { setLoading(false); return; }
    setLecturerName((lec as any).full_name ?? "");
    const [owned, alloc, sems] = await Promise.all([
      db.from("courses").select("id, course_code, course_name").eq("lecturer_id", (lec as any).id).eq("is_active", true).order("course_code"),
      db.from("teaching_allocations").select("course_id, class_section_id, courses(id, course_code, course_name), class_sections(name)").eq("lecturer_id", (lec as any).id).eq("is_active", true).not("course_id", "is", null),
      db.from("semesters").select("id, name, is_current, academic_sessions(name, start_year)").order("created_at", { ascending: false }),
    ]);
    const list: CourseOpt[] = ((owned.data ?? []) as any[]).map((c) => ({ id: c.id, code: c.course_code, name: c.course_name, sectionId: null }));
    for (const a of (alloc.data ?? []) as any[]) {
      if (!a.courses || list.some((c) => c.id === a.course_id && c.sectionId === null)) continue;
      list.push({ id: a.course_id, code: a.courses.course_code, name: `${a.courses.course_name}${a.class_sections?.name ? ` · ${a.class_sections.name}` : ""}`, sectionId: a.class_section_id });
    }
    setCourses(list);
    const ps: PeriodOpt[] = ((sems.data ?? []) as any[]).map((s) => ({ id: s.id, label: `${s.name} · ${s.academic_sessions?.name ?? ""}`, is_current: !!s.is_current }));
    setPeriods(ps);
    setPeriodId((p) => p || ps.find((x) => x.is_current)?.id || ps[0]?.id || "");
    setCourseKey((k) => k || (list[0] ? `${list[0].id}|${list[0].sectionId ?? ""}` : ""));
    setLoading(false);
  }, [db, user]);

  useEffect(() => { loadBase(); }, [loadBase]);

  // ── sheet for course + period ───────────────────────────
  const loadSheet = useCallback(async () => {
    if (!course || !periodId) return;
    setLoadingSheet(true);
    try {
      const { scaleId, blueprintId } = await resolveForCourse(db, course.id);
      const [comps, scales, regs, scores, results] = await Promise.all([
        db.from("assessment_components").select("id, code, name, component_type, weight, max_score, sort_order").eq("blueprint_id", blueprintId).order("sort_order"),
        loadScales(db),
        db.from("semester_registrations").select("student_id, students(id, first_name, last_name, matric_number, admission_number, class_section_id)").eq("course_id", course.id).eq("status", "registered"),
        db.from("assessment_scores").select("student_id, component_id, raw_score").eq("course_id", course.id).eq("period_id", periodId),
        db.from("results").select("student_id, is_locked, published").eq("course_id", course.id).eq("period_id", periodId),
      ]);
      setComponents(((comps.data ?? []) as any[]).map((c) => ({ ...c, weight: Number(c.weight), max_score: Number(c.max_score) })));
      setScale(scales.find((s) => s.id === scaleId) ?? null);

      // Prefer the server roster (0009): works for section-allocated teachers too.
      const rosterRpc = await db.rpc("get_course_roster", { p_course_id: course.id, p_section_id: course.sectionId });
      const seen = new Set<string>();
      const roster: StudentRow[] = [];
      if (!rosterRpc.error && Array.isArray(rosterRpc.data)) {
        for (const r of rosterRpc.data as any[]) {
          if (seen.has(r.student_id)) continue;
          seen.add(r.student_id);
          roster.push({ id: r.student_id, name: `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim(), identifier: r.identifier ?? "" });
        }
      }
      for (const r of rosterRpc.error ? ((regs.data ?? []) as any[]) : []) {
        const s = r.students;
        if (!s || seen.has(s.id)) continue;
        if (course.sectionId && s.class_section_id !== course.sectionId) continue;
        seen.add(s.id);
        roster.push({ id: s.id, name: `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim(), identifier: s.matric_number || s.admission_number || "" });
      }
      roster.sort((a, b) => a.name.localeCompare(b.name));
      setStudents(roster);

      const g: Grid = {};
      for (const sc of (scores.data ?? []) as any[]) {
        g[sc.student_id] = { ...(g[sc.student_id] ?? {}), [sc.component_id]: sc.raw_score === null ? "" : String(Number(sc.raw_score)) };
      }
      setGrid(g);
      setLocked(new Set(((results.data ?? []) as any[]).filter((r) => r.is_locked || r.published).map((r) => r.student_id)));
    } catch (e: any) {
      showToast({ message: describeDbError(e), variant: "error" });
    } finally { setLoadingSheet(false); }
  }, [db, course, periodId, showToast]);

  useEffect(() => { loadSheet(); }, [loadSheet]);

  const setCell = (sid: string, cid: string, v: string) =>
    setGrid((g) => ({ ...g, [sid]: { ...(g[sid] ?? {}), [cid]: v.replace(/[^0-9.]/g, "") } }));

  const preview = useMemo(() => {
    const out: Record<string, ReturnType<typeof rollup> | null> = {};
    if (!scale) return out;
    for (const s of students) {
      const row = grid[s.id] ?? {};
      const scores: Record<string, number | null> = {};
      let any = false;
      for (const c of components) {
        const v = row[c.id];
        scores[c.id] = v === undefined || v === "" ? null : Number(v);
        if (scores[c.id] !== null) any = true;
      }
      out[s.id] = any ? rollup({ components, scores, scale }) : null;
    }
    return out;
  }, [grid, students, components, scale]);

  const invalidCell = (cid: string, v: string | undefined) => {
    if (v === undefined || v === "") return false;
    const n = Number(v); const c = components.find((x) => x.id === cid);
    return Number.isNaN(n) || !c || n < 0 || n > c.max_score;
  };

  const submit = async (finalize: boolean) => {
    if (!course) return;
    const rows: { student_id: string; component_id: string; raw_score: number | null }[] = [];
    for (const s of students) {
      if (locked.has(s.id)) continue;
      for (const c of components) {
        const v = grid[s.id]?.[c.id];
        if (v === undefined) continue;
        if (invalidCell(c.id, v)) { showToast({ message: `${s.name}: ${c.name} must be between 0 and ${c.max_score}`, variant: "warning" }); return; }
        rows.push({ student_id: s.id, component_id: c.id, raw_score: v === "" ? null : Number(v) });
      }
    }
    if (rows.length === 0) { showToast({ message: "Nothing to save yet", variant: "info" }); return; }
    const go = async () => {
      setSaving(finalize ? "final" : "draft");
      const { error } = await db.rpc("submit_assessment_scores", { p_course_id: course.id, p_period_id: periodId, p_rows: rows, p_finalize: finalize });
      setSaving(null);
      if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
      showToast({ message: finalize ? "Submitted. Results are locked for review." : "Draft saved", variant: "success" });
      loadSheet();
    };
    if (finalize) {
      Alert.alert("Submit scores", "After submitting you can't edit these scores; an administrator reviews and publishes them.", [
        { text: "Cancel", style: "cancel" }, { text: "Submit", style: "destructive", onPress: go },
      ]);
    } else go();
  };

  const shellUser = { name: lecturerName || "Lecturer", role: "lecturer" as const };
  const inputStyle = [styles.cell, { backgroundColor: colors.bg.input, borderColor: colors.border.DEFAULT, color: colors.text.primary }];

  return (
    <AppShell role="lecturer" user={shellUser} schoolName={tenant?.name || ""} pageTitle={terms.resultPlural}
      pageSubtitle="Enter assessment scores" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      {loading ? (
        <View style={[layout.fill, layout.centred]}><Spinner size="lg" /></View>
      ) : (
        <ScrollView
          style={[layout.fill, { backgroundColor: colors.bg.primary }]}
          contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}
          refreshControl={<RefreshControl refreshing={loadingSheet} onRefresh={loadSheet} tintColor={brand.blue} />}
        >
          {courses.length === 0 ? (
            <Card><EmptyNote icon="academic-course" text={`No ${terms.unitPlural.toLowerCase()} are assigned to you yet.`} /></Card>
          ) : (
            <>
              <SelectModal label={terms.unit} value={courseKey} options={courses.map((c) => ({ value: `${c.id}|${c.sectionId ?? ""}`, label: `${c.code} · ${c.name}` }))} onChange={setCourseKey} />
              <SelectModal label={terms.period} value={periodId} options={periods.map((p) => ({ value: p.id, label: `${p.label}${p.is_current ? " (current)" : ""}` }))} onChange={setPeriodId} />

              {scale && components.length > 0 && (
                <View style={[layout.rowWrap, { gap: spacing[1] }]}>
                  {components.map((c) => <Badge key={c.id} label={`${c.name} ${c.weight}% · /${c.max_score}`} variant={c.component_type === "exam" ? "indigo" : "blue"} size="xs" />)}
                  <Badge label={`${scale.name} · out of ${scale.score_max}`} variant="gray" size="xs" />
                </View>
              )}

              {loadingSheet ? <Spinner label="Loading roster..." /> : students.length === 0 ? (
                <Card><EmptyNote icon="nav-students" text={`No registered ${terms.learnerPlural.toLowerCase()} for this ${terms.unit.toLowerCase()}.`} /></Card>
              ) : (
                <Card padding="sm">
                  <ScrollView horizontal showsHorizontalScrollIndicator>
                    <View>
                      <View style={[layout.row, styles.headerRow, { borderBottomColor: colors.border.DEFAULT }]}>
                        <Text variant="micro" color="muted" style={styles.nameCol}>{terms.learner}</Text>
                        {components.map((c) => <Text key={c.id} variant="micro" color="muted" style={styles.scoreCol}>{c.code.toUpperCase()} /{c.max_score}</Text>)}
                        <Text variant="micro" color="muted" style={styles.scoreCol}>Total</Text>
                        <Text variant="micro" color="muted" style={styles.scoreCol}>Grade</Text>
                      </View>
                      {students.map((s) => {
                        const p = preview[s.id];
                        const isLocked = locked.has(s.id);
                        return (
                          <View key={s.id} style={[layout.row, styles.row, { borderBottomColor: colors.border.subtle }]}>
                            <View style={styles.nameCol}>
                              <Text variant="label" color="primary" numberOfLines={1}>{s.name}</Text>
                              <Text variant="micro" color="muted">{s.identifier}{isLocked ? " · locked" : ""}</Text>
                            </View>
                            {components.map((c) => {
                              const v = grid[s.id]?.[c.id] ?? "";
                              return (
                                <View key={c.id} style={styles.scoreCol}>
                                  <TextInput
                                    value={v}
                                    editable={!isLocked}
                                    onChangeText={(t) => setCell(s.id, c.id, t)}
                                    keyboardType="decimal-pad"
                                    accessibilityLabel={`${s.name} ${c.name}`}
                                    style={[...inputStyle, invalidCell(c.id, v) && { borderColor: colors.status.error }, isLocked && { opacity: 0.5 }]}
                                  />
                                </View>
                              );
                            })}
                            <Text variant="label" color="primary" weight="bold" style={styles.scoreCol}>{p ? p.score : "—"}</Text>
                            <View style={styles.scoreCol}>
                              {p ? <Badge label={p.label} variant={!p.complete ? "amber" : p.is_pass ? "green" : "red"} size="xs" /> : <Text variant="micro" color="muted">—</Text>}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </ScrollView>
                </Card>
              )}

              {students.length > 0 && (
                <View style={[layout.row, { gap: spacing[3] }]}>
                  <Button label="Save draft" variant="secondary" loading={saving === "draft"} onPress={() => submit(false)} />
                  <Button label="Submit" variant="primary" iconLeft="action-send" loading={saving === "final"} onPress={() => submit(true)} />
                </View>
              )}
              <Text variant="micro" color="muted">Amber grades are incomplete (some components missing). Grades shown are previews; the server stores the final grade.</Text>
            </>
          )}
          <View style={{ height: spacing[8] }} />
        </ScrollView>
      )}
    </AppShell>
  );
}

const styles = StyleSheet.create({
  headerRow: { paddingVertical: spacing[2], borderBottomWidth: 1 },
  row:       { paddingVertical: spacing[2], borderBottomWidth: StyleSheet.hairlineWidth },
  nameCol:   { width: 180, paddingRight: spacing[2] },
  scoreCol:  { width: 76, paddingHorizontal: spacing[1] },
  cell:      { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing[2], paddingVertical: spacing[1], fontSize: fontSize.sm, textAlign: "center" },
});
