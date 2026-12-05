// ============================================================
// GMIS — Academics hub (bottom-bar tab)
// Three tabs in one place:
//   university: Courses · Timetable · Results  (→ full transcript)
//   school:     Subjects · Timetable · Report cards
// Detail screens (registration, full timetable, transcript, report cards)
// stay where they are; this hub is the quick, premium overview.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useMemo, useState } from "react";
import { View, ScrollView, RefreshControl } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { getTenantClient } from "@/lib/supabase";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { useTerminology } from "@/hooks/useTerminology";
import { useStudentShellUser } from "@/hooks/useStudentShellUser";
import { useResponsive } from "@/lib/responsive";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { STUDENT_ROUTES, periodLabel } from "@/lib/studentExperience";
import { AppShell } from "@/components/layout";
import { Text, Button } from "@/components/ui";
import {
  ACCENT, Reveal, Segmented, SectionHead, ListCard, ListItem, StatRow, Glass, Chip, PremiumSkeleton,
} from "@/components/premium/Kit";
import { Icon } from "@/components/ui/Icon";
import { light, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

type Tab = "units" | "timetable" | "results";
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const hhmm = (t?: string | null) => (t || "").slice(0, 5);

interface Reg   { id: string; courses: { id?: string; course_code: string; course_name: string; credit_units: number | null } | null }
interface Slot  { id: string; day_of_week: string; start_time: string; end_time: string; venue: string | null; courses: { course_code: string; course_name: string } | null }
interface Res   { id: string; grade: string | null; session: string | null; semester: string | null; courses: { course_code: string; course_name: string; credit_units: number | null } | null }
interface Card_ { id: string; average: number | null; position: number | null; class_size: number | null; label: string }

export default function Academics() {
  const router = useRouter();
  const { user } = useAuth();
  const { tenant, slug } = useTenant();
  const { terms, k12 } = useTerminology();
  const { pagePadding } = useResponsive();
  const shellUser = useStudentShellUser();
  const db = useMemo(() => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null, [tenant, slug]);
  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);
  const go = (href: string) => router.push(href as any);

  const [tab, setTab] = useState<Tab>("units");
  const [regs, setRegs] = useState<Reg[]>([]);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [results, setResults] = useState<Res[]>([]);
  const [cards, setCards] = useState<Card_[]>([]);
  const [period, setPeriod] = useState("");
  const [attendance, setAttendance] = useState(-1);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    if (!db || !user) return;
    try {
      const { data: s } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
      if (!s) return;
      const sid = (s as any).id;
      const [r, p, att] = await Promise.all([
        db.from("semester_registrations").select("id, course_id, courses(id, course_code, course_name, credit_units)").eq("student_id", sid).eq("status", "registered"),
        db.from("org_settings_public").select("current_session, current_semester").limit(1).maybeSingle(),
        db.from("attendance_records").select("status").eq("student_id", sid),
      ]);
      const regRows = (r.data ?? []) as any[];
      setRegs(regRows);
      setPeriod([periodLabel((p.data as any)?.current_semester, terms), (p.data as any)?.current_session].filter(Boolean).join(" · "));
      const rows = (att.data ?? []) as any[];
      setAttendance(rows.length ? Math.round(rows.filter((x) => ["present", "late"].includes((x.status || "").toLowerCase())).length / rows.length * 100) : -1);

      const ids = regRows.map((x) => x.course_id).filter(Boolean);
      const [t, res, rc] = await Promise.all([
        ids.length ? db.from("timetable").select("id, day_of_week, start_time, end_time, venue, courses(course_code, course_name)").in("course_id", ids).order("start_time") : Promise.resolve({ data: [] } as any),
        k12 ? Promise.resolve({ data: [] } as any)
            : db.from("results").select("id, grade, session, semester, courses(course_code, course_name, credit_units)").eq("student_id", sid).eq("published", true).order("session", { ascending: false }).limit(12),
        k12 ? db.from("report_cards").select("id, average, position, class_size, published_at, semesters(name, academic_sessions(name))").eq("student_id", sid).eq("status", "published").order("published_at", { ascending: false }).limit(6)
            : Promise.resolve({ data: [] } as any),
      ]);
      setSlots((t.data ?? []) as Slot[]);
      setResults((res.data ?? []) as Res[]);
      setCards(((rc.data ?? []) as any[]).map((c) => ({ id: c.id, average: c.average, position: c.position, class_size: c.class_size,
        label: [c.semesters?.name, c.semesters?.academic_sessions?.name].filter(Boolean).join(" · ") })));
    } finally { setLoading(false); setRefreshing(false); }
  };
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !loading });

  const units = regs.reduce((n, r) => n + (r.courses?.credit_units ?? 0), 0);
  const tabs = [
    { id: "units" as Tab, label: terms.unitPlural },
    { id: "timetable" as Tab, label: "Timetable" },
    { id: "results" as Tab, label: k12 ? terms.resultPlural : "Results" },
  ];

  const unitsTab = (
    <View style={{ gap: spacing[5] }}>
      <View>
        <SectionHead title={`Registered ${terms.unitPlural.toLowerCase()}`} action={k12 ? undefined : "Register"}
          onAction={!k12 && can(STUDENT_ROUTES.courses) ? () => go(STUDENT_ROUTES.courses) : undefined} />
        {period ? <Text variant="caption" color="muted" style={{ marginTop: -spacing[2], marginBottom: spacing[3] }}>{period}</Text> : null}
        <ListCard empty={k12 ? `Your ${terms.unitPlural.toLowerCase()} will appear once your class is set up.` : `No ${terms.unitPlural.toLowerCase()} registered yet.`}>
          {regs.map((r) => (
            <ListItem key={r.id} icon="nav-courses" title={r.courses?.course_name ?? terms.unit}
              subtitle={[k12 ? null : r.courses?.course_code, r.courses?.credit_units ? `${r.courses.credit_units} units` : null].filter(Boolean).join(" · ") || null} />
          ))}
        </ListCard>
      </View>
      {can(STUDENT_ROUTES.calendar) && (
        <Glass onPress={() => go(STUDENT_ROUTES.calendar)} label="Academic calendar">
          <View style={[layout.row, { gap: spacing[3] }]}>
            <Icon name="nav-calendar" size="xl" color={ACCENT} />
            <View style={{ flex: 1 }}>
              <Text variant="label" weight="bold" color="primary">{k12 ? "School calendar" : "Academic calendar"}</Text>
              <Text variant="caption" color="link">View calendar</Text>
            </View>
            <Icon name="ui-chevron-right" size="sm" color={light.text.muted} />
          </View>
        </Glass>
      )}
      <StatRow stats={[
        { label: terms.unitPlural, value: String(regs.length) },
        { label: "Attendance", value: attendance >= 0 ? `${attendance}%` : "—", tone: attendance < 0 ? "muted" : attendance >= 75 ? "good" : "warn" },
        k12 ? { label: "Reports", value: String(cards.length) } : { label: "Credit units", value: String(units) },
      ]} />
    </View>
  );

  const byDay = DAYS.map((d) => ({ d, items: slots.filter((s) => (s.day_of_week || "").toLowerCase() === d) })).filter((x) => x.items.length);
  const today = DAYS[(new Date().getDay() + 6) % 7];
  const timetableTab = (
    <View style={{ gap: spacing[5] }}>
      {byDay.length === 0 ? (
        <ListCard empty="No timetable published yet.">{[]}</ListCard>
      ) : byDay.map(({ d, items }) => (
        <View key={d}>
          <View style={[layout.row, { gap: spacing[2], marginBottom: spacing[2] }]}>
            <Text variant="label" weight="bold" color="primary">{cap(d)}</Text>
            {d === today ? <Chip label="Today" /> : null}
          </View>
          <ListCard>
            {items.map((s) => (
              <ListItem key={s.id} icon="nav-timetable" title={s.courses?.course_name ?? ""}
                subtitle={[`${hhmm(s.start_time)} – ${hhmm(s.end_time)}`, s.venue].filter(Boolean).join(" · ")} />
            ))}
          </ListCard>
        </View>
      ))}
      {can(STUDENT_ROUTES.timetable) && <Button label="Open full timetable" variant="secondary" full onPress={() => go(STUDENT_ROUTES.timetable)} />}
    </View>
  );

  const resultsTab = k12 ? (
    <View style={{ gap: spacing[4] }}>
      <ListCard empty={`No ${terms.result.toLowerCase()} published yet.`}>
        {cards.map((c) => (
          <ListItem key={c.id} icon="nav-results" title={c.label || terms.result} onPress={() => go(STUDENT_ROUTES.reportCards)}
            subtitle={[c.average != null ? `${terms.average} ${Math.round(c.average * 10) / 10}%` : null, c.position && c.class_size ? `Position ${c.position} of ${c.class_size}` : null].filter(Boolean).join(" · ") || null} />
        ))}
      </ListCard>
      <Button label={`All ${terms.resultPlural.toLowerCase()}`} variant="primary" full onPress={() => go(STUDENT_ROUTES.reportCards)} />
    </View>
  ) : (
    <View style={{ gap: spacing[4] }}>
      <ListCard empty="No results released yet.">
        {results.map((r) => (
          <ListItem key={r.id} icon="nav-results" title={r.courses?.course_name ?? ""}
            subtitle={[r.courses?.course_code, r.semester, r.session].filter(Boolean).join(" · ")}
            right={<Text variant="subtitle" weight="bold" color="primary">{r.grade ?? "—"}</Text>} />
        ))}
      </ListCard>
      <View style={[layout.row, { gap: spacing[3] }]}>
        <View style={{ flex: 1 }}><Button label="All results" variant="secondary" full onPress={() => go(STUDENT_ROUTES.results)} /></View>
        <View style={{ flex: 1 }}><Button label="Full transcript" variant="primary" full onPress={() => go(STUDENT_ROUTES.transcript)} /></View>
      </View>
    </View>
  );

  return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} pageTitle="Academics">
      <ScrollView style={{ backgroundColor: light.bg.primary }} contentContainerStyle={{ padding: pagePadding, paddingBottom: spacing[12], gap: spacing[5] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={ACCENT} />}>
        <Segmented value={tab} options={tabs} onChange={(v) => setTab(v as Tab)} />
        {loading ? <PremiumSkeleton /> : (
          <Reveal key={tab}>{tab === "units" ? unitsTab : tab === "timetable" ? timetableTab : resultsTab}</Reveal>
        )}
      </ScrollView>
    </AppShell>
  );
}
