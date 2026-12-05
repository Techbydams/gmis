/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/staff-attendance — daily staff register.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card, Text, Badge, Button, Input, useToast } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote, Segmented, describeDbError } from "@/components/academic/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { PremiumSkeleton } from "@/components/premium/Kit";

type Status = "present" | "late" | "absent" | "leave" | "official";
const STATUSES: { value: Status; label: string }[] = [
  { value: "present", label: "Present" }, { value: "late", label: "Late" }, { value: "absent", label: "Absent" },
  { value: "leave", label: "Leave" }, { value: "official", label: "Official duty" },
];
const today = () => new Date().toISOString().slice(0, 10);

export default function StaffAttendance() {
  const router = useRouter();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const { showToast } = useToast();
  const [date, setDate] = useState(today());
  const [staff, setStaff] = useState<{ id: string; full_name: string }[] | null>(null);
  const [marks, setMarks] = useState<Record<string, { status: Status; check_in: string }>>({});
  const [missing, setMissing] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!db || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const [s, r] = await Promise.all([
      db.from("lecturers").select("id, full_name").eq("is_active", true).order("full_name"),
      db.from("staff_attendance_records").select("lecturer_id, status, check_in").eq("record_date", date),
    ]);
    if (r.error && (r.error.code === "42P01" || r.error.code === "PGRST205")) { setMissing(true); setStaff([]); return; }
    setStaff((s.data ?? []) as any);
    setMarks(Object.fromEntries(((r.data ?? []) as any[]).map((x) => [x.lecturer_id, { status: x.status, check_in: x.check_in?.slice(0, 5) ?? "" }])));
  }, [db, date]);
  useEffect(() => { load(); }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    Object.values(marks).forEach((m) => { c[m.status] = (c[m.status] ?? 0) + 1; });
    return c;
  }, [marks]);

  const save = async () => {
    if (!db) return;
    const rows = Object.entries(marks).map(([lecturer_id, m]) => ({
      lecturer_id, record_date: date, status: m.status, check_in: /^\d{2}:\d{2}$/.test(m.check_in) ? m.check_in : null,
    }));
    if (rows.length === 0) { showToast({ message: "Mark at least one person", variant: "info" }); return; }
    setSaving(true);
    const { error } = await db.from("staff_attendance_records").upsert(rows, { onConflict: "lecturer_id,record_date" });
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    showToast({ message: `Register saved for ${date}`, variant: "success" });
  };

  return (
    <AppShell role="admin" user={{ name: "Admin", role: "admin" }} schoolName={tenant?.name || ""} pageTitle="Staff attendance" showBack onBack={() => router.back()}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {staff === null ? <PremiumSkeleton /> : missing ? <UpgradeNotice feature="Staff attendance" /> : (
          <>
            <View style={[layout.row, { gap: spacing[3], alignItems: "flex-end" }]}>
              <View style={layout.fill}><Input label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} /></View>
              <Button label="Mark all present" size="sm" variant="secondary" onPress={() => setMarks(Object.fromEntries(staff.map((s) => [s.id, { status: "present" as Status, check_in: marks[s.id]?.check_in ?? "" }])))} />
            </View>
            <View style={[layout.rowWrap, { gap: spacing[1] }]}>
              {STATUSES.filter((s) => counts[s.value]).map((s) => <Badge key={s.value} label={`${s.label}: ${counts[s.value]}`} variant={s.value === "present" ? "green" : s.value === "absent" ? "red" : "amber"} size="sm" />)}
            </View>
            {staff.length === 0 ? <Card><EmptyNote icon="user-lecturer" text={`No active ${terms.educatorPlural.toLowerCase()}.`} /></Card> : staff.map((s) => {
              const m = marks[s.id];
              return (
                <Card key={s.id} padding="sm">
                  <Text variant="label" color="primary">{s.full_name}</Text>
                  <View style={{ marginTop: spacing[2] }}>
                    <Segmented<Status> value={m?.status ?? ("" as Status)} options={STATUSES}
                      onChange={(v) => setMarks({ ...marks, [s.id]: { status: v, check_in: m?.check_in ?? "" } })} />
                  </View>
                  {m && (m.status === "present" || m.status === "late") && (
                    <View style={{ width: 140, marginTop: spacing[2] }}>
                      <Input label="Arrived (HH:MM)" value={m.check_in} onChangeText={(v) => setMarks({ ...marks, [s.id]: { ...m, check_in: v } })} placeholder="07:45" />
                    </View>
                  )}
                </Card>
              );
            })}
            <Button label="Save register" variant="primary" iconLeft="action-save" loading={saving} onPress={save} />
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
