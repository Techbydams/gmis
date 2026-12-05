/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/dashboard — school admin home.
// Leads with what needs a decision (sign-ups, registrations, requests, transfers),
// then the school's numbers, money in, and every admin tool grouped by job.
// Every query tolerates older schemas (missing tables → hidden).

import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { useTerminology } from "@/hooks/useTerminology";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { formatMoney } from "@/lib/helpers";
import { PAYMENT_STATUS } from "@/lib/payments/api";
import { AppShell } from "@/components/layout";
import { Badge, Text } from "@/components/ui";
import type { IconName } from "@/components/ui/Icon";
import { ActionGrid, DashHero, DashList, DashRow, DashSection, DashTopBar, Reveal, StatTiles, TaskRow, type Tile } from "@/components/dashboard/Kit";
import { PremiumSkeleton } from "@/components/premium/Kit";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

const A = "/(tenant)/(admin)";
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

// Tools grouped by job. Hidden when the school doesn't have the feature.
const TOOL_GROUPS: { title: string; items: { label: string; icon: IconName; href: string; tertiary?: boolean; k12?: boolean }[] }[] = [
  { title: "People", items: [
    { label: "Approvals", icon: "nav-approvals", href: `${A}/approvals` },
    { label: "Students", icon: "nav-students", href: `${A}/students` },
    { label: "Bulk import", icon: "nav-academic", href: `${A}/bulk-import` },
    { label: "Staff register", icon: "nav-attendance", href: `${A}/staff-attendance` },
  ] },
  { title: "Academics", items: [
    { label: "Structure", icon: "academic-faculty", href: `${A}/structure` },
    { label: "Academic setup", icon: "academic-grade", href: `${A}/academic` },
    { label: "Sessions", icon: "academic-calendar", href: `${A}/sessions` },
    { label: "Timetable", icon: "nav-timetable", href: `${A}/timetable` },
    { label: "Registration", icon: "nav-courses", href: `${A}/registration-setup`, tertiary: true },
    { label: "Results", icon: "nav-results", href: `${A}/results` },
    { label: "Grading", icon: "academic-gpa", href: `${A}/grading` },
    { label: "Report cards", icon: "academic-result", href: `${A}/report-cards` },
    { label: "Promotions", icon: "ui-forward", href: `${A}/promotions` },
  ] },
  { title: "Money", items: [
    { label: "Fees", icon: "nav-fees", href: `${A}/fees` },
    { label: "Transactions", icon: "nav-paystack", href: `${A}/paystack` },
    { label: "Transfers", icon: "nav-payments", href: `${A}/transfers` },
    { label: "Gateways", icon: "nav-settings", href: `${A}/payment-gateway` },
  ] },
  { title: "School life", items: [
    { label: "News", icon: "nav-news", href: `${A}/news` },
    { label: "Elections", icon: "nav-voting", href: `${A}/elections`, tertiary: true },
    { label: "ID cards", icon: "nav-idcards", href: `${A}/idcards` },
    { label: "Readers", icon: "nav-attendance", href: `${A}/attendance-devices` },
    { label: "Settings", icon: "nav-settings", href: `${A}/settings` },
  ] },
];

export default function AdminDashboard() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding, isMobile } = useResponsive();
  const { terms, k12 } = useTerminology();

  const [me, setMe] = useState<{ full_name: string; role: string; profile_picture_url: string | null } | null>(null);
  const [period, setPeriod] = useState<{ session: string | null; semester: string | null }>({ session: null, semester: null });
  const [n, setN] = useState({ students: 0, pending: 0, staff: 0, units: 0, regs: 0, requests: 0, transfers: 0, collected: 0, present: -1, marked: 0 });
  const [pendingList, setPendingList] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const can = (href: string) => isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[href]);
  const go = (href: string) => router.push(href as any);
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !!me });

  const load = async (refresh = false) => {
    if (!db || !user) return;
    if (!refresh) setLoading(true);
    try {
      const [meRes, pRes] = await Promise.all([
        db.from("admin_users").select("full_name, role, profile_picture_url").eq("supabase_uid", user.id).maybeSingle(),
        db.from("org_settings_public").select("current_session, current_semester").limit(1).maybeSingle(),
      ]);
      setMe((meRes.data as any) ?? { full_name: user.email ?? "Admin", role: "admin", profile_picture_url: null });
      const session = (pRes.data as any)?.current_session ?? null;
      setPeriod({ session, semester: (pRes.data as any)?.current_semester ?? null });

      const head = { count: "exact" as const, head: true };
      const r = await Promise.allSettled([
        db.from("students").select("id", head).eq("status", "active"),
        db.from("students").select("id, first_name, last_name, matric_number, admission_number, created_at", { count: "exact" }).eq("status", "pending").order("created_at", { ascending: false }).limit(5),
        db.from("lecturers").select("id", head).eq("is_active", true),
        db.from("courses").select("id", head).eq("is_active", true),
        db.from("student_term_registrations").select("id", head).eq("status", "submitted"),
        db.from("approval_requests").select("id", head).eq("status", "pending"),
        db.from("student_payments").select("id", head).eq("status", "under_review"),
        session ? db.from("student_payments").select("amount").eq("status", "success").eq("session", session).limit(10000) : Promise.resolve({ data: [], error: null } as any),
        db.from("student_payments").select("id, amount, status, gateway, created_at, paid_at, students(first_name, last_name), fee_types(name)").order("created_at", { ascending: false }).limit(6),
        db.from("attendance_records").select("status").eq("attendance_scope", "daily").eq("class_date", today()).limit(10000),
      ]);
      const ok = (x: PromiseSettledResult<any>) => x.status === "fulfilled" && !x.value.error ? x.value : null;
      const att = (ok(r[9])?.data ?? null) as { status: string }[] | null;
      setPendingList(ok(r[1])?.data ?? []);
      setPayments(ok(r[8])?.data ?? []);
      setN({
        students: ok(r[0])?.count ?? 0, pending: ok(r[1])?.count ?? 0, staff: ok(r[2])?.count ?? 0, units: ok(r[3])?.count ?? 0,
        regs: ok(r[4])?.count ?? 0, requests: ok(r[5])?.count ?? 0, transfers: ok(r[6])?.count ?? 0,
        collected: ((ok(r[7])?.data ?? []) as any[]).reduce((a, p) => a + Number(p.amount || 0), 0),
        present: att && att.length ? att.filter((a) => a.status === "present" || a.status === "late").length : -1,
        marked: att?.length ?? 0,
      });
    } finally { setLoading(false); setRefreshing(false); }
  };

  const name = me?.full_name || user?.email?.split("@")[0] || "Admin";
  const shell = (body: React.ReactNode) => (
    <AppShell role="admin" user={{ name, role: "admin", avatarUrl: me?.profile_picture_url ?? null }}
      schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      {body}
    </AppShell>
  );
  if (loading) return shell(<ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]}><PremiumSkeleton /></ScrollView>);

  const periodLine = [period.semester, period.session].filter(Boolean).join(" · ");
  const attendancePct = n.present >= 0 && n.marked > 0 ? Math.round((n.present / n.marked) * 100) : null;

  const tiles: Tile[] = [
    { key: "learners", label: `Active ${terms.learnerPlural.toLowerCase()}`, value: n.students.toLocaleString(), onPress: () => go(`${A}/students`) },
    { key: "staff", label: terms.educatorPlural, value: n.staff.toLocaleString(), hint: "Active" },
    { key: "units", label: terms.unitPlural, value: n.units.toLocaleString(), hint: "Active", onPress: can(`${A}/academic`) ? () => go(`${A}/academic`) : undefined },
    { key: "money", label: "Collected", value: formatMoney(n.collected), hint: period.session ? `${period.session}` : "Set the current session",
      onPress: can(`${A}/paystack`) ? () => go(`${A}/paystack`) : undefined },
  ];

  const tasks = [
    { key: "signups", count: n.pending, label: `${terms.learnerPlural} waiting for approval`, href: `${A}/approvals`, show: true },
    { key: "regs", count: n.regs, label: "Course registrations to approve", href: `${A}/registration-approvals`, show: !k12 },
    { key: "reqs", count: n.requests, label: "Requests in progress", hint: "Add/drop, extra credit, suspension, placement", href: `${A}/registration-approvals`, show: !k12 || n.requests > 0 },
    { key: "transfers", count: n.transfers, label: "Bank-transfer receipts to review", href: `${A}/transfers`, show: true },
  ].filter((t) => t.show && can(t.href));
  const openTasks = tasks.reduce((a, t) => a + t.count, 0);

  return shell(
    <>
      <DashTopBar name={name} subLine={[me?.role === "super_admin" ? "Super admin" : "Admin", periodLine].filter(Boolean).join(" · ")}
        photoUrl={me?.profile_picture_url} onAction={() => go(`${A}/settings`)} actionIcon="nav-settings" actionLabel="Settings" />
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} showsVerticalScrollIndicator={false}
        contentContainerStyle={{ padding: pagePadding, paddingTop: spacing[2], gap: spacing[5], paddingBottom: spacing[12] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(true); }} />}>
        <Reveal index={0}>
          <DashHero eyebrow="School today" chip={periodLine || null}
            title={openTasks > 0 ? `${openTasks} item${openTasks === 1 ? "" : "s"} need${openTasks === 1 ? "s" : ""} a decision` : "All caught up"}
            lines={[
              attendancePct !== null ? `${attendancePct}% present across ${n.marked.toLocaleString()} marked ${terms.learnerPlural.toLowerCase()}` : null,
              `${n.students.toLocaleString()} active ${terms.learnerPlural.toLowerCase()} · ${n.staff.toLocaleString()} ${terms.educatorPlural.toLowerCase()}`,
            ]} />
        </Reveal>
        <Reveal index={1}><StatTiles tiles={tiles} columns={isMobile ? 2 : 4} /></Reveal>
        <Reveal index={2}>
          <DashSection title="Needs attention">
            <DashList>{tasks.map((t) => <TaskRow key={t.key} count={t.count} label={t.label} hint={(t as any).hint} onPress={() => go(t.href)} />)}</DashList>
          </DashSection>
        </Reveal>
        {pendingList.length ? (
          <Reveal index={3}>
            <DashSection title={`New ${terms.learnerPlural.toLowerCase()}`} action="Review all" onAction={() => go(`${A}/approvals`)}>
              <DashList>{pendingList.map((s) => (
                <DashRow key={s.id} title={`${s.first_name} ${s.last_name}`} subtitle={[s.admission_number || s.matric_number, new Date(s.created_at).toLocaleDateString()].filter(Boolean).join(" · ")}
                  onPress={() => go(`${A}/approvals`)} />
              ))}</DashList>
            </DashSection>
          </Reveal>
        ) : null}
        {payments.length ? (
          <Reveal index={4}>
            <DashSection title="Recent payments" action={can(`${A}/paystack`) ? "All" : undefined} onAction={() => go(`${A}/paystack`)}>
              <DashList>{payments.map((p) => (
                <DashRow key={p.id} title={p.students ? `${p.students.first_name} ${p.students.last_name}` : "—"}
                  subtitle={[p.fee_types?.name, new Date(p.paid_at ?? p.created_at).toLocaleDateString()].filter(Boolean).join(" · ")}
                  right={<View style={{ alignItems: "flex-end", gap: 2 }}>
                    <Text variant="label" weight="bold" color="primary">{formatMoney(p.amount)}</Text>
                    <Badge label={PAYMENT_STATUS[p.status]?.label ?? p.status} variant={PAYMENT_STATUS[p.status]?.variant ?? "gray"} size="xs" />
                  </View>} />
              ))}</DashList>
            </DashSection>
          </Reveal>
        ) : null}
        {TOOL_GROUPS.map((g, i) => {
          const items = g.items.filter((it) => can(it.href) && !(it.tertiary && k12) && !(it.k12 && !k12));
          return items.length ? (
            <Reveal key={g.title} index={5 + i}>
              <DashSection title={g.title}>
                <ActionGrid actions={items.map((it) => ({ key: it.href, label: it.label, icon: it.icon, onPress: () => go(it.href) }))} perRow={isMobile ? 4 : 8} />
              </DashSection>
            </Reveal>
          ) : null;
        })}
      </ScrollView>
    </>,
  );
}
