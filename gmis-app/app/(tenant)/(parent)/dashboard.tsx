/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(parent)/dashboard — guardian home.
// One child at a time (switcher when there are several): today's arrival,
// fees, attendance and latest results — each shown only if this guardian's
// link allows it (academics / attendance / fees / payments / messages).

import { useState } from "react";
import { RefreshControl, ScrollView, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { useTerminology } from "@/hooks/useTerminology";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { formatGPA, formatMoney } from "@/lib/helpers";
import { loadMyWards, type WardLink } from "@/lib/guardians/api";
import { AppShell } from "@/components/layout";
import { Text } from "@/components/ui";
import { LinkChildCard } from "@/components/guardians/LinkChildCard";
import { ACCENT, ACCENT_SOFT, ActionGrid, DashHero, DashList, DashRow, DashSection, DashTopBar, Reveal, StatTiles, TaskRow, type QuickAction, type Tile } from "@/components/dashboard/Kit";
import { PremiumSkeleton } from "@/components/premium/Kit";
import { radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

const P = "/(tenant)/(parent)";
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ARRIVAL: Record<string, string> = { present: "Arrived on time", late: "Arrived late", absent: "Marked absent", excused: "Excused today" };

interface WardData {
  arrival: { status: string; at: string | null } | null;
  attendancePct: number | null;
  balance: number | null; charged: number;
  latest: { label: string; value: string } | null;
  unreadMessages: number;
}

export default function ParentDashboard() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding, isMobile } = useResponsive();
  const { terms, k12 } = useTerminology();

  const [wards, setWards] = useState<WardLink[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [data, setData] = useState<Record<string, WardData>>({});
  const [notices, setNotices] = useState<{ id: string; title: string; message: string; created_at: string; is_read: boolean }[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);
  const go = (href: string) => router.push(href as any);
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: wards.length > 0 });

  const loadWard = async (w: WardLink): Promise<WardData> => {
    const ok = (x: PromiseSettledResult<any>) => x.status === "fulfilled" && !x.value.error ? x.value : null;
    const r = await Promise.allSettled([
      w.can_view_attendance ? db!.from("attendance_records").select("status, checked_in_at").eq("student_id", w.student_id).eq("attendance_scope", "daily").eq("class_date", today()).maybeSingle() : Promise.resolve(null as any),
      w.can_view_attendance ? db!.from("attendance_records").select("status").eq("student_id", w.student_id).limit(2000) : Promise.resolve(null as any),
      w.can_view_fees ? db!.rpc("get_student_ledger", { p_student_id: w.student_id }) : Promise.resolve(null as any),
      w.can_view_academics ? db!.from("report_cards").select("average, semesters(name)").eq("student_id", w.student_id).eq("status", "published").order("published_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve(null as any),
      w.can_view_academics ? db!.from("students").select("cgpa, gpa").eq("id", w.student_id).maybeSingle() : Promise.resolve(null as any),
      w.can_message_teachers ? db!.from("guardian_teacher_messages").select("id", { count: "exact", head: true }).eq("student_id", w.student_id).is("read_at", null).neq("sender_role", "guardian") : Promise.resolve(null as any),
    ]);
    const arr = ok(r[0])?.data as any;
    const all = (ok(r[1])?.data ?? null) as { status: string }[] | null;
    const ledger = ok(r[2])?.data as any;
    const rc = ok(r[3])?.data as any;
    const st = ok(r[4])?.data as any;
    const gpa = Number(st?.cgpa || st?.gpa || 0);
    return {
      arrival: arr ? { status: arr.status, at: arr.checked_in_at } : null,
      attendancePct: all && all.length ? Math.round((all.filter((a) => a.status === "present" || a.status === "late").length / all.length) * 100) : null,
      charged: Number(ledger?.total_charged ?? 0),
      balance: ledger ? Math.max(0, Number(ledger.total_charged ?? 0) - Number(ledger.total_paid ?? 0)) : null,
      latest: rc?.average != null ? { label: rc.semesters?.name ?? terms.result, value: `${Math.round(rc.average * 10) / 10}%` }
        : gpa > 0 ? { label: `C${terms.average}`, value: formatGPA(gpa) } : null,
      unreadMessages: ok(r[5])?.count ?? 0,
    };
  };

  const load = async (refresh = false) => {
    if (!db || !user) return;
    if (!refresh) setLoading(true);
    try {
      const links = await loadMyWards(db, user.id).catch(() => [] as WardLink[]);
      setWards(links);
      if (!links.length) return;
      setActive((a) => a && links.some((l) => l.student_id === a) ? a : links[0].student_id);
      const [entries, nRes] = await Promise.all([
        Promise.all(links.map(async (w) => [w.student_id, await loadWard(w)] as const)),
        db.from("notifications").select("id, title, message, created_at, is_read").or(`user_id.eq.${user.id},user_id.is.null`).order("created_at", { ascending: false }).limit(5),
      ]);
      setData(Object.fromEntries(entries));
      setNotices((nRes.data ?? []) as any);
    } finally { setLoading(false); setRefreshing(false); }
  };

  const name = user?.email?.split("@")[0] || "Parent";
  const shell = (body: React.ReactNode) => (
    <AppShell role="parent" user={{ name, role: "parent" }} schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url}
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>{body}</AppShell>
  );
  if (loading) return shell(<ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]}><PremiumSkeleton /></ScrollView>);

  if (!wards.length) {
    return shell(
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        <Text variant="title" color="primary">Welcome</Text>
        <Text variant="body" color="secondary">Link your child with the code from the school to see their attendance, {terms.resultPlural.toLowerCase()} and fees.</Text>
        {db ? <LinkChildCard db={db} onLinked={() => load()} /> : null}
      </ScrollView>,
    );
  }

  const w = wards.find((x) => x.student_id === active) ?? wards[0];
  const d = data[w.student_id];
  const child = `${w.first_name ?? ""} ${w.last_name ?? ""}`.trim() || terms.learner;
  const q = `?ward=${w.student_id}`;
  const unreadNotices = notices.filter((n) => !n.is_read).length;

  const tiles: Tile[] = [];
  if (w.can_view_attendance) tiles.push({ key: "att", label: "Attendance", value: d?.attendancePct != null ? `${d.attendancePct}%` : "—",
    tone: d?.attendancePct == null ? undefined : d.attendancePct >= 85 ? "good" : "warn", hint: "So far", onPress: () => go(`${P}/attendance${q}`) });
  if (w.can_view_fees && can(`${P}/payments`)) tiles.push({ key: "fees", label: "Fee balance", value: d?.balance == null ? "—" : d.balance > 0 ? formatMoney(d.balance) : "Cleared",
    tone: d?.balance == null || d.charged === 0 ? undefined : d.balance > 0 ? "warn" : "good", onPress: () => go(`${P}/payments${q}`) });
  if (w.can_view_academics) tiles.push({ key: "res", label: d?.latest?.label ?? terms.average, value: d?.latest?.value ?? "—",
    hint: d?.latest ? "Latest" : `No ${terms.resultPlural.toLowerCase()} yet`, onPress: () => go(k12 ? `${P}/report-cards${q}` : `${P}/results${q}`) });
  if (w.can_message_teachers && can(`${P}/messages`)) tiles.push({ key: "msg", label: "Messages", value: String(d?.unreadMessages ?? 0), hint: "Unread", onPress: () => go(`${P}/messages${q}`) });

  const tasks: { key: string; count: number; label: string; href: string }[] = [];
  if (w.can_make_payments && (d?.balance ?? 0) > 0 && can(`${P}/payments`)) tasks.push({ key: "pay", count: 1, label: `Pay ${formatMoney(d!.balance!)} outstanding`, href: `${P}/payments${q}` });
  if ((d?.unreadMessages ?? 0) > 0) tasks.push({ key: "msg", count: d!.unreadMessages, label: "Unread messages from teachers", href: `${P}/messages${q}` });

  const actions: QuickAction[] = ([
    w.can_view_academics ? { key: "res", label: k12 ? terms.resultPlural : terms.resultPlural, icon: "nav-results", href: k12 ? `${P}/report-cards` : `${P}/results` } : null,
    w.can_view_fees ? { key: "fees", label: "Fees", icon: "nav-payments", href: `${P}/payments` } : null,
    w.can_view_attendance ? { key: "att", label: "Attendance", icon: "nav-attendance", href: `${P}/attendance` } : null,
    w.can_view_academics ? { key: "asg", label: "Assignments", icon: "content-file", href: `${P}/assignments` } : null,
    w.can_message_teachers ? { key: "msg", label: "Messages", icon: "nav-chat", href: `${P}/messages` } : null,
    { key: "cal", label: "Calendar", icon: "nav-calendar", href: `${P}/calendar` },
  ].filter(Boolean) as any[]).filter((a) => can(a.href)).map((a) => ({ key: a.key, label: a.label, icon: a.icon, onPress: () => go(`${a.href}${q}`) }));

  return shell(
    <>
      <DashTopBar name={name} subLine={tenant?.name} onAction={() => go(`${P}/more`)} actionIcon="ui-bell" actionLabel="Notices" dot={unreadNotices > 0} />
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: pagePadding, paddingTop: spacing[2], gap: spacing[5], paddingBottom: spacing[12] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} />}>
        {wards.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing[2] }}>
            {wards.map((x) => {
              const on = x.student_id === w.student_id;
              return (
                <TouchableOpacity key={x.student_id} onPress={() => setActive(x.student_id)} activeOpacity={0.8} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderRadius: radius.full, borderWidth: 1,
                    borderColor: on ? ACCENT : colors.border.DEFAULT, backgroundColor: on ? ACCENT_SOFT : colors.bg.card }}>
                  <Text variant="label" weight={on ? "bold" : "medium"} style={{ color: on ? ACCENT : colors.text.secondary }}>{x.first_name ?? terms.learner}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        ) : null}
        <Reveal index={0}>
          <DashHero eyebrow={w.relationship ? `Your ${w.relationship}` : "Your child"} chip={w.level ? `${terms.cohort} ${w.level}` : null} title={child}
            lines={[
              w.can_view_attendance ? (d?.arrival ? `${ARRIVAL[d.arrival.status] ?? d.arrival.status}${d.arrival.at ? ` · ${new Date(d.arrival.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}` : "Not marked in yet today") : null,
              w.matric_number,
            ]} />
        </Reveal>
        {tiles.length ? <Reveal index={1}><StatTiles tiles={tiles} columns={isMobile ? 2 : 4} /></Reveal> : null}
        {tasks.length ? (
          <Reveal index={2}>
            <DashSection title="Needs you"><DashList>{tasks.map((t) => <TaskRow key={t.key} count={t.count} label={t.label} onPress={() => go(t.href)} />)}</DashList></DashSection>
          </Reveal>
        ) : null}
        {actions.length ? <Reveal index={3}><DashSection title="For you"><ActionGrid actions={actions} perRow={isMobile ? 3 : 6} /></DashSection></Reveal> : null}
        <Reveal index={4}>
          <DashSection title="School notices">
            <DashList empty="No notices yet">{notices.map((n) => (
              <DashRow key={n.id} title={n.title} subtitle={`${new Date(n.created_at).toLocaleDateString()} · ${n.message}`} accent={!n.is_read} />
            ))}</DashList>
          </DashSection>
        </Reveal>
        <View style={{ height: spacing[4] }} />
      </ScrollView>
    </>,
  );
}
