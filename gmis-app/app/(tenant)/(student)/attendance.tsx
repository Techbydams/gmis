// ============================================================
// GMIS — My attendance (view only)
// Schools: the daily register and the biometric (thumbprint) bridge fill
// attendance_records with attendance_scope = 'daily'; learners and their
// parents only read it. Universities: lecture attendance (QR/manual) per
// course. Falls back to the pre-0011 columns on older schools.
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
import { formatDate } from "@/lib/helpers";
import { useTerminology } from "@/hooks/useTerminology";
import { useStudentShellUser } from "@/hooks/useStudentShellUser";
import { useResponsive } from "@/lib/responsive";
import { isFeatureEnabledForTenant, ROUTE_FEATURE_MAP } from "@/lib/features";
import { STUDENT_ROUTES } from "@/lib/studentExperience";
import { AppShell } from "@/components/layout";
import { Text, Button } from "@/components/ui";
import {
  ACCENT, Reveal, GradientHero, ProgressRing, ListCard, ListItem, StatRow, SectionHead, Chip, PremiumSkeleton,
} from "@/components/premium/Kit";
import { light, marketing, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

interface Rec { id: string; class_date: string; status: string; source?: string | null; checked_in_at?: string | null; courses?: { course_code: string; course_name: string } | null }
const TONE: Record<string, "good" | "warn" | "bad" | "muted"> = { present: "good", late: "warn", absent: "bad", excused: "muted" };
const ICON: Record<string, any> = { present: "status-success", late: "mk-time", absent: "status-error", excused: "status-info" };

export default function MyAttendance() {
  const router = useRouter();
  const { user } = useAuth();
  const { tenant, slug } = useTenant();
  const { k12 } = useTerminology();
  const { pagePadding } = useResponsive();
  const shellUser = useStudentShellUser();
  const db = useMemo(() => tenant ? getTenantClient(tenant.supabase_url, tenant.supabase_anon_key, slug!) : null, [tenant, slug]);

  const [rows, setRows] = useState<Rec[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    if (!db || !user) return;
    try {
      const { data: s } = await db.from("students").select("id").eq("supabase_uid", user.id).maybeSingle();
      if (!s) return;
      const sid = (s as any).id;
      const base = (cols: string) => db.from("attendance_records").select(cols).eq("student_id", sid).order("class_date", { ascending: false }).limit(60);
      let { data, error } = await base("id, class_date, status, source, checked_in_at, attendance_scope, courses(course_code, course_name)");
      if (error) ({ data } = await base("id, class_date, status, courses(course_code, course_name)"));
      let list = (data ?? []) as any[];
      if (k12 && list.some((r) => r.attendance_scope === "daily")) list = list.filter((r) => r.attendance_scope === "daily");
      setRows(list as Rec[]);
    } finally { setLoading(false); setRefreshing(false); }
  };
  useAutoLoad(() => { if (db && user) load(); }, [db, user], { hasData: !loading });

  const count = (st: string) => rows.filter((r) => (r.status || "").toLowerCase() === st).length;
  const attended = count("present") + count("late");
  const pct = rows.length ? Math.round((attended / rows.length) * 100) : 0;
  const time = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : null;
  const canQr = !k12 && isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[STUDENT_ROUTES.qr]);

  return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} pageTitle="Attendance">
      <ScrollView style={{ backgroundColor: light.bg.primary }} contentContainerStyle={{ padding: pagePadding, gap: spacing[6], paddingBottom: spacing[12] }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={ACCENT} />}>
        {loading ? <PremiumSkeleton /> : (
          <>
            <Reveal>
              <GradientHero minHeight={130}>
                <View style={[layout.row, { gap: spacing[5] }]}>
                  <ProgressRing value={pct} onBrand size={100} label={rows.length ? `${pct}%` : "—"} />
                  <View style={{ flex: 1 }}>
                    <Text variant="title" color="white">{rows.length ? `${attended} of ${rows.length} ${k12 ? "school days" : "classes"}` : "No records yet"}</Text>
                    <Text variant="caption" style={{ color: marketing.onBrandSoft, marginTop: spacing[1] }}>
                      {k12 ? "Recorded by your class teacher or the school's fingerprint scanner." : "Recorded per lecture by QR scan or your lecturer."}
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

            {canQr && <Button label="Scan class QR code" variant="primary" full iconLeft="content-qr" onPress={() => router.push(STUDENT_ROUTES.qr as any)} />}

            <Reveal index={2}>
              <SectionHead title="Recent" />
              <ListCard empty="Your attendance will appear here once it is recorded.">
                {rows.slice(0, 30).map((r) => {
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
      </ScrollView>
    </AppShell>
  );
}
