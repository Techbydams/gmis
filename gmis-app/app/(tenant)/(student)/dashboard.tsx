// ============================================================
// GMIS — Learner Home
//
// Premium light dashboard (Dec 2026 reference). One screen for every kind of
// institution; what it shows comes from:
//  · institution type (lib/studentExperience + useTerminology)
//    university → semester, GPA/CGPA, course registration, next class;
//    school     → term, report-card average, subjects, next lesson;
//  · feature entitlements (lib/features);
//  · what the school's database has (report cards, fee ledger are optional).
// Attendance: university = QR/lecture records; schools = daily register and
// biometric bridge (view only). Both land in attendance_records.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useMemo, type ReactNode } from "react";
import { View, ScrollView, TouchableOpacity, StyleSheet, RefreshControl, Image } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { formatGPA, getHonourClass, timeAgo, greeting } from "@/lib/helpers";
import { Text } from "@/components/ui";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { Icon } from "@/components/ui/Icon";
import { AppShell } from "@/components/layout";
import { StudentStatusStrip } from "@/components/dashboard/StudentStatusStrip";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { STUDENT_ROUTES, cohortLabel, periodLabel } from "@/lib/studentExperience";
import { calcGPA } from "@/lib/grading";
import { getStudentStanding } from "@/lib/grading/api";
import {
  ACCENT, ACCENT_SOFT, Reveal, GradientHero, Chip, SectionHead, ActionTiles, ListCard, ListItem,
  StatRow, Glass, PremiumSkeleton, EmptyNote, type Action,
} from "@/components/premium/Kit";
import { marketing, spacing, radius } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface Student {
  id: string; first_name: string; last_name: string;
  matric_number: string | null; admission_number?: string | null;
  level: string | null; status: string;
  gpa: number | null; cgpa: number | null;
  profile_photo: string | null; department_id: string | null;
  class_section_id?: string | null;
}
interface ClassSlot { id: string; start_time: string; end_time: string; venue: string | null; courses: { course_code: string; course_name: string } | null }
interface Notice { id: string; title: string; message: string; is_read: boolean; created_at: string; attachment_url?: string | null; attachment_type?: string | null }
interface LatestReport { label: string; average: number | null; position: number | null; classSize: number | null }

const hhmm = (t?: string | null) => (t || "").slice(0, 5);
const toMinutes = (t?: string | null) => { const [h, m] = (t || "00:00").split(":").map(Number); return h * 60 + (m || 0); };
const HERO_PHOTO = { tertiary: "/media/solutions/universities-640.webp", school: "/media/solutions/secondary-schools-640.webp" };

export default function StudentDashboard() {
  const router            = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, slug }  = useTenant();
  const { colors }        = useTheme();
  const { pagePadding, isMobile } = useResponsive();
  const { terms, k12 }    = useTerminology();
  const insets            = useSafeAreaInsets();

  const [student,    setStudent]    = useState<Student | null>(null);
  const [deptName,   setDeptName]   = useState("");
  const [className,  setClassName]  = useState("");
  const [period,     setPeriod]     = useState<{ session: string | null; term: string | null }>({ session: null, term: null });
  const [classes,    setClasses]    = useState<ClassSlot[]>([]);
  const [notices,    setNotices]    = useState<Notice[]>([]);
  const [stats,      setStats]      = useState({ units: 0, attendance: -1 });
  const [report,     setReport]     = useState<LatestReport | null>(null);
  const [cgpaLive,   setCgpaLive]   = useState(0);
  const [loading,    setLoading]    = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error,      setError]      = useState<string | null>(null);

  const db = useMemo(() => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null, [tenant, slug]);
  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);
  const go  = (href: string) => router.push(href as any);

  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !!student });

  // ── Data ────────────────────────────────────────────────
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
        !k12 && !me.cgpa ? loadCgpa(me.id) : Promise.resolve(),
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
  const loadClass = async (id: string) => {
    const { data } = await db!.from("class_sections").select("name").eq("id", id).maybeSingle();
    if (data) setClassName((data as any).name || "");
  };
  const loadToday = async (sid: string) => {
    const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const { data: regs } = await db!.from("semester_registrations").select("course_id").eq("student_id", sid).eq("status", "registered");
    if (!regs?.length) return;
    const { data } = await db!.from("timetable")
      .select("id, start_time, end_time, venue, courses(course_code, course_name)")
      .in("course_id", regs.map((r: any) => r.course_id))
      .eq("day_of_week", days[new Date().getDay()])
      .order("start_time");
    if (data) setClasses(data as unknown as ClassSlot[]);
  };
  // Campus updates: notifications, with an image when the school attached one.
  const loadNotices = async (sid: string) => {
    const q = (cols: string) => db!.from("notifications").select(cols).or(`user_id.eq.${sid},user_id.is.null`).order("created_at", { ascending: false }).limit(4);
    let { data, error: e } = await q("id, title, message, is_read, created_at, attachment_url, attachment_type");
    if (e) ({ data } = await q("id, title, message, is_read, created_at"));
    if (data) setNotices(data as unknown as Notice[]);
  };
  const loadStats = async (sid: string) => {
    const [regs, att] = await Promise.allSettled([
      db!.from("semester_registrations").select("*", { count: "exact", head: true }).eq("student_id", sid).eq("status", "registered"),
      db!.from("attendance_records").select("status").eq("student_id", sid),
    ]);
    let attendance = -1;
    if (att.status === "fulfilled" && att.value.data?.length) {
      const rows = att.value.data as any[];
      // Daily register / biometric "late" still counts as attended.
      attendance = Math.round((rows.filter((r) => ["present", "late"].includes((r.status || "").toLowerCase())).length / rows.length) * 100);
    }
    setStats({ units: regs.status === "fulfilled" ? (regs.value.count ?? 0) : 0, attendance });
  };
  // University CGPA when the stored column is empty: the grading engine's
  // standing (0007+), else the published results — same rule as Results.
  const loadCgpa = async (sid: string) => {
    const st = await getStudentStanding(db!, sid).catch(() => null);
    if (st?.cgpa) { setCgpaLive(st.cgpa); return; }
    const { data } = await db!.from("results").select("grade, courses(credit_units)").eq("student_id", sid).eq("published", true);
    if (data?.length) setCgpaLive(calcGPA((data as any[]).map((r) => ({ grade: r.grade, credit_units: r.courses?.credit_units ?? 0 }))));
  };

  // Report cards exist only on schools with the grading engine (migration 0008).
  const loadLatestReport = async (sid: string) => {
    const { data, error: e } = await db!.from("report_cards")
      .select("average, position, class_size, published_at, semesters(name, academic_sessions(name))")
      .eq("student_id", sid).eq("status", "published")
      .order("published_at", { ascending: false }).limit(1).maybeSingle();
    if (e || !data) return;
    const r = data as any;
    setReport({ label: [r.semesters?.name, r.semesters?.academic_sessions?.name].filter(Boolean).join(" · "), average: r.average, position: r.position, classSize: r.class_size });
  };

  const signOutToLogin = async () => { await signOut(); router.replace("/(tenant)/login"); };

  // ── Status screens ──────────────────────────────────────
  if (!loading && (student?.status === "pending" || student?.status === "suspended")) {
    const pending = student.status === "pending";
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary, padding: spacing[6] }]}>
        <EmptyNote icon={pending ? "status-pending" : "status-locked"} title={pending ? "Awaiting approval" : "Account suspended"}
          body={pending ? `Hi ${student.first_name}, your registration at ${tenant?.name ?? "your school"} is waiting for approval.` : `Please contact the ${tenant?.name ?? "school"} office for help.`} />
        <TouchableOpacity onPress={signOutToLogin} style={[styles.ghostBtn, { borderColor: colors.border.DEFAULT }]} activeOpacity={0.7}>
          <Text variant="label" color="secondary">Sign out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const firstName  = student?.first_name || user?.email?.split("@")[0] || terms.learner;
  const lastName   = student?.last_name || "";
  const fullName   = `${firstName} ${lastName}`.trim();
  const identifier = (k12 ? student?.admission_number : null) || student?.matric_number || student?.admission_number || null;
  const cohort     = cohortLabel(student?.level, terms, k12);
  const subLine    = (k12 ? [className || cohort] : [deptName, cohort]).filter(Boolean).join(" · ") || identifier || "";
  const periodLine = [periodLabel(period.term, terms), period.session && `(${period.session})`].filter(Boolean).join(" ");
  const unread     = notices.filter((n) => !n.is_read).length;
  const lessonWord = k12 ? "lesson" : "class";

  const shell = (children: ReactNode) => (
    <AppShell role="student" user={{ name: fullName, role: "student" as const, sub: identifier ?? undefined, avatarUrl: student?.profile_photo ?? null }}
      schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} onLogout={signOutToLogin}>
      {children}
    </AppShell>
  );

  if (loading) return shell(<ScrollView style={{ backgroundColor: colors.bg.primary }}><PremiumSkeleton /></ScrollView>);
  if (error) return shell(
    <View style={[layout.fill, layout.centred, { padding: spacing[6], backgroundColor: colors.bg.primary }]}>
      <EmptyNote icon="status-error" title="Couldn't load your dashboard" body={error} />
      <TouchableOpacity onPress={() => load()} style={[styles.ghostBtn, { borderColor: colors.border.DEFAULT }]} activeOpacity={0.7}>
        <Text variant="label" color="secondary">Try again</Text>
      </TouchableOpacity>
    </View>,
  );

  // ── Derived ─────────────────────────────────────────────
  const nowMin    = new Date().getHours() * 60 + new Date().getMinutes();
  const nextClass = classes.find((c) => toMinutes(c.end_time) > nowMin) ?? null;
  const ongoing   = nextClass ? toMinutes(nextClass.start_time) <= nowMin : false;
  const gpa       = student?.cgpa || cgpaLive || student?.gpa || 0;

  const actions: Action[] = (k12
    ? [
        { key: "rep", label: terms.resultPlural, icon: "nav-results",   href: STUDENT_ROUTES.reportCards },
        { key: "pay", label: "Pay fees",         icon: "nav-payments",  href: STUDENT_ROUTES.payments },
        { key: "tt",  label: "Timetable",        icon: "nav-timetable", href: STUDENT_ROUTES.timetable },
      ]
    : [
        { key: "reg", label: `Register ${terms.unitPlural.toLowerCase()}`, icon: "nav-courses", href: STUDENT_ROUTES.courses },
        { key: "pay", label: "Make payment",     icon: "nav-payments",  href: STUDENT_ROUTES.payments },
        { key: "res", label: `View ${terms.resultPlural.toLowerCase()}`, icon: "nav-results", href: STUDENT_ROUTES.results },
      ])
    .filter((a) => can(a.href))
    .map((a) => ({ key: a.key, label: a.label, icon: a.icon as any, onPress: () => go(a.href) }))
    .concat([{ key: "more", label: "More", icon: "nav-dashboard" as any, onPress: () => go(STUDENT_ROUTES.more) }]);

  // ── Pieces ──────────────────────────────────────────────
  const topBar = (
    <View style={[layout.row, { paddingTop: insets.top + spacing[3], paddingHorizontal: pagePadding, paddingBottom: spacing[3], backgroundColor: colors.bg.primary }]}>
      <TouchableOpacity onPress={() => go(STUDENT_ROUTES.profile)} activeOpacity={0.8} accessibilityLabel="Profile">
        {student?.profile_photo
          ? <Image source={{ uri: student.profile_photo }} style={styles.avatar} />
          : <View style={[styles.avatar, layout.centred, { backgroundColor: ACCENT_SOFT }]}><Text variant="label" weight="bold" color="brand">{firstName.charAt(0)}{lastName.charAt(0)}</Text></View>}
      </TouchableOpacity>
      <View style={{ flex: 1, paddingHorizontal: spacing[3], minWidth: 0 }}>
        <Text variant="caption" color="muted">{greeting()},</Text>
        <Text variant="title" color="primary" numberOfLines={1}>{firstName}</Text>
        {subLine ? <Text variant="micro" color="muted" numberOfLines={1}>{subLine}</Text> : null}
      </View>
      <TouchableOpacity onPress={() => go(STUDENT_ROUTES.notifications)} activeOpacity={0.7} style={[styles.bell, { backgroundColor: colors.bg.card }]}
        accessibilityLabel={unread ? `${unread} unread notices` : "Notices"}>
        <Icon name="ui-bell" size="md" color={colors.text.secondary} />
        {unread > 0 && <View style={[styles.badge, { backgroundColor: colors.status.error }]}><Text variant="micro" weight="bold" color="white">{unread > 9 ? "9+" : unread}</Text></View>}
      </TouchableOpacity>
    </View>
  );

  // University: GPA hero. School: report-card average hero, or the day's lessons when none is published yet.
  const heroValue = k12 ? (report?.average != null ? `${Math.round(report.average * 10) / 10}%` : null) : gpa > 0 ? formatGPA(gpa) : null;
  const hero = (
    <GradientHero photo={HERO_PHOTO[k12 ? "school" : "tertiary"]} onPress={() => go(k12 ? STUDENT_ROUTES.reportCards : STUDENT_ROUTES.results)}>
      <Text variant="caption" weight="semibold" style={{ color: marketing.onBrand }}>Current {terms.period.toLowerCase()}</Text>
      {periodLine ? <Text variant="caption" style={{ color: marketing.onBrandSoft, marginTop: 2 }}>{periodLine}</Text> : null}
      {heroValue ? (
        <>
          <View style={[layout.row, { alignItems: "flex-end", gap: spacing[2], marginTop: spacing[4] }]}>
            <Text style={styles.heroNum}>{heroValue}</Text>
            <Text variant="caption" weight="semibold" style={{ color: marketing.onBrandSoft, marginBottom: spacing[2] }}>
              {k12 ? terms.average : `C${terms.average}`}
            </Text>
          </View>
          <View style={[layout.row, { gap: spacing[2], marginTop: spacing[3], flexWrap: "wrap" }]}>
            {k12
              ? report?.position && report.classSize ? <Chip onBrand icon="status-success" label={`Position ${report.position} of ${report.classSize}`} /> : <Chip onBrand label={report?.label || "Latest report card"} />
              : <Chip onBrand icon="status-success" label={getHonourClass(gpa)} />}
          </View>
        </>
      ) : (
        <>
          <Text style={[styles.heroNum, { fontSize: 26, lineHeight: 32, marginTop: spacing[4] }]} numberOfLines={2}>
            {nextClass ? (nextClass.courses?.course_name || terms.unit) : `No ${lessonWord}${k12 ? "s" : "es"} today`}
          </Text>
          <View style={[layout.row, { gap: spacing[2], marginTop: spacing[3] }]}>
            <Chip onBrand icon="nav-timetable" label={nextClass ? `${hhmm(nextClass.start_time)} – ${hhmm(nextClass.end_time)}` : new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} />
          </View>
        </>
      )}
    </GradientHero>
  );

  const next = nextClass && (heroValue || classes.length > 1) ? (
    <View>
      <SectionHead title={ongoing ? `In ${lessonWord} now` : `Next ${lessonWord}`} onAction={can(STUDENT_ROUTES.timetable) ? () => go(STUDENT_ROUTES.timetable) : undefined} />
      <Glass onPress={() => go(STUDENT_ROUTES.timetable)} label={`Next ${lessonWord}`}>
        <View style={[layout.row, { gap: spacing[3] }]}>
          <View style={[styles.nextThumb, { backgroundColor: ACCENT_SOFT }]}><Icon name="nav-courses" size="xl" color={ACCENT} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="label" weight="bold" color="primary" numberOfLines={1}>{nextClass.courses?.course_name}</Text>
            <Text variant="caption" color="muted" numberOfLines={1}>{[k12 ? null : nextClass.courses?.course_code, k12 ? terms.unit : "Lecture"].filter(Boolean).join(" · ")}</Text>
            <View style={[layout.row, { gap: spacing[2], marginTop: spacing[2], flexWrap: "wrap" }]}>
              <Chip tone="muted" icon="nav-timetable" label={`${hhmm(nextClass.start_time)} – ${hhmm(nextClass.end_time)}`} />
              {nextClass.venue ? <Chip label={nextClass.venue} /> : null}
            </View>
          </View>
          <Icon name="ui-chevron-right" size="sm" color={colors.text.muted} />
        </View>
      </Glass>
    </View>
  ) : null;

  const snapshot = (
    <StatRow stats={[
      { label: terms.unitPlural, value: String(stats.units), onPress: () => go(k12 ? STUDENT_ROUTES.timetable : STUDENT_ROUTES.courses) },
      { label: "Attendance", value: stats.attendance >= 0 ? `${stats.attendance}%` : "—", tone: stats.attendance < 0 ? "muted" : stats.attendance >= 75 ? "good" : "warn", onPress: can(STUDENT_ROUTES.attendance) ? () => go(STUDENT_ROUTES.attendance) : undefined },
      k12
        ? { label: terms.average, value: report?.average != null ? `${Math.round(report.average)}%` : "—", onPress: () => go(STUDENT_ROUTES.reportCards) }
        : { label: `C${terms.average}`, value: gpa > 0 ? formatGPA(gpa) : "—", onPress: () => go(STUDENT_ROUTES.results) },
    ]} />
  );

  const updates = (
    <View>
      <SectionHead title={k12 ? "School updates" : "Campus updates"} onAction={notices.length ? () => go(STUDENT_ROUTES.notifications) : undefined} />
      <ListCard empty="You're all caught up.">
        {notices.map((n) => (
          <ListItem key={n.id} title={n.title} subtitle={`${n.message} · ${timeAgo(n.created_at)}`}
            thumb={n.attachment_type?.startsWith("image") ? n.attachment_url : null}
            icon="ui-bell" iconTone={n.is_read ? "muted" : "accent"}
            right={!n.is_read ? <Chip label="New" /> : undefined}
            onPress={() => go(STUDENT_ROUTES.notifications)} />
        ))}
      </ListCard>
    </View>
  );

  const left  = [hero, student ? <StudentStatusStrip key="strip" db={db as any} studentId={student.id} /> : null, <ActionTiles key="act" actions={actions} />, next];
  const right = [snapshot, updates];

  return shell(
    <>
      {topBar}
      <ScrollView style={{ backgroundColor: colors.bg.primary }}
        contentContainerStyle={{ paddingHorizontal: pagePadding, paddingTop: spacing[1], paddingBottom: spacing[12] }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} tintColor={ACCENT} />}>
        {isMobile ? (
          <View style={{ gap: spacing[6] }}>{[...left, ...right].filter(Boolean).map((el, i) => <Reveal key={i} index={i}>{el}</Reveal>)}</View>
        ) : (
          <View style={[layout.row, { alignItems: "flex-start", gap: spacing[6] }]}>
            <View style={{ flex: 3, gap: spacing[6] }}>{left.filter(Boolean).map((el, i) => <Reveal key={i} index={i}>{el}</Reveal>)}</View>
            <View style={{ flex: 2, gap: spacing[6] }}>{right.map((el, i) => <Reveal key={i} index={i + 2}>{el}</Reveal>)}</View>
          </View>
        )}
      </ScrollView>
    </>,
  );
}

const styles = StyleSheet.create({
  avatar:    { width: 52, height: 52, borderRadius: radius.full },
  bell:      { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  badge:     { position: "absolute", top: 4, right: 4, minWidth: 18, height: 18, borderRadius: radius.full, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  heroNum:   { fontSize: 48, lineHeight: 54, fontWeight: "800", color: marketing.onBrand, letterSpacing: -1 },
  nextThumb: { width: 64, height: 64, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  ghostBtn:  { marginTop: spacing[4], paddingHorizontal: spacing[6], paddingVertical: spacing[3], borderRadius: radius.full, borderWidth: 1 },
});
