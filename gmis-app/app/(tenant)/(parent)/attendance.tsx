// ============================================================
// GMIS — Parent: ward's attendance (view only)
// Route: /(tenant)/(parent)/attendance?ward=<student_id>
// Schools: the daily register and the biometric (thumbprint) bridge
// (attendance_scope = 'daily'); universities: lecture attendance per course.
// Wards come from get_my_wards() (0010), which also says whether this
// guardian may see attendance; pre-0010 schools fall back to the legacy link.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { RefreshControl, ScrollView, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useAutoLoad } from "@/lib/useAutoLoad";
import { formatDate } from "@/lib/helpers";
import { useTerminology } from "@/hooks/useTerminology";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Text } from "@/components/ui";
import {
  ACCENT, ACCENT_SOFT, Chip, EmptyNote, GradientHero, ListCard, ListItem, PremiumSkeleton, ProgressRing, Reveal, SectionHead, StatRow,
} from "@/components/premium/Kit";
import { light, marketing, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface Ward { student_id: string; first_name: string; last_name: string; can_view_attendance: boolean }
interface Rec {
  id: string; class_date: string; status: string; source?: string | null; checked_in_at?: string | null;
  attendance_scope?: string | null; courses?: { course_code: string; course_name: string } | null;
}
const TONE: Record<string, "good" | "warn" | "bad" | "muted"> = { present: "good", late: "warn", absent: "bad", excused: "muted" };
const ICON: Record<string, any> = { present: "status-success", late: "mk-time", absent: "status-error", excused: "status-info" };

export default function ParentAttendance() {
  const router = useRouter();
  const { ward: wardParam } = useLocalSearchParams<{ ward?: string }>();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { k12 } = useTerminology();
  const { pagePadding } = useResponsive();

  const [wards, setWards] = useState<Ward[]>([]);
  const [wardId, setWardId] = useState<string | null>(wardParam ?? null);
  const [rows, setRows] = useState<Rec[]>([]);
  const [course, setCourse] = useState("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadWards = async (): Promise<Ward[]> => {
    const { data, error } = await db!.rpc("get_my_wards");
    if (!error && data) return (data as any[]).map((w) => ({ student_id: w.student_id, first_name: w.first_name, last_name: w.last_name, can_view_attendance: w.can_view_attendance !== false }));
    // Pre-0010 schools: the legacy single-parent link (RLS limits rows to this parent).
    const { data: legacy } = await db!.from("students").select("id, first_name, last_name").eq("parent_supabase_uid", user!.id);
    return ((legacy ?? []) as any[]).map((s) => ({ student_id: s.id, first_name: s.first_name, last_name: s.last_name, can_view_attendance: true }));
  };

  const loadRecords = async (sid: string) => {
    const base = (cols: string) => db!.from("attendance_records").select(cols).eq("student_id", sid).order("class_date", { ascending: false }).limit(90);
    let { data, error } = await base("id, class_date, status, source, checked_in_at, attendance_scope, courses(course_code, course_name)");
    if (error) ({ data } = await base("id, class_date, status, courses(course_code, course_name)"));
    let list = (data ?? []) as unknown as Rec[];
    if (k12 && list.some((r) => r.attendance_scope === "daily")) list = list.filter((r) => r.attendance_scope === "daily");
    setRows(list);
  };

  const load = async (pick?: string) => {
    if (!db || !user) return;
    try {
      const list = wards.length ? wards : await loadWards();
      setWards(list);
      const sid = pick ?? wardId ?? list[0]?.student_id ?? null;
      setWardId(sid);
      setCourse("all");
      const w = list.find((x) => x.student_id === sid);
      if (sid && w?.can_view_attendance) await loadRecords(sid); else setRows([]);
    } finally { setLoading(false); setRefreshing(false); }
  };
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !loading });

  const ward = wards.find((w) => w.student_id === wardId) ?? null;
  const courses = k12 ? [] : [...new Set(rows.map((r) => r.courses?.course_code).filter(Boolean) as string[])];
  const shown = course === "all" ? rows : rows.filter((r) => r.courses?.course_code === course);
  const count = (st: string) => shown.filter((r) => (r.status || "").toLowerCase() === st).length;
  const attended = count("present") + count("late");
  const marked = shown.length - count("excused");
  const pct = marked > 0 ? Math.round((attended / marked) * 100) : 0;
  const time = (iso?: string | null) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : null);

  const pill = (id: string, label: string, on: boolean, onPress: () => void) => (
    <TouchableOpacity key={id} onPress={onPress} activeOpacity={0.8}
      style={{ paddingHorizontal: spacing[4], paddingVertical: spacing[2], borderRadius: radius.full, borderWidth: 1,
        backgroundColor: on ? ACCENT : light.bg.card, borderColor: on ? ACCENT : light.border.subtle }}>
      <Text variant="caption" weight="semibold" style={{ color: on ? light.text.inverse : light.text.secondary }}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <AppShell role="parent" user={{ name: user?.email || "Parent", role: "parent" as const }} schoolName={tenant?.name || ""}
      schoolLogoUrl={tenant?.logo_url} pageTitle="Attendance" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={{ backgroundColor: light.bg.primary }} contentContainerStyle={{ padding: pagePadding, gap: spacing[6], paddingBottom: spacing[12] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(wardId ?? undefined); }} tintColor={ACCENT} />}>
        {loading ? <PremiumSkeleton /> : wards.length === 0 ? (
          <EmptyNote icon="user-parent" title="No linked children yet" body="Ask the school office for a link code, then add it under Settings." />
        ) : (
          <>
            {wards.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={[layout.row, { gap: spacing[2] }]}>
                  {wards.map((w) => pill(w.student_id, w.first_name, w.student_id === wardId, () => { setLoading(true); load(w.student_id); }))}
                </View>
              </ScrollView>
            )}

            {ward && !ward.can_view_attendance ? (
              <EmptyNote icon="status-locked" title="Attendance is not shared with you"
                body={`The school has not given you access to ${ward.first_name}'s attendance. Contact the school office if this is wrong.`} />
            ) : (
              <>
                <Reveal>
                  <GradientHero minHeight={130}>
                    <View style={[layout.row, { gap: spacing[5] }]}>
                      <ProgressRing value={pct} onBrand size={100} label={marked ? `${pct}%` : "—"} />
                      <View style={{ flex: 1 }}>
                        <Text variant="micro" weight="semibold" style={{ color: marketing.onBrandSoft, textTransform: "uppercase", letterSpacing: 0.8 }}>
                          {ward ? `${ward.first_name} ${ward.last_name}` : "Attendance"}
                        </Text>
                        <Text variant="title" color="white" style={{ marginTop: spacing[1] }}>
                          {marked ? `${attended} of ${marked} ${k12 ? "school days" : "classes"}` : "No records yet"}
                        </Text>
                        <Text variant="caption" style={{ color: marketing.onBrandSoft, marginTop: spacing[1] }}>
                          {k12 ? "Recorded by the class teacher or the school's fingerprint scanner." : "Recorded per lecture."}
                        </Text>
                      </View>
                    </View>
                  </GradientHero>
                </Reveal>

                <Reveal index={1}>
                  <StatRow stats={[
                    { label: "Present", value: String(count("present")), tone: "good" },
                    { label: "Late", value: String(count("late")), tone: "warn" },
                    { label: "Absent", value: String(count("absent")), tone: "bad" },
                  ]} />
                </Reveal>

                {marked > 0 && pct < 75 && (
                  <View style={[layout.row, { gap: spacing[2], padding: spacing[3], borderRadius: radius.lg, backgroundColor: light.status.warningBg }]}>
                    <Chip tone="warn" icon="status-warning" label="Below 75%" />
                    <Text variant="caption" color="secondary" style={layout.fill}>Talk to the class teacher if absences are not expected.</Text>
                  </View>
                )}

                {courses.length > 0 && (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={[layout.row, { gap: spacing[2] }]}>
                      {pill("all", "All", course === "all", () => setCourse("all"))}
                      {courses.map((c) => pill(c, c, course === c, () => setCourse(c)))}
                    </View>
                  </ScrollView>
                )}

                <Reveal index={2}>
                  <SectionHead title="Recent" />
                  <ListCard empty="Attendance will appear here once it is recorded.">
                    {shown.slice(0, 40).map((r) => {
                      const st = (r.status || "").toLowerCase();
                      return (
                        <ListItem key={r.id} icon={ICON[st] ?? "status-info"} iconTone={TONE[st] ?? "muted"}
                          title={k12 ? formatDate(r.class_date) : (r.courses?.course_name || formatDate(r.class_date))}
                          subtitle={[k12 ? null : formatDate(r.class_date), time(r.checked_in_at) && `In ${time(r.checked_in_at)}`, r.source === "biometric" ? "Fingerprint" : null].filter(Boolean).join(" · ") || null}
                          right={<Chip tone={TONE[st] ?? "muted"} label={st ? st.charAt(0).toUpperCase() + st.slice(1) : "—"} />} />
                      );
                    })}
                  </ListCard>
                </Reveal>
              </>
            )}
          </>
        )}
      </ScrollView>
    </AppShell>
  );
}
