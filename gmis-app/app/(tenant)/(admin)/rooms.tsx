/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/rooms — rooms used by the timetable conflict checks.

import { useCallback, useEffect, useState } from "react";
import { ScrollView, View, Alert } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Card, Text, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, Toggle, EmptyNote, describeDbError } from "@/components/academic/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { PremiumSkeleton } from "@/components/premium/Kit";

const TYPES = ["classroom", "laboratory", "hall", "library", "workshop", "sports", "other"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }));
interface Room { id: string; code: string; name: string; building: string | null; capacity: number | null; room_type: string; is_active: boolean }

export default function AdminRooms() {
  const router = useRouter();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [form, setForm] = useState<Partial<Room> | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    const { data, error } = await db.from("rooms").select("*").order("code");
    if (error && (error.code === "42P01" || error.code === "PGRST205")) { setMissing(true); setRooms([]); return; }
    setRooms((data ?? []) as Room[]);
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!db || !form) return;
    if (!form.code?.trim() || !form.name?.trim()) { showToast({ message: "Code and name are required", variant: "warning" }); return; }
    const cap = form.capacity ? Number(form.capacity) : null;
    if (cap !== null && (!Number.isInteger(cap) || cap <= 0)) { showToast({ message: "Capacity must be a whole number above 0", variant: "warning" }); return; }
    setSaving(true);
    const payload = { code: form.code.trim().toUpperCase(), name: form.name.trim(), building: form.building?.trim() || null, capacity: cap, room_type: form.room_type || "classroom", is_active: form.is_active ?? true };
    const { error } = form.id ? await db.from("rooms").update(payload).eq("id", form.id) : await db.from("rooms").insert(payload);
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setForm(null); load();
  };

  return (
    <AppShell role="admin" user={{ name: "Admin", role: "admin" }} schoolName={tenant?.name || ""} pageTitle="Rooms" showBack onBack={() => router.back()}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {rooms === null ? <PremiumSkeleton /> : missing ? <UpgradeNotice feature="Rooms" /> : (
          <>
            <PanelHeader title="Rooms" subtitle="Rooms on the timetable can't be double-booked." actionLabel="Room" onAction={() => setForm({ room_type: "classroom", is_active: true })} />
            <Card>
              {rooms.length === 0 ? <EmptyNote icon="nav-timetable" text="No rooms yet." /> : rooms.map((r, i) => (
                <ListRow key={r.id} isLast={i === rooms.length - 1} onEdit={() => setForm(r)}
                  onDelete={() => Alert.alert("Remove room", `Remove ${r.code}? Timetable slots keep their time but lose the room.`, [
                    { text: "Cancel", style: "cancel" },
                    { text: "Remove", style: "destructive", onPress: async () => { const { error } = await db!.from("rooms").delete().eq("id", r.id); if (error) showToast({ message: describeDbError(error), variant: "error" }); load(); } },
                  ])}
                  right={<Badge label={r.is_active ? r.room_type : "inactive"} variant={r.is_active ? "blue" : "gray"} size="xs" />}>
                  <Text variant="label" color="primary">{r.code} · {r.name}</Text>
                  <Text variant="micro" color="muted">{[r.building, r.capacity ? `${r.capacity} seats` : null].filter(Boolean).join(" · ") || "—"}</Text>
                </ListRow>
              ))}
            </Card>
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
      <BottomSheet visible={!!form} onClose={() => setForm(null)} scrollable>
        {form && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{form.id ? "Edit room" : "New room"}</Text>
            <Input label="Code" value={form.code ?? ""} onChangeText={(v) => setForm({ ...form, code: v })} placeholder="e.g. LAB-2" autoCapitalize="characters" />
            <Input label="Name" value={form.name ?? ""} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="e.g. Chemistry Lab" />
            <Input label="Building" value={form.building ?? ""} onChangeText={(v) => setForm({ ...form, building: v })} />
            <Input label="Capacity" value={form.capacity ? String(form.capacity) : ""} onChangeText={(v) => setForm({ ...form, capacity: v ? Number(v) : null })} keyboardType="number-pad" />
            <SelectModal label="Type" value={form.room_type ?? "classroom"} options={TYPES} onChange={(v) => setForm({ ...form, room_type: v })} />
            <Toggle label="Active" value={form.is_active ?? true} onChange={(v) => setForm({ ...form, is_active: v })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={saving} onPress={save} />
              <Button label="Cancel" variant="secondary" onPress={() => setForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </AppShell>
  );
}
