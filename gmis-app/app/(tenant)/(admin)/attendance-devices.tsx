/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/attendance-devices — daily cutoff + biometric readers (Phase 6).

import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Button, Card, Input, Text, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { PremiumSkeleton } from "@/components/premium/Kit";

interface Device { id: string; name: string; location: string | null; is_active: boolean; last_seen_at: string | null }
interface Enrollment { id: string; hardware_user_ref: string; is_active: boolean; students: { first_name: string; last_name: string } | null }

export default function AttendanceDevices() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();
  const [ready, setReady] = useState<boolean | null>(null);
  const [cutoff, setCutoff] = useState("08:00");
  const [devices, setDevices] = useState<Device[]>([]);
  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [students, setStudents] = useState<{ value: string; label: string }[]>([]);
  const [dev, setDev] = useState({ name: "", location: "" });
  const [enr, setEnr] = useState({ studentId: "", ref: "" });
  const [secret, setSecret] = useState<{ device_id: string; secret: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const d = await db.from("biometric_devices").select("id, name, location, is_active, last_seen_at").order("created_at");
    if (d.error) { setReady(false); return; }
    setReady(true);
    setDevices((d.data ?? []) as Device[]);
    const [e, o, s] = await Promise.all([
      db.from("biometric_enrollments").select("id, hardware_user_ref, is_active, students(first_name, last_name)").order("created_at", { ascending: false }).limit(200),
      db.from("org_settings").select("daily_attendance_cutoff").limit(1).maybeSingle(),
      db.from("students").select("id, first_name, last_name, admission_number, matric_number").eq("status", "active").order("first_name").limit(1000),
    ]);
    setEnrollments((e.data ?? []) as unknown as Enrollment[]);
    setCutoff(String((o.data as any)?.daily_attendance_cutoff ?? "08:00").slice(0, 5));
    setStudents(((s.data ?? []) as any[]).map((x) => ({ value: x.id, label: `${x.first_name ?? ""} ${x.last_name ?? ""} · ${x.admission_number || x.matric_number || ""}`.trim() })));
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const saveCutoff = async () => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cutoff)) { showToast({ message: "Use 24-hour time, e.g. 08:00", variant: "warning" }); return; }
    const { error } = await db!.from("org_settings").update({ daily_attendance_cutoff: cutoff } as any).neq("id", "00000000-0000-0000-0000-000000000000");
    showToast(error ? { message: error.message, variant: "error" } : { message: "Late cutoff saved", variant: "success" });
  };

  const register = async (deviceId?: string) => {
    if (!deviceId && !dev.name.trim()) { showToast({ message: "Name the device", variant: "warning" }); return; }
    setBusy(true);
    const { data, error } = await db!.rpc("register_biometric_device", { p_name: dev.name, p_location: dev.location || null, p_device_id: deviceId ?? null });
    setBusy(false);
    if (error) { showToast({ message: error.message, variant: "error" }); return; }
    setSecret(data as any); setDev({ name: "", location: "" }); load();
  };

  const enroll = async () => {
    if (!enr.studentId || !/^[A-Za-z0-9._-]{1,64}$/.test(enr.ref)) { showToast({ message: "Pick a learner and enter the reader's user ID (letters, numbers, . _ -)", variant: "warning" }); return; }
    const { error } = await db!.from("biometric_enrollments").insert({ student_id: enr.studentId, hardware_user_ref: enr.ref });
    if (error) { showToast({ message: error.code === "23505" ? "That reader ID is already enrolled" : error.message, variant: "error" }); return; }
    setEnr({ studentId: "", ref: "" }); load();
  };

  const toggle = async (table: "biometric_devices" | "biometric_enrollments", id: string, is_active: boolean) => {
    const { error } = await db!.from(table).update({ is_active: !is_active }).eq("id", id);
    if (error) showToast({ message: error.message, variant: "error" }); else load();
  };

  return (
    <AppShell role="admin" user={{ name: user?.email || "Admin", role: "admin" }} schoolName={tenant?.name || ""}
      pageTitle="Attendance devices" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Daily attendance" /> : (
          <>
            <Card>
              <Text variant="subtitle" color="primary">Late cutoff</Text>
              <Text variant="caption" color="muted" style={{ marginVertical: spacing[2] }}>
                Check-ins after this time (school time zone) are marked late and guardians are notified.
              </Text>
              <View style={[layout.row, { gap: spacing[3], alignItems: "flex-end" }]}>
                <View style={{ width: 140 }}><Input label="Cutoff (HH:MM)" value={cutoff} onChangeText={setCutoff} /></View>
                <Button label="Save" variant="primary" size="sm" onPress={saveCutoff} />
              </View>
            </Card>

            <Card>
              <Text variant="subtitle" color="primary">Biometric readers</Text>
              <Text variant="caption" color="muted" style={{ marginVertical: spacing[2] }}>
                Readers send only their own user ID for a scan, signed with the device secret. No fingerprint images or templates reach GMIS.
              </Text>
              {secret ? (
                <View style={{ gap: spacing[1], marginBottom: spacing[3] }}>
                  <Text variant="label" color="primary">Device ID</Text>
                  <Text variant="caption" color="brand" selectable>{secret.device_id}</Text>
                  <Text variant="label" color="primary">Secret (shown once — paste it into the reader bridge)</Text>
                  <Text variant="caption" color="brand" selectable>{secret.secret}</Text>
                  <Text variant="micro" color="muted" selectable>Endpoint: POST …/functions/v1/ingest-biometric-attendance?org={tenant?.slug ?? "your-school"}</Text>
                </View>
              ) : null}
              <View style={{ gap: spacing[3] }}>
                <Input label="Device name" value={dev.name} onChangeText={(v) => setDev({ ...dev, name: v })} placeholder="Main gate reader" />
                <Input label="Location" value={dev.location} onChangeText={(v) => setDev({ ...dev, location: v })} />
                <View style={{ alignSelf: "flex-start" }}><Button label="Register reader" variant="primary" size="sm" loading={busy} onPress={() => register()} /></View>
              </View>
              <View style={{ gap: spacing[3], marginTop: spacing[4] }}>
                {devices.map((d) => (
                  <View key={d.id} style={[layout.rowBetween, { gap: spacing[2] }]}>
                    <View style={{ flex: 1 }}>
                      <Text variant="label" color="primary">{d.name}{d.location ? ` · ${d.location}` : ""}</Text>
                      <Text variant="micro" color="muted">{d.last_seen_at ? `Last scan ${new Date(d.last_seen_at).toLocaleString()}` : "No scans yet"}</Text>
                    </View>
                    <Badge label={d.is_active ? "Active" : "Off"} variant={d.is_active ? "green" : "gray"} size="xs" />
                    <Button label="New secret" variant="ghost" size="sm" onPress={() => register(d.id)} />
                    <Button label={d.is_active ? "Disable" : "Enable"} variant="ghost" size="sm" onPress={() => toggle("biometric_devices", d.id, d.is_active)} />
                  </View>
                ))}
              </View>
            </Card>

            <Card>
              <Text variant="subtitle" color="primary">Enrolled learners</Text>
              <View style={{ gap: spacing[3], marginTop: spacing[3] }}>
                <SelectModal label="Learner" value={enr.studentId} options={students} onChange={(v) => setEnr({ ...enr, studentId: v })} />
                <Input label="Reader user ID" value={enr.ref} onChangeText={(v) => setEnr({ ...enr, ref: v.trim() })} placeholder="e.g. 1042" autoCapitalize="none" />
                <View style={{ alignSelf: "flex-start" }}><Button label="Enrol" variant="primary" size="sm" onPress={enroll} /></View>
              </View>
              <View style={{ gap: spacing[2], marginTop: spacing[4] }}>
                {enrollments.map((e) => (
                  <View key={e.id} style={[layout.rowBetween, { gap: spacing[2] }]}>
                    <Text variant="label" color="primary" style={{ flex: 1 }}>{e.students ? `${e.students.first_name} ${e.students.last_name}` : "—"} · {e.hardware_user_ref}</Text>
                    <Button label={e.is_active ? "Disable" : "Enable"} variant="ghost" size="sm" onPress={() => toggle("biometric_enrollments", e.id, e.is_active)} />
                  </View>
                ))}
              </View>
            </Card>
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
