// ============================================================
// GMIS — Learner Dashboard
//
// One screen for every kind of institution. What it shows comes from:
//  · the institution type (lib/studentExperience + useTerminology):
//    university → courses, semesters, GPA/CGPA, registration;
//    school     → subjects, terms, report cards, fees;
//  · the school's feature entitlements (lib/features);
//  · what the school's database actually has (report cards are optional).
//
// Visual rules: light, calm, one accent colour (ACCENT below) so a school's
// own brand colour can replace it later. Status colours only for status.
// Mobile first: one column on phones, two columns from tablet width.
//
// Schema notes (confirmed): students.profile_photo, attendance_records.status
// ('present' | 'absent'), notifications.user_id (null = everyone).
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useMemo, type ReactNode } from "react";
import { View, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Image } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter }     from "expo-router";
import { useAuth }       from "@/context/AuthContext";
import { useTenant }     from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { formatGPA, getHonourClass, timeAgo, greeting } from "@/lib/helpers";
import { Text, SkeletonDashboard } from "@/components/ui";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { Icon, type IconName } from "@/components/ui/Icon";
import { AppShell } from "@/components/layout";
import { StudentStatusStrip } from "@/components/dashboard/StudentStatusStrip";
import { useTheme }      from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { STUDENT_ROUTES, studentActions, cohortLabel } from "@/lib/studentExperience";
import { brand, marketing, spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";

/** The one accent colour on this screen. Swap for the school's brand colour later. */
const ACCENT      = brand.blue;
const ACCENT_SOFT = brand.blueAlpha10;

interface Student {
  id: string; first_name: string; last_name: string;
  matric_number: string | null; admission_number?: string | null;
  level: string | null; status: string;
  gpa: number | null; cgpa: number | null;
  profile_photo: string | null; department_id: string | null;
  class_section_id?: string | null;
}

interface ClassSlot {
  id: string; start_time: string; end_time: string; venue: string | null;
  courses: { course_code: string; course_name: string } | null;
}

interface Notice {
  id: string; title: string; message: string; type: string | null;
  is_read: boolean; created_at: string;
}

interface LatestReport { label: string; average: number | null; position: number | null; classSize: number | null }

const hhmm = (t?: string | null) => (t || "").slice(0, 5);
const toMinutes = (t?: string | null) => { const [h, m] = (t || "00:00").split(":").map(Number); return h * 60 + (m || 0); };

export default function StudentDashboard() {
  const router               = useRouter();
  const { user, signOut }    = useAuth();
  const { tenant, slug }     = useTenant();
  const { colors }           = useTheme();
  const { pagePadding, isPhone, isMobile } = useResponsive();
  const { terms, k12 }       = useTerminology();
  const insets               = useSafeAreaInsets();

  const [student,    setStudent]    = useState<Student | null>(null);
  const [deptName,   setDeptName]   = useState("");
  const [className,  setClassName]  = useState("");
  const [period,     setPeriod]     = useState<{ session: string | null; term: string | null }>({ session: null, term: null });
  const [classes,    setClasses]    = useState<ClassSlot[]>([]);
  const [notices,    setNotices]    = useState<Notice[]>([]);
  const [stats,      setStats]      = useState({ units: 0, paidFees: 0, totalFees: 0, attendance: -1 });
  const [report,     setReport]     = useState<LatestReport | null>(null);
  // Schools with the fee ledger show the real balance in the status strip, so the count tile hides.
  const [hasLedger,  setHasLedger]  = useState(false);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,      setError]      = useState<string | null>(null);

  const db = useMemo(() => {
    if (!tenant) return null;
    return getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!);
  }, [tenant, slug]);

  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);
  const go  = (href: string) => router.push(href as any);

  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !!student });

  // ── Data ─────────────────────────────────────────────────
  const load = async (isRefresh = false) => {
    if (!db || !user) return;
    if (!isRefresh) setLoading(true);
    setError(null);
    try {
      // "*" keeps this working on every schema version (admission_number is newer).
      const { data: s, error: sErr } = await db.from("students").select("*").eq("supabase_uid", user.id).maybeSingle();
      if (sErr) { setError("We couldn't load your profile. Pull down to try again."); return; }
      if (!s)   { setError("Your record was not found. Please contact your school office."); return; }
      const me = s as Student;
      setStudent(me);

      await Promise.allSettled([
        loadPeriod(),
        !k12 && me.department_id ? loadDepartment(me.department_id) : Promise.resolve(),
        k12 && me.class_section_id ? loadClass(me.class_section_id) : Promise.resolve(),
        loadToday(me.id),
        loadNotices(me.id),
        loadStats(me.id),
        k12 ? loadLatestReport(me.id) : Promise.resolve(),
      ]);
    } catch {
      setError("Something went wrong. Pull down to try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const loadPeriod = async () => {
    const { data } = await db!.from("org_settings_public").select("current_session, current_semester").limit(1).maybeSingle();
    if (data) setPeriod({ session: (data as any).current_session ?? null, term: (data as any).current_semester ?? null });
  };

  const loadDepartment = async (id: string) => {
    const { data } = await db!.from("departments").select("name").eq("id", id).maybeSingle();
    if (data) setDeptName((data as any).name || "");
  };

  // Schools: the learner's class (e.g. "Primary 4 A") from Phase 2 class sections.
  const loadClass = async (id: string) => {
    const { data } = await db!.from("class_sections").select("name").eq("id", id).maybeSingle();
    if (data) setClassName((data as any).name || "");
  };

  const loadToday = async (sid: string) => {
    const days  = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const { data: regs } = await db!.from("semester_registrations").select("course_id").eq("student_id", sid).eq("status", "registered");
    if (!regs?.length) return;
    const { data } = await db!.from("timetable")
      .select("id, start_time, end_time, venue, courses(course_code, course_name)")
      .in("course_id", regs.map((r: any) => r.course_id))
      .eq("day_of_week", days[new Date().getDay()])
      .order("start_time");
    if (data) setClasses(data as unknown as ClassSlot[]);
  };

  const loadNotices = async (sid: string) => {
    const { data } = await db!.from("notifications")
      .select("id, title, message, type, is_read, created_at")
      .or(`user_id.eq.${sid},user_id.is.null`)
      .order("created_at", { ascending: false })
      .limit(5);
    if (data) setNotices(data as Notice[]);
  };

  const loadStats = async (sid: string) => {
    const [regs, paid, fees, att] = await Promise.allSettled([
      db!.from("semester_registrations").select("*", { count: "exact", head: true }).eq("student_id", sid).eq("status", "registered"),
      db!.from("student_payments").select("*", { count: "exact", head: true }).eq("student_id", sid).eq("status", "success"),
      db!.from("fee_structure").select("*", { count: "exact", head: true }).eq("is_active", true),
      db!.from("attendance_records").select("status").eq("student_id", sid),
    ]);
    if (can(STUDENT_ROUTES.payments)) {
      const { error: lErr } = await db!.rpc("get_student_ledger", { p_student_id: sid });
      setHasLedger(!lErr);
    }
    let attendance = -1;
    if (att.status === "fulfilled" && att.value.data?.length) {
      const rows = att.value.data as any[];
      attendance = Math.round((rows.filter((r) => (r.status || "").toLowerCase() === "present").length / rows.length) * 100);
    }
    setStats({
      units:     regs.status === "fulfilled" ? (regs.value.count ?? 0) : 0,
      paidFees:  paid.status === "fulfilled" ? (paid.value.count ?? 0) : 0,
      totalFees: fees.status === "fulfilled" ? (fees.value.count ?? 0) : 0,
      attendance,
    });
  };

  // Report cards exist only on schools with the grading engine (migration 0008).
  const loadLatestReport = async (sid: string) => {
    const { data, error: e } = await db!.from("report_cards")
      .select("average, position, class_size, published_at, semesters(name, academic_sessions(name))")
      .eq("student_id", sid).eq("status", "published")
      .order("published_at", { ascending: false }).limit(1).maybeSingle();
    if (e || !data) return;
    const r = data as any;
    setReport({
      label: [r.semesters?.name, r.semesters?.academic_sessions?.name].filter(Boolean).join(" · "),
      average: r.average, position: r.position, classSize: r.class_size,
    });
  };

  const signOutToLogin = async () => { await signOut(); router.replace("/(tenant)/login"); };

  // ── Status screens ──────────────────────────────────────
  if (!loading && (student?.status === "pending" || student?.status === "suspended")) {
    const pending = student.status === "pending";
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary, padding: spacing[6] }]}>
        <View style={[styles.statusIcon, { backgroundColor: pending ? colors.status.warningBg : colors.status.errorBg }]}>
          <Icon name={pending ? "status-pending" : "status-locked"} size="xl" color={pending ? colors.status.warning : colors.status.error} />
        </View>
        <Text variant="title" color="primary" align="center" style={{ marginTop: spacing[4], marginBottom: spacing[2] }}>
          {pending ? "Awaiting approval" : "Account suspended"}
        </Text>
        <Text variant="body" color="secondary" align="center" style={{ maxWidth: 340, marginBottom: spacing[6] }}>
          {pending
            ? `Hi ${student.first_name}, your registration at ${tenant?.name ?? "your school"} is waiting for approval. You'll be able to sign in fully once it's approved.`
            : `Please contact the ${tenant?.name ?? "school"} office for help.`}
        </Text>
        <TouchableOpacity onPress={signOutToLogin} style={[styles.ghostBtn, { borderColor: colors.border.DEFAULT }]} activeOpacity={0.7}>
          <Text variant="label" color="secondary">Sign out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const firstName  = student?.first_name || user?.email?.split("@")[0] || terms.learner;
  const lastName   = student?.last_name  || "";
  const fullName   = `${firstName} ${lastName}`.trim();
  const identifier = (k12 ? student?.admission_number : null) || student?.matric_number || student?.admission_number || null;
  const cohort     = cohortLabel(student?.level, terms, k12);

  const shell = (children: ReactNode, title?: string) => (
    <AppShell
      role="student"
      user={{ name: fullName, role: "student" as const, sub: identifier ?? undefined, avatarUrl: student?.profile_photo ?? null }}
      schoolName={tenant?.name || ""}
      schoolLogoUrl={tenant?.logo_url}
      pageTitle={title}
      onLogout={signOutToLogin}
    >
      {children}
    </AppShell>
  );

  if (loading) {
    return shell(
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} showsVerticalScrollIndicator={false}>
        <SkeletonDashboard />
      </ScrollView>, "Home",
    );
  }

  if (error) {
    return shell(
      <View style={[layout.fill, layout.centred, { padding: spacing[6], backgroundColor: colors.bg.primary }]}>
        <Icon name="status-error" size="2xl" color={colors.status.error} />
        <Text variant="subtitle" color="primary" align="center" style={{ marginTop: spacing[4], marginBottom: spacing[2] }}>
          Couldn't load your dashboard
        </Text>
        <Text variant="caption" color="muted" align="center" style={{ marginBottom: spacing[5], maxWidth: 320 }}>{error}</Text>
        <TouchableOpacity onPress={() => load()} style={[styles.ghostBtn, { borderColor: colors.border.DEFAULT }]} activeOpacity={0.7}>
          <Text variant="label" color="secondary">Try again</Text>
        </TouchableOpacity>
      </View>, "Home",
    );
  }

  // ── Derived ─────────────────────────────────────────────
  const nowMin    = new Date().getHours() * 60 + new Date().getMinutes();
  const upcoming  = classes.filter((c) => toMinutes(c.end_time) > nowMin);
  const nextClass = upcoming[0] ?? null;
  const ongoing   = nextClass ? toMinutes(nextClass.start_time) <= nowMin : false;
  const unread    = notices.filter((n) => !n.is_read).length;
  const lessonWord = k12 ? "lesson" : "class";

  const periodLine = [period.term, period.session].filter(Boolean).join(" · ");
  const subLine    = [identifier, k12 ? className || cohort : deptName || cohort].filter(Boolean).join(" · ");

  const actions = studentActions(terms, k12).filter((a) => can(a.href)).slice(0, 8);

  // Snapshot tiles: what matters for this kind of institution, only if the school has the feature.
  const tiles: { key: string; label: string; value: string; hint: string; tone?: "good" | "warn"; href: string }[] = [];
  if (!k12 && can(STUDENT_ROUTES.results)) {
    const g = student?.cgpa || student?.gpa || 0;
    tiles.push({ key: "gpa", label: student?.cgpa ? `C${terms.average}` : terms.average, value: g > 0 ? formatGPA(g) : "—",
      hint: g > 0 ? getHonourClass(g) : "No results yet", href: STUDENT_ROUTES.results });
  }
  if (k12 && can(STUDENT_ROUTES.reportCards)) {
    tiles.push({ key: "report", label: terms.average, value: report?.average != null ? `${Math.round(report.average * 10) / 10}%` : "—",
      hint: report?.label || `No ${terms.result.toLowerCase()} yet`, href: STUDENT_ROUTES.reportCards });
  }
  tiles.push({ key: "att", label: "Attendance", value: stats.attendance >= 0 ? `${stats.attendance}%` : "—",
    hint: stats.attendance < 0 ? "Not recorded yet" : `This ${terms.period.toLowerCase()}`,
    tone: stats.attendance < 0 ? undefined : stats.attendance >= 75 ? "good" : "warn", href: STUDENT_ROUTES.timetable });
  tiles.push({ key: "units", label: terms.unitPlural, value: String(stats.units),
    hint: k12 ? "Taking this term" : "Registered", href: k12 ? STUDENT_ROUTES.timetable : STUDENT_ROUTES.courses });
  if (can(STUDENT_ROUTES.payments) && !hasLedger) {
    const allPaid = stats.totalFees > 0 && stats.paidFees >= stats.totalFees;
    tiles.push({ key: "fees", label: "Fees", value: stats.totalFees === 0 ? "—" : allPaid ? "Paid" : `${stats.paidFees}/${stats.totalFees}`,
      hint: stats.totalFees === 0 ? "Nothing due" : allPaid ? "All items settled" : "Items paid",
      tone: stats.totalFees === 0 ? undefined : allPaid ? "good" : "warn", href: STUDENT_ROUTES.payments });
  }

  const twoCol = !isMobile;
  const toneColor = (t?: "good" | "warn") => t === "good" ? colors.status.success : t === "warn" ? colors.status.warning : colors.text.primary;

  // ── Pieces ──────────────────────────────────────────────
  const Section = ({ title, action, onAction, children }: { title: string; action?: string; onAction?: () => void; children: ReactNode }) => (
    <View style={{ gap: spacing[3] }}>
      <View style={layout.rowBetween}>
        <Text variant="label" weight="semibold" color="primary">{title}</Text>
        {action && onAction && (
          <TouchableOpacity onPress={onAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} activeOpacity={0.7}>
            <Text variant="caption" color="link" weight="medium">{action}</Text>
          </TouchableOpacity>
        )}
      </View>
      {children}
    </View>
  );

  const hero = (
    <TouchableOpacity activeOpacity={0.9} onPress={() => can(STUDENT_ROUTES.timetable) && go(STUDENT_ROUTES.timetable)}
      style={[styles.hero, { backgroundColor: ACCENT }]}>
      <View style={[styles.heroGlow, { backgroundColor: marketing.onBrandFaint }]} pointerEvents="none" />
      <View style={layout.rowBetween}>
        <Text variant="micro" weight="semibold" style={{ color: marketing.onBrandSoft, letterSpacing: 0.8, textTransform: "uppercase" }}>
          {ongoing ? `In ${lessonWord} now` : nextClass ? `Next ${lessonWord}` : "Today"}
        </Text>
        {periodLine ? (
          <View style={[styles.heroChip, { borderColor: marketing.onBrandLine }]}>
            <Text variant="micro" weight="medium" style={{ color: marketing.onBrand }}>{periodLine}</Text>
          </View>
        ) : null}
      </View>
      {nextClass ? (
        <>
          <Text variant="title" color="white" numberOfLines={2} style={{ marginTop: spacing[3] }}>
            {nextClass.courses?.course_name || nextClass.courses?.course_code || terms.unit}
          </Text>
          <View style={[layout.row, { gap: spacing[4], marginTop: spacing[2], flexWrap: "wrap" }]}>
            <View style={[layout.row, { gap: spacing[1] }]}>
              <Icon name="nav-timetable" size="sm" color={marketing.onBrandSoft} />
              <Text variant="caption" style={{ color: marketing.onBrand }}>{hhmm(nextClass.start_time)} – {hhmm(nextClass.end_time)}</Text>
            </View>
            {nextClass.venue ? (
              <View style={[layout.row, { gap: spacing[1] }]}>
                <Icon name="nav-academic" size="sm" color={marketing.onBrandSoft} />
                <Text variant="caption" style={{ color: marketing.onBrand }} numberOfLines={1}>{nextClass.venue}</Text>
              </View>
            ) : null}
          </View>
          {upcoming.length > 1 && (
            <Text variant="micro" style={{ color: marketing.onBrandSoft, marginTop: spacing[3] }}>
              {upcoming.length - 1} more {lessonWord}{upcoming.length - 1 > 1 ? (k12 ? "s" : "es") : ""} after this
            </Text>
          )}
        </>
      ) : (
        <>
          <Text variant="title" color="white" style={{ marginTop: spacing[3] }}>
            {classes.length ? `No more ${lessonWord}${k12 ? "s" : "es"} today` : `No ${lessonWord}${k12 ? "s" : "es"} today`}
          </Text>
          <Text variant="caption" style={{ color: marketing.onBrandSoft, marginTop: spacing[1] }}>
            {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );

  const status = student ? <StudentStatusStrip db={db as any} studentId={student.id} /> : null;

  const snapshot = (
    <View style={styles.tiles}>
      {tiles.map((t) => (
        <TouchableOpacity key={t.key} activeOpacity={0.8} onPress={() => go(t.href)}
          style={[styles.tile, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT, flexBasis: tiles.length > 4 && !isPhone ? "18%" : "46%" }]}>
          <Text variant="micro" color="muted" numberOfLines={1}>{t.label}</Text>
          <Text variant="heading" weight="bold" style={{ color: toneColor(t.tone), marginTop: spacing[1] }} numberOfLines={1}>{t.value}</Text>
          <Text variant="micro" color="muted" numberOfLines={1} style={{ marginTop: 2 }}>{t.hint}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const quick = actions.length > 0 && (
    <Section title="Quick actions">
      <View style={styles.actions}>
        {actions.map((a) => (
          <TouchableOpacity key={a.key} onPress={() => go(a.href)} activeOpacity={0.75} style={[styles.action, { width: isPhone ? "25%" : "12.5%" }]}>
            <View style={[styles.actionIcon, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
              <Icon name={a.icon as IconName} size="md" color={ACCENT} />
            </View>
            <Text variant="micro" color="secondary" align="center" numberOfLines={2} style={{ marginTop: spacing[2] }}>{a.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </Section>
  );

  const schedule = classes.length > 0 && (
    <Section title={`Today's ${terms.unitPlural.toLowerCase()}`} action={can(STUDENT_ROUTES.timetable) ? "Timetable" : undefined} onAction={() => go(STUDENT_ROUTES.timetable)}>
      <View style={[styles.list, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
        {classes.map((c, i) => {
          const done = toMinutes(c.end_time) <= nowMin;
          const now  = !done && toMinutes(c.start_time) <= nowMin;
          return (
            <View key={c.id} style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.DEFAULT }, done && { opacity: 0.5 }]}>
              <View style={{ width: 52 }}>
                <Text variant="label" weight="semibold" color={now ? "brand" : "primary"}>{hhmm(c.start_time)}</Text>
                <Text variant="micro" color="muted">{hhmm(c.end_time)}</Text>
              </View>
              <View style={[styles.rowBar, { backgroundColor: now ? ACCENT : colors.border.DEFAULT }]} />
              <View style={{ flex: 1 }}>
                <Text variant="label" color="primary" numberOfLines={1}>{c.courses?.course_name || c.courses?.course_code}</Text>
                <Text variant="micro" color="muted" numberOfLines={1}>{[k12 ? null : c.courses?.course_code, c.venue].filter(Boolean).join(" · ") || " "}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </Section>
  );

  const reportCard = k12 && report && (
    <Section title={`Latest ${terms.result.toLowerCase()}`} action="Open" onAction={() => go(STUDENT_ROUTES.reportCards)}>
      <TouchableOpacity activeOpacity={0.85} onPress={() => go(STUDENT_ROUTES.reportCards)}
        style={[styles.list, styles.reportRow, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
        <View style={[styles.reportBadge, { backgroundColor: ACCENT_SOFT }]}>
          <Icon name="nav-results" size="md" color={ACCENT} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{report.label || terms.result}</Text>
          <Text variant="caption" color="muted">
            {[report.average != null ? `${terms.average} ${Math.round(report.average * 10) / 10}%` : null,
              report.position && report.classSize ? `Position ${report.position} of ${report.classSize}` : null].filter(Boolean).join(" · ") || "Published"}
          </Text>
        </View>
        <Icon name="ui-chevron-right" size="sm" color={colors.text.muted} />
      </TouchableOpacity>
    </Section>
  );

  const noticeList = (
    <Section title="Notices" action={notices.length ? "See all" : undefined} onAction={() => go(STUDENT_ROUTES.notifications)}>
      <View style={[styles.list, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
        {notices.length === 0 ? (
          <View style={[styles.row, { justifyContent: "center", paddingVertical: spacing[6] }]}>
            <Text variant="caption" color="muted">You're all caught up.</Text>
          </View>
        ) : notices.slice(0, 4).map((n, i) => (
          <TouchableOpacity key={n.id} activeOpacity={0.75} onPress={() => go(STUDENT_ROUTES.notifications)}
            style={[styles.row, { alignItems: "flex-start" }, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.DEFAULT }]}>
            <View style={[styles.dot, { backgroundColor: n.is_read ? "transparent" : ACCENT, marginTop: spacing[2] }]} />
            <View style={{ flex: 1 }}>
              <Text variant="label" weight={n.is_read ? "normal" : "semibold"} color="primary" numberOfLines={1}>{n.title}</Text>
              <Text variant="caption" color="muted" numberOfLines={2}>{n.message}</Text>
            </View>
            <Text variant="micro" color="muted">{timeAgo(n.created_at)}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </Section>
  );

  // ── Screen ──────────────────────────────────────────────
  return (
    <AppShell
      role="student"
      user={{ name: fullName, role: "student" as const, sub: identifier ?? undefined, avatarUrl: student?.profile_photo ?? null }}
      schoolName={tenant?.name || ""}
      schoolLogoUrl={tenant?.logo_url}
      onLogout={signOutToLogin}
    >
      {/* Top bar: avatar · greeting · bell */}
      <View style={[styles.topBar, { backgroundColor: colors.bg.primary, paddingTop: insets.top + spacing[3], paddingHorizontal: pagePadding }]}>
        <TouchableOpacity onPress={() => go(STUDENT_ROUTES.profile)} activeOpacity={0.8} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          {student?.profile_photo ? (
            <Image source={{ uri: student.profile_photo }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, layout.centred, { backgroundColor: ACCENT_SOFT }]}>
              <Text variant="label" weight="bold" color="brand">{firstName.charAt(0)}{lastName.charAt(0)}</Text>
            </View>
          )}
        </TouchableOpacity>
        <View style={{ flex: 1, paddingHorizontal: spacing[3] }}>
          <Text variant="subtitle" color="primary" numberOfLines={1}>{greeting()}, {firstName}</Text>
          {subLine ? <Text variant="caption" color="muted" numberOfLines={1}>{subLine}</Text> : null}
        </View>
        <TouchableOpacity onPress={() => go(STUDENT_ROUTES.notifications)} activeOpacity={0.7}
          accessibilityLabel={unread ? `${unread} unread notices` : "Notices"}
          style={[styles.iconBtn, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
          <Icon name="ui-bell" size="md" color={colors.text.secondary} />
          {unread > 0 && <View style={[styles.bellDot, { backgroundColor: colors.status.error, borderColor: colors.bg.card }]} />}
        </TouchableOpacity>
      </View>

      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={{ padding: pagePadding, paddingTop: spacing[2], paddingBottom: spacing[12] }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} tintColor={ACCENT} />}
      >
        {twoCol ? (
          <View style={[layout.row, { alignItems: "flex-start", gap: spacing[6] }]}>
            <View style={{ flex: 3, gap: spacing[6] }}>{hero}{status}{snapshot}{quick}{schedule}</View>
            <View style={{ flex: 2, gap: spacing[6] }}>{reportCard}{noticeList}</View>
          </View>
        ) : (
          <View style={{ gap: spacing[6] }}>{hero}{status}{snapshot}{quick}{reportCard}{schedule}{noticeList}</View>
        )}
      </ScrollView>
    </AppShell>
  );
}

const styles = StyleSheet.create({
  topBar:     { flexDirection: "row", alignItems: "center", paddingBottom: spacing[2] },
  avatar:     { width: 44, height: 44, borderRadius: radius.full },
  iconBtn:    { width: 42, height: 42, borderRadius: radius.full, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  bellDot:    { position: "absolute", top: 9, right: 10, width: 9, height: 9, borderRadius: radius.full, borderWidth: 2 },

  hero:       { borderRadius: radius["2xl"], padding: spacing[5], overflow: "hidden", minHeight: 150 },
  heroGlow:   { position: "absolute", width: 220, height: 220, borderRadius: radius.full, top: -90, right: -60 },
  heroChip:   { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing[2] + 2, paddingVertical: 3 },

  tiles:      { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] },
  tile:       { flexGrow: 1, borderWidth: 1, borderRadius: radius.xl, padding: spacing[4], minWidth: 0 },

  actions:    { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[4], marginHorizontal: -spacing[1] },
  action:     { alignItems: "center", paddingHorizontal: spacing[1] },
  actionIcon: { width: 52, height: 52, borderRadius: radius.lg, borderWidth: 1, alignItems: "center", justifyContent: "center" },

  list:       { borderWidth: 1, borderRadius: radius.xl, overflow: "hidden" },
  row:        { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  rowBar:     { width: 3, alignSelf: "stretch", borderRadius: radius.full },
  dot:        { width: 8, height: 8, borderRadius: radius.full },
  reportRow:  { flexDirection: "row", alignItems: "center", gap: spacing[3], padding: spacing[4] },
  reportBadge:{ width: 44, height: 44, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },

  statusIcon: { width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  ghostBtn:   { paddingHorizontal: spacing[6], paddingVertical: spacing[3], borderRadius: radius.full, borderWidth: 1 },
});
