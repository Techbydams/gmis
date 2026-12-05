// ============================================================
// GMIS — Student Results
// Route: /(tenant)/(student)/results
// Tables: results (joined with courses)
// Grading: CA/40 + Exam/60 = Total/100
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useMemo, useCallback } from "react";
import { View, ScrollView, TouchableOpacity, StyleSheet, RefreshControl } from "react-native";
import { useAuth }   from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { calcGPA, formatGPA, getHonourClass, gradeColor } from "@/lib/grading";
import { useGradingEngine, getStudentStanding, loadScales, type Standing } from "@/lib/grading/api";
import { gpa as engineGpa } from "@/lib/grading/engine";
import { Text, Card, Badge, SkeletonDashboard, EmptyState } from "@/components/ui";
import { GradientHero, Chip, Reveal } from "@/components/premium/Kit";
import { Icon } from "@/components/ui/Icon";
import { useStudentShellUser } from "@/hooks/useStudentShellUser";
import { AppShell } from "@/components/layout";
import { useTheme }     from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { brand, spacing, radius, fontSize, fontWeight, marketing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface Result {
  id: string; ca_score: number; exam_score: number;
  grade: string; grade_point: number; published: boolean;
  session: string; semester: string;
  courses: { course_code: string; course_name: string; credit_units: number };
}

const GRADE_RANGES: Record<string, string> = {
  A:"70–100", B:"60–69", C:"50–59", D:"45–49", E:"40–44", F:"0–39"
};

export default function StudentResults() {
  const { user, signOut }  = useAuth();
  const { tenant, slug }   = useTenant();
  const { colors, isDark } = useTheme();
  const { pagePadding }    = useResponsive();
  const [results,    setResults]    = useState<Result[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const [activeTab,  setActiveTab]  = useState("");
  // Grading engine schools (0007): standing + grade key come from the server.
  const { available: engine } = useGradingEngine();
  const [standing,   setStanding]   = useState<Standing | null>(null);
  const [gradeKey,   setGradeKey]   = useState<Record<string, string> | null>(null);

  const db = useMemo(() => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null, [tenant, slug]);

  useAutoLoad(() => { if (db && user && engine !== null) load(); }, [db, user, engine], { hasData: results.length > 0 });

  const load = async (isRefresh = false) => {
    if (!db || !user) return;
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      const { data: s } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
      if (!s) { setError("Student record not found."); return; }

      const { data, error: rErr } = await db
        .from("results")
        .select("id, ca_score, exam_score, grade, grade_point, published, session, semester, courses(course_code, course_name, credit_units)")
        .eq("student_id", (s as any).id)
        .eq("published", true)
        .order("session", { ascending: false });

      if (rErr) { setError("Could not load results."); return; }
      if (engine) {
        const [st, scales] = await Promise.all([getStudentStanding(db, (s as any).id), loadScales(db).catch(() => [])]);
        setStanding(st);
        const def = scales.find((x) => x.is_default);
        if (def) setGradeKey(Object.fromEntries(def.bands.map((b) => [b.label, `${b.min_score}–${b.max_score}`])));
      }
      const r = (data || []) as unknown as Result[];
      setResults(r);
      // Default to first tab
      const groups = groupResults(r);
      if (groups.length > 0 && !activeTab) setActiveTab(groups[0].key);
    } catch { setError("Something went wrong. Please try again."); }
    finally { setLoading(false); setRefreshing(false); }
  };

  // Group by session + semester
  const groupResults = (r: Result[]) => {
    const map = new Map<string, Result[]>();
    r.forEach((res) => {
      const key = `${res.session} · ${res.semester}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(res);
    });
    return Array.from(map.entries()).map(([key, rows]) => ({ key, rows }));
  };

  const groups     = useMemo(() => groupResults(results), [results]);
  const activeRows = groups.find((g) => g.key === activeTab)?.rows || [];

  // CGPA across all published results
  const allRows = results.map((r) => ({ credit_units: r.courses?.credit_units || 0, grade: r.grade }));
  const cgpa    = engine && standing ? (standing.cgpa ?? 0) : calcGPA(allRows);
  const pointMax = engine && standing ? standing.point_max : 5;
  const honour   = engine && standing ? standing.award_cumulative : getHonourClass(cgpa);
  const periodGpa = (rows: Result[]) => engine
    ? (engineGpa(rows.map((r) => ({ score: null, grade_point: r.grade_point ?? null, credit_units: r.courses?.credit_units ?? 0 }))) ?? 0)
    : calcGPA(rows.map((r) => ({ credit_units: r.courses?.credit_units || 0, grade: r.grade })));

  const shellUser = useStudentShellUser();

  // Grade distribution for active semester
  const gradeDistribution = useMemo(() => {
    const counts: Record<string, number> = gradeKey
      ? Object.fromEntries(Object.keys(gradeKey).map((k) => [k, 0]))
      : { A: 0, B: 0, C: 0, D: 0, E: 0, F: 0 };
    activeRows.forEach((r) => { if (r.grade in counts) counts[r.grade]++; });
    const total = activeRows.length;
    return Object.entries(counts)
      .filter(([, count]) => count > 0)
      .map(([grade, count]) => ({ grade, count, pct: total > 0 ? count / total : 0 }));
  }, [activeRows, gradeKey]);

  if (loading) return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} pageTitle="Results">
      <SkeletonDashboard />
    </AppShell>
  );

  return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} pageTitle="Results" onLogout={async () => signOut()}>
      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} tintColor={brand.blue} />}
      >
        {/* GPA hero */}
        <Reveal>
          <GradientHero photo="/media/solutions/universities-640.webp" minHeight={150}>
            <Text variant="caption" weight="semibold" style={{ color: marketing.onBrand }}>Cumulative GPA</Text>
            <Text variant="micro" style={{ color: marketing.onBrandSoft, marginTop: 2 }}>
              {engine ? "Follows your school's assessment structure" : "CA (40) + Exam (60) = Total (100)"}
            </Text>
            <View style={[layout.row, { alignItems: "flex-end", gap: spacing[2], marginTop: spacing[3] }]}>
              <Text style={{ fontSize: 46, lineHeight: 52, fontWeight: "800", color: marketing.onBrand, letterSpacing: -1 }}>
                {cgpa > 0 && pointMax !== null ? formatGPA(cgpa, pointMax ?? 5) : "—"}
              </Text>
              {pointMax !== null ? <Text variant="caption" weight="semibold" style={{ color: marketing.onBrandSoft, marginBottom: spacing[2] }}>/ {Number(pointMax).toFixed(2)}</Text> : null}
            </View>
            {honour ? <View style={{ marginTop: spacing[3] }}><Chip onBrand icon="status-success" label={honour} /></View> : null}
          </GradientHero>
        </Reveal>

        {/* Grade distribution bar chart — shown when active semester has results */}
        {gradeDistribution.length > 0 && (
          <Card padding="md">
            <Text variant="label" weight="bold" color="primary" style={{ marginBottom: spacing[3] }}>
              Grade distribution
            </Text>
            {gradeDistribution.map(({ grade, count, pct }) => (
              <View key={grade} style={[layout.row, { alignItems: "center", gap: spacing[3], marginBottom: spacing[2] }]}>
                {/* Grade label */}
                <Text style={{
                  width:      spacing[5],
                  fontSize:   fontSize.sm,
                  fontWeight: fontWeight.black,
                  color:      gradeColor(grade, isDark),
                }}>
                  {grade}
                </Text>
                {/* Bar track */}
                <View style={[styles.barTrack, { backgroundColor: colors.bg.hover, flex: 1 }]}>
                  <View
                    style={[
                      styles.barFill,
                      {
                        width:           `${Math.max(pct * 100, 4)}%` as any,
                        backgroundColor: gradeColor(grade, isDark),
                      },
                    ]}
                  />
                </View>
                {/* Count */}
                <Text style={{
                  width:    spacing[6],
                  fontSize: fontSize.xs,
                  color:    colors.text.muted,
                  textAlign: "right" as any,
                }}>
                  {count}
                </Text>
              </View>
            ))}
            {/* Grade key */}
            <View style={[layout.row, { flexWrap: "wrap", gap: spacing[3], marginTop: spacing[3], paddingTop: spacing[3], borderTopWidth: 1, borderTopColor: colors.border.subtle }]}>
              {Object.entries(gradeKey ?? GRADE_RANGES).map(([g, range]) => (
                <View key={g} style={[layout.row, { gap: spacing[1] }]}>
                  <Text style={{ fontSize: fontSize.xs, fontWeight: fontWeight.bold, color: gradeColor(g, isDark) }}>{g}</Text>
                  <Text variant="micro" color="muted">({range})</Text>
                </View>
              ))}
            </View>
          </Card>
        )}

        {/* Semester tabs */}
        {groups.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={[layout.row, { gap: spacing[2] }]}>
              {groups.map(({ key }) => (
                <TouchableOpacity
                  key={key}
                  onPress={() => setActiveTab(key)}
                  activeOpacity={0.75}
                  style={[
                    styles.tab,
                    {
                      backgroundColor: activeTab === key ? brand.blue : colors.bg.hover,
                      borderColor:     activeTab === key ? brand.blue : colors.border.DEFAULT,
                    },
                  ]}
                >
                  <Text style={{ fontSize: fontSize.sm, fontWeight: activeTab === key ? fontWeight.bold : fontWeight.normal, color: activeTab === key ? "#fff" : colors.text.secondary }}>
                    {key}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        )}

        {/* Results table */}
        {error ? (
          <EmptyState
            variant="error"
            title="Could not load results"
            description={error}
            actionLabel="Try again"
            onAction={() => load()}
          />
        ) : results.length === 0 ? (
          <EmptyState icon="nav-results" title="No results published" description="Results appear once your lecturer uploads them and admin releases them." />
        ) : activeRows.length > 0 ? (
          <Card>
            {/* Semester GPA */}
            <View style={[layout.rowBetween, { marginBottom: spacing[4] }]}>
              <Text variant="label" weight="bold" color="primary">{activeTab}</Text>
              <View style={[layout.row, { gap: spacing[2] }]}>
                <Text variant="caption" color="muted">Semester GPA:</Text>
                <Text variant="label" weight="bold" color="brand">
                  {formatGPA(periodGpa(activeRows), pointMax ?? 5)}
                </Text>
              </View>
            </View>

            {/* Table header */}
            <View style={[styles.tableRow, { borderBottomColor: colors.border.DEFAULT }]}>
              {["Course", "CA", "Exam", "Total", "Grade", "Units", "Points"].map((h) => (
                <Text key={h} style={[styles.th, { color: colors.text.muted }]}>{h}</Text>
              ))}
            </View>

            {/* Rows */}
            {activeRows.map((r, i) => {
              const total = (r.ca_score || 0) + (r.exam_score || 0);
              const gc    = gradeColor(r.grade, isDark);
              return (
                <View
                  key={r.id}
                  style={[
                    styles.tableRow,
                    i < activeRows.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
                  ]}
                >
                  <View style={styles.courseCell}>
                    <Text style={{ fontSize: fontSize.sm, fontWeight: fontWeight.semibold, color: colors.text.primary }}>{r.courses?.course_code}</Text>
                    <Text style={{ fontSize: fontSize["2xs"], color: colors.text.muted }} numberOfLines={1}>{r.courses?.course_name}</Text>
                  </View>
                  <Text style={[styles.td, { color: colors.text.secondary }]}>{r.ca_score ?? "—"}</Text>
                  <Text style={[styles.td, { color: colors.text.secondary }]}>{r.exam_score ?? "—"}</Text>
                  <Text style={[styles.td, { color: colors.text.primary, fontWeight: fontWeight.bold }]}>{total}</Text>
                  <Text style={[styles.td, { color: gc, fontWeight: fontWeight.black }]}>{r.grade}</Text>
                  <Text style={[styles.td, { color: colors.text.secondary }]}>{r.courses?.credit_units}</Text>
                  <Text style={[styles.td, { color: colors.text.secondary }]}>{r.grade_point?.toFixed(1)}</Text>
                </View>
              );
            })}

            {/* Total row */}
            <View style={[styles.tableRow, { borderTopWidth: 1, borderTopColor: colors.border.DEFAULT, paddingTop: spacing[2] }]}>
              <Text style={{ flex: 3, fontSize: fontSize.sm, fontWeight: fontWeight.bold, color: colors.text.primary }}>Total</Text>
              <Text style={[styles.td]} />
              <Text style={[styles.td]} />
              <Text style={[styles.td]} />
              <Text style={[styles.td]} />
              <Text style={[styles.td, { color: brand.blue, fontWeight: fontWeight.bold }]}>
                {activeRows.reduce((s, r) => s + (r.courses?.credit_units || 0), 0)}
              </Text>
              <Text style={[styles.td]} />
            </View>
          </Card>
        ) : null}

      </ScrollView>
    </AppShell>
  );
}

const styles = StyleSheet.create({
  tab:        { paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderRadius: radius.lg, borderWidth: 1 },
  tableRow:   { flexDirection: "row", alignItems: "center", paddingVertical: spacing[2], gap: spacing[1] },
  th:         { flex: 1, fontSize: fontSize["2xs"], fontWeight: fontWeight.bold, textTransform: "uppercase" as any, letterSpacing: 0.5 },
  td:         { flex: 1, fontSize: fontSize.sm, textAlign: "center" as any },
  courseCell: { flex: 3 },
  barTrack: {
    height:       spacing[2] + 2,
    borderRadius: radius.full,
    overflow:     "hidden",
  },
  barFill: {
    height:       "100%",
    borderRadius: radius.full,
    opacity:      0.85,
  },
});
