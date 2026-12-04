/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Morning register for one class (Phase 6, migration 0011).
// Saves through mark_daily_attendance(); late/absent learners' guardians get a notice.

import { useCallback, useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Badge, Button, Card, Text, useToast } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

type Status = "present" | "absent" | "late" | "excused";
const ORDER: Status[] = ["present", "late", "absent", "excused"];
const VARIANT: Record<Status, "green" | "amber" | "red" | "gray"> = { present: "green", late: "amber", absent: "red", excused: "gray" };
const LABEL: Record<Status, string> = { present: "Present", late: "Late", absent: "Absent", excused: "Excused" };

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function DailyRegister({ db, sectionId, roster }: {
  db: SupabaseClient; sectionId: string; roster: { id: string; name: string; identifier: string }[];
}) {
  const { showToast } = useToast();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [day, setDay] = useState(() => new Date());
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [source, setSource] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const date = isoDay(day);
  const today = isoDay(new Date());

  const load = useCallback(async () => {
    const { data, error } = await db.from("attendance_records").select("student_id, status, source")
      .eq("class_section_id", sectionId).eq("class_date", date).eq("attendance_scope", "daily");
    if (error) { setAvailable(false); return; }
    setAvailable(true);
    const m: Record<string, Status> = {}; const s: Record<string, string> = {};
    for (const r of (data ?? []) as any[]) { m[r.student_id] = r.status; s[r.student_id] = r.source; }
    setMarks(m); setSource(s);
  }, [db, sectionId, date]);
  useEffect(() => { load(); }, [load]);

  if (available !== true) return null;

  const cycle = (id: string) => {
    const cur = marks[id];
    const next = cur ? ORDER[(ORDER.indexOf(cur) + 1) % ORDER.length] : "present";
    setMarks({ ...marks, [id]: next });
  };
  const allPresent = () => setMarks(Object.fromEntries(roster.map((r) => [r.id, marks[r.id] ?? "present"])) as Record<string, Status>);
  const shift = (days: number) => { const d = new Date(day); d.setDate(d.getDate() + days); if (isoDay(d) <= today) setDay(d); };

  const save = async () => {
    const rows = roster.filter((r) => marks[r.id]).map((r) => ({ student_id: r.id, status: marks[r.id] }));
    if (!rows.length) { showToast({ message: "Mark at least one learner", variant: "warning" }); return; }
    setSaving(true);
    const { data, error } = await db.rpc("mark_daily_attendance", { p_section_id: sectionId, p_date: date, p_rows: rows });
    setSaving(false);
    if (error) { showToast({ message: error.message, variant: "error" }); return; }
    const n = (data as any)?.notified ?? 0;
    showToast({ message: `Register saved${n ? ` · ${n} guardian notice${n > 1 ? "s" : ""} sent` : ""}`, variant: "success" });
    load();
  };

  const counts = ORDER.map((s) => ({ s, n: roster.filter((r) => marks[r.id] === s).length }));

  return (
    <Card>
      <View style={[layout.rowBetween, { marginBottom: spacing[2] }]}>
        <Text variant="subtitle" color="primary">Daily register</Text>
        <View style={[layout.row, { gap: spacing[2] }]}>
          <Button label="‹" variant="ghost" size="sm" onPress={() => shift(-1)} accessibilityLabel="Previous day" />
          <Text variant="label" color="primary">{date === today ? "Today" : day.toLocaleDateString()}</Text>
          <Button label="›" variant="ghost" size="sm" onPress={() => shift(1)} disabled={date >= today} accessibilityLabel="Next day" />
        </View>
      </View>
      <View style={[layout.row, { flexWrap: "wrap", gap: spacing[2], marginBottom: spacing[3] }]}>
        {counts.map(({ s, n }) => <Badge key={s} label={`${LABEL[s]} ${n}`} variant={VARIANT[s]} size="xs" />)}
      </View>
      <Text variant="micro" color="muted" style={{ marginBottom: spacing[3] }}>Tap a status to change it. Biometric check-ins appear automatically.</Text>
      <View style={{ gap: spacing[2] }}>
        {roster.map((r) => (
          <View key={r.id} style={[layout.rowBetween, { gap: spacing[3] }]}>
            <View style={{ flex: 1 }}>
              <Text variant="label" color="primary">{r.name}</Text>
              {r.identifier ? <Text variant="micro" color="muted">{r.identifier}{source[r.id] === "biometric" ? " · scanned" : ""}</Text> : null}
            </View>
            <Pressable onPress={() => cycle(r.id)} accessibilityRole="button" accessibilityLabel={`${r.name}: ${marks[r.id] ?? "not marked"}`}>
              <Badge label={marks[r.id] ? LABEL[marks[r.id]] : "Not marked"} variant={marks[r.id] ? VARIANT[marks[r.id]] : "gray"} size="sm" />
            </Pressable>
          </View>
        ))}
      </View>
      <View style={[layout.row, { gap: spacing[2], marginTop: spacing[4] }]}>
        <Button label="Mark rest present" variant="ghost" size="sm" onPress={allPresent} />
        <Button label="Save register" variant="primary" size="sm" loading={saving} onPress={save} />
      </View>
    </Card>
  );
}
