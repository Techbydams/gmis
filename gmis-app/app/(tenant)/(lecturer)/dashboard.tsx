/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(lecturer)/dashboard — teacher/lecturer home.
// Leads with what needs doing (results, advisees, marking, today's register),
// then today's classes. Every query tolerates older schemas (missing tables → hidden).

import { useMemo, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { useTerminology } from "@/hooks/useTerminology";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { AppShell } from "@/components/layout";
import { Text } from "@/components/ui";
import { ActionGrid, DashHero, DashList, DashRow, DashSection, DashTopBar, Reveal, StatTiles, TaskRow, type QuickAction, type Tile } from "@/components/dashboard/Kit";
import { PremiumSkeleton } from "@/components/premium/Kit";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

const L = "/(tenant)/(lecturer)";
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const hhmm = (t?: string | null) => (t || "").slice(0, 5);
const mins = (t?: string | null) => { const [h, m] = (t || "00:00").split(":").map(Number); return h * 60 + (m || 0); };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

interface Slot { id: string; start_time: string; end_time: string; venue: string | null; courses: { course_code: string; course_name: string } | null }

export default function LecturerDashboard() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding, isMobile } = useResponsive();
  const { terms, k12 } = useTerminology();

  const [me, setMe] = useState<{ id: string; full_name: string; staff_id: string | null; profile_picture_url: string | null } | null>(null);
  const [courses, setCourses] = useState<{ id: string; course_code: string; course_name: string }[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [period, setPeriod] = useState("");
  const [n, setN] = useState({ students: 0, resultsDue: 0, regs: 0, requests: 0, ungraded: 0, register: -1, unread: 0 });
  const [isAdviser, setIsAdviser] = useState(false);
  const [homeroom, setHomeroom] = useState<{ id: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);
  const go = (href: string) => router.push(href as any);
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !!me });

  const load = async (refresh = false) => {
    if (!db || !user) return;
    if (!refresh) setLoading(true);
    try {
      const { data: lec } = await db.from("lecturers").select("id, full_name, staff_id, profile_picture_url").eq("supabase_uid", user.id).maybeSingle();
      if (!lec) return;
      setMe(lec as any);
      const lid = (lec as any).id as string;
      const [cRes, pRes] = await Promise.all([
        db.from("courses").select("id, course_code, course_name").eq("lecturer_id", lid).eq("is_active", true).order("course_code"),
        db.from("org_settings_public").select("current_session, current_semester").limit(1).maybeSingle(),
      ]);
      const list = (cRes.data ?? []) as any[];
      const ids = list.map((c) => c.id);
      const session = (pRes.data as any)?.current_session ?? null;
      setCourses(list);
      setPeriod([(pRes.data as any)?.current_semester, session].filter(Boolean).join(" · "));

      const none = Promise.resolve({ data: null, count: 0, error: null } as any);
      const [slotRes, stuRes, resRes, advRes, regRes, reqRes, subRes, homeRes, unreadRes] = await Promise.allSettled([
        db.from("timetable").select("id, start_time, end_time, venue, courses(course_code, course_name)")
          .or(ids.length ? `lecturer_id.eq.${lid},course_id.in.(${ids.join(",")})` : `lecturer_id.eq.${lid}`)
          .eq("day_of_week", DAYS[new Date().getDay()]).order("start_time"),
        ids.length ? db.from("semester_registrations").select("student_id", { count: "exact", head: true }).in("course_id", ids).eq("status", "registered") : none,
        ids.length && session ? db.from("results").select("course_id, is_submitted").in("course_id", ids).eq("session", session) : none,
        db.from("academic_advisers").select("id", { count: "exact", head: true }).eq("lecturer_id", lid),
        db.from("student_term_registrations").select("id", { count: "exact", head: true }).eq("status", "submitted"),
        db.from("approval_requests").select("id, current_step, approval_steps(step_no, approver)").eq("status", "pending").limit(200),
        db.from("assignment_submissions").select("id", { count: "exact", head: true }).is("score", null),
        db.from("class_sections").select("id, name").eq("homeroom_teacher_id", lid).limit(1).maybeSingle(),
        db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("is_read", false),
      ]);
      const ok = (r: PromiseSettledResult<any>) => r.status === "fulfilled" && !r.value.error ? r.value : null;

      setSlots(((ok(slotRes)?.data ?? []) as Slot[]));
      const results = (ok(resRes)?.data ?? []) as { course_id: string; is_submitted: boolean }[];
      const submitted = new Set(results.filter((r) => r.is_submitted).map((r) => r.course_id));
      const adviser = (ok(advRes)?.count ?? 0) > 0;
      setIsAdviser(adviser);
      const reqs = ((ok(reqRes)?.data ?? []) as any[]).filter((r) => (r.approval_steps ?? []).find((s: any) => s.step_no === r.current_step)?.approver === "adviser");
      const home = ok(homeRes)?.data as { id: string; name: string } | null;
      setHomeroom(home);
      let register = -1;
      if (home) {
        const { count, error } = await db.from("attendance_records").select("id", { count: "exact", head: true })
          .eq("class_section_id", home.id).eq("class_date", today()).eq("attendance_scope", "daily");
        register = error ? -1 : (count ?? 0);
      }
      setN({
        students: ok(stuRes)?.count ?? 0,
        resultsDue: session ? ids.filter((id) => !submitted.has(id)).length : 0,
        regs: adviser ? ok(regRes)?.count ?? 0 : 0,
        requests: adviser ? reqs.length : 0,
        ungraded: ok(subRes)?.count ?? 0,
        register,
        unread: ok(unreadRes)?.count ?? 0,
      });
    } finally { setLoading(false); setRefreshing(false); }
  };

  const name = me?.full_name || user?.email?.split("@")[0] || terms.educator;
  const shell = (body: React.ReactNode) => (
    <AppShell role="lecturer" user={{ name, role: "lecturer", sub: me?.staff_id ?? undefined, avatarUrl: me?.profile_picture_url ?? null }}
      schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      {body}
    </AppShell>
  );
  if (loading) return shell(<ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]}><PremiumSkeleton /></ScrollView>);

  const now = new Date().getHours() * 60 + new Date().getMinutes();
  const upcoming = slots.filter((s) => mins(s.end_time) > now);
  const next = upcoming[0] ?? null;
  const inClass = next ? mins(next.start_time) <= now : false;

  const tiles: Tile[] = [
    { key: "units", label: `My ${terms.unitPlural.toLowerCase()}`, value: String(courses.length), hint: period || undefined, onPress: can(`${L}/courses`) ? () => go(`${L}/courses`) : undefined },
    { key: "learners", label: terms.learnerPlural, value: String(n.students), hint: "Registered", onPress: can(`${L}/students`) ? () => go(`${L}/students`) : undefined },
    { key: "results", label: `${terms.resultPlural} to submit`, value: String(n.resultsDue), tone: n.resultsDue > 0 ? "warn" : "good",
      hint: n.resultsDue > 0 ? `This ${terms.period.toLowerCase()}` : "All submitted", onPress: can(`${L}/results`) ? () => go(`${L}/results`) : undefined },
  ];
  if (isAdviser) tiles.push({ key: "advising", label: "Advisees waiting", value: String(n.regs + n.requests), tone: n.regs + n.requests > 0 ? "warn" : "good", onPress: () => go(`${L}/advising`) });
  else tiles.push({ key: "marking", label: "To mark", value: String(n.ungraded), tone: n.ungraded > 0 ? "warn" : undefined, hint: "Submissions", onPress: can(`${L}/assignments`) ? () => go(`${L}/assignments`) : undefined });

  const tasks: { key: string; count: number; label: string; hint?: string; href: string }[] = [];
  if (homeroom && n.register >= 0) tasks.push({ key: "reg", count: n.register === 0 ? 1 : 0, label: n.register === 0 ? `Mark today's register · ${homeroom.name}` : `Register marked · ${homeroom.name}`, href: `${L}/my-class` });
  if (n.resultsDue > 0 && can(`${L}/results`)) tasks.push({ key: "res", count: n.resultsDue, label: `${terms.unitPlural} with ${terms.resultPlural.toLowerCase()} not submitted`, href: `${L}/results` });
  if (isAdviser) {
    tasks.push({ key: "regs", count: n.regs, label: "Course registrations to approve", href: `${L}/advising` });
    tasks.push({ key: "reqs", count: n.requests, label: "Requests waiting at your step", hint: "Add/drop, extra credit, suspension…", href: `${L}/advising` });
  }
  if (n.ungraded > 0 && can(`${L}/assignments`)) tasks.push({ key: "mark", count: n.ungraded, label: "Assignment submissions to mark", href: `${L}/assignments` });

  const actions: QuickAction[] = ([
    { key: "results", label: `Enter ${terms.resultPlural.toLowerCase()}`, icon: "action-upload", href: `${L}/results` },
    { key: "attendance", label: "Attendance", icon: "nav-attendance", href: `${L}/attendance` },
    k12 && homeroom ? { key: "class", label: "My class", icon: "nav-students", href: `${L}/my-class` } : null,
    { key: "assignments", label: "Assignments", icon: "content-file", href: `${L}/assignments` },
    { key: "timetable", label: "Timetable", icon: "nav-timetable", href: `${L}/timetable` },
    { key: "handouts", label: "Handouts", icon: "nav-handouts", href: `${L}/handouts` },
    { key: "messages", label: "Messages", icon: "nav-chat", href: `${L}/messages` },
    isAdviser ? { key: "advising", label: "Advising", icon: "nav-approvals", href: `${L}/advising` } : null,
  ].filter(Boolean) as any[]).filter((a) => can(a.href)).slice(0, 8).map((a) => ({ key: a.key, label: a.label, icon: a.icon, onPress: () => go(a.href) }));

  return shell(
    <>
      <DashTopBar name={name} subLine={[me?.staff_id, period].filter(Boolean).join(" · ")} photoUrl={me?.profile_picture_url}
        onAction={() => go(`${L}/more`)} actionIcon="ui-menu" actionLabel="More" dot={n.unread > 0} />
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: pagePadding, paddingTop: spacing[2], gap: spacing[5], paddingBottom: spacing[12] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} />}>
        <Reveal index={0}>
          <DashHero eyebrow={inClass ? "Teaching now" : next ? "Next class" : "Today"} chip={period || null}
            title={next ? (next.courses?.course_name || next.courses?.course_code || terms.unit) : upcoming.length === 0 && slots.length ? "Done for today" : "No classes today"}
            lines={next ? [`${hhmm(next.start_time)}–${hhmm(next.end_time)}${next.venue ? ` · ${next.venue}` : ""}`, upcoming.length > 1 ? `${upcoming.length - 1} more after this` : null] : [courses.length ? `${courses.length} ${terms.unitPlural.toLowerCase()} this ${terms.period.toLowerCase()}` : null]}
            onPress={can(`${L}/timetable`) ? () => go(`${L}/timetable`) : undefined} />
        </Reveal>
        <Reveal index={1}><StatTiles tiles={tiles} columns={isMobile ? 2 : 4} /></Reveal>
        {tasks.length ? (
          <Reveal index={2}>
            <DashSection title="Needs you">
              <DashList>{tasks.map((t) => <TaskRow key={t.key} count={t.count} label={t.label} hint={t.hint} onPress={() => go(t.href)} />)}</DashList>
            </DashSection>
          </Reveal>
        ) : null}
        <Reveal index={3}>
          <DashSection title="Today" action={can(`${L}/timetable`) ? "Full timetable" : undefined} onAction={() => go(`${L}/timetable`)}>
            <DashList empty="Nothing on your timetable today">
              {slots.map((s) => {
                const done = mins(s.end_time) <= now;
                return <DashRow key={s.id} title={s.courses?.course_name || s.courses?.course_code || terms.unit}
                  subtitle={`${hhmm(s.start_time)}–${hhmm(s.end_time)}${s.venue ? ` · ${s.venue}` : ""}`} accent={s.id === next?.id} muted={done} />;
              })}
            </DashList>
          </DashSection>
        </Reveal>
        {actions.length ? <Reveal index={4}><DashSection title="Quick actions"><ActionGrid actions={actions} perRow={isMobile ? 4 : 8} /></DashSection></Reveal> : null}
        {courses.length ? (
          <Reveal index={5}>
            <DashSection title={`My ${terms.unitPlural.toLowerCase()}`} action={can(`${L}/courses`) ? "All" : undefined} onAction={() => go(`${L}/courses`)}>
              <DashList>{courses.slice(0, 6).map((c) => <DashRow key={c.id} title={c.course_code} subtitle={c.course_name} onPress={() => go(`${L}/course-detail?id=${c.id}`)} />)}</DashList>
            </DashSection>
          </Reveal>
        ) : (
          <Text variant="caption" color="muted" align="center">No {terms.unitPlural.toLowerCase()} are assigned to you yet. Your school admin assigns them.</Text>
        )}
      </ScrollView>
    </>,
  );
}
