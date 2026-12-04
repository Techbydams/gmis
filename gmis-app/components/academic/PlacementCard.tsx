/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Admin: place a learner in an academic year / level / class section via the
// assign_student_enrollment RPC (migration 0006). Renders nothing on tenants
// without the Phase 2 schema.

import { useCallback, useEffect, useMemo, useState } from "react";
import { View, Alert } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { useTerminology } from "@/hooks/useTerminology";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { describeDbError } from "./shared";
import type { Level, Session, ClassSection } from "./types";

interface Enrollment {
  id: string;
  academic_session_id: string;
  level_id: string | null;
  class_section_id: string | null;
  roll_number: string | null;
  enrollment_status: string;
}

export function PlacementCard({ db, studentId, onChanged }: { db: SupabaseClient; studentId: string; onChanged?: () => void }) {
  const { showToast } = useToast();
  const { terms } = useTerminology();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [occupancy, setOccupancy] = useState<Record<string, number>>({});
  const [current, setCurrent] = useState<Enrollment[]>([]);
  const [form, setForm] = useState({ sessionId: "", levelId: "", sectionId: "", roll: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [se, lv, en] = await Promise.all([
      db.from("academic_sessions").select("id, name, start_year, end_year, is_current").order("start_year", { ascending: false }),
      db.from("academic_levels").select("id, stage_id, level_code, name, sequence_order, is_terminal, is_active, next_level_id").eq("is_active", true).order("sequence_order"),
      db.from("student_enrollments").select("id, academic_session_id, level_id, class_section_id, roll_number, enrollment_status").eq("student_id", studentId).eq("is_current", true),
    ]);
    if (lv.error || en.error) { setAvailable(false); return; }
    setAvailable(true);
    const ss = (se.data ?? []) as Session[];
    const ens = (en.data ?? []) as Enrollment[];
    setSessions(ss);
    setLevels((lv.data ?? []) as Level[]);
    setCurrent(ens);
    const cur = ss.find((s) => s.is_current) ?? ss[0];
    const e = ens.find((x) => x.academic_session_id === cur?.id);
    setForm({ sessionId: cur?.id ?? "", levelId: e?.level_id ?? "", sectionId: e?.class_section_id ?? "", roll: e?.roll_number ?? "" });
  }, [db, studentId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!form.sessionId || !form.levelId) { setSections([]); return; }
    Promise.all([
      db.from("class_sections").select("*").eq("academic_session_id", form.sessionId).eq("level_id", form.levelId).eq("is_active", true).order("name"),
      db.from("section_enrollment_counts").select("class_section_id, enrolled"),
    ]).then(([sec, occ]) => {
      setSections((sec.data ?? []) as ClassSection[]);
      const m: Record<string, number> = {};
      for (const r of (occ.data ?? []) as { class_section_id: string; enrolled: number }[]) m[r.class_section_id] = Number(r.enrolled) || 0;
      setOccupancy(m);
    });
  }, [db, form.sessionId, form.levelId]);

  const sectionOptions = useMemo(() => [
    { value: "", label: `— No ${terms.section.toLowerCase()} yet —` },
    ...sections.map((s) => ({
      value: s.id,
      label: `${s.name}${s.capacity ? ` (${occupancy[s.id] ?? 0}/${s.capacity})` : ""}`,
    })),
  ], [sections, occupancy, terms.section]);

  if (available !== true) return null;

  const save = async (overrideCapacity = false) => {
    if (!form.sessionId || !form.levelId) { showToast({ message: `Choose a ${terms.cycle.toLowerCase()} and ${terms.cohort.toLowerCase()}`, variant: "warning" }); return; }
    setSaving(true);
    const { error } = await db.rpc("assign_student_enrollment", {
      p_student_id: studentId,
      p_academic_session_id: form.sessionId,
      p_level_id: form.levelId,
      p_class_section_id: form.sectionId || null,
      p_roll_number: form.roll || null,
      ...(overrideCapacity ? { p_override_capacity: true } : {}),
    });
    setSaving(false);
    if (error?.message?.startsWith("capacity_exceeded")) {
      Alert.alert(`${terms.section} is full`, `${error.message.replace("capacity_exceeded: ", "")}. Place this ${terms.learner.toLowerCase()} anyway?`, [
        { text: "Cancel", style: "cancel" },
        { text: "Place anyway", style: "destructive", onPress: () => save(true) },
      ]);
      return;
    }
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    showToast({ message: "Placement saved", variant: "success" });
    await load();
    onChanged?.();
  };

  const placedHere = current.find((c) => c.academic_session_id === form.sessionId);
  const sessionName = (id: string) => sessions.find((s) => s.id === id)?.name ?? "";

  return (
    <Card>
      <View style={[layout.rowBetween, { marginBottom: spacing[3] }]}>
        <Text variant="subtitle" color="primary">Placement</Text>
        {placedHere ? <Badge label={placedHere.enrollment_status} variant={placedHere.enrollment_status === "active" ? "green" : "amber"} size="xs" /> : <Badge label="Not placed" variant="gray" size="xs" />}
      </View>
      {current.length > 0 && (
        <Text variant="micro" color="muted" style={{ marginBottom: spacing[2] }}>
          {current.map((c) => `${sessionName(c.academic_session_id)}: ${levels.find((l) => l.id === c.level_id)?.name ?? "—"}`).join(" · ")}
        </Text>
      )}
      <View style={{ gap: spacing[3] }}>
        <SelectModal label={terms.cycle} value={form.sessionId} options={sessions.map((s) => ({ value: s.id, label: `${s.name}${s.is_current ? " (current)" : ""}` }))} onChange={(v) => setForm({ ...form, sessionId: v, sectionId: "" })} />
        <SelectModal label={terms.cohort} value={form.levelId} options={levels.map((l) => ({ value: l.id, label: l.name }))} onChange={(v) => setForm({ ...form, levelId: v, sectionId: "" })} />
        <SelectModal label={terms.section} value={form.sectionId} options={sectionOptions} onChange={(v) => setForm({ ...form, sectionId: v })} />
        <Input label="Roll / register number (optional)" value={form.roll} onChangeText={(v) => setForm({ ...form, roll: v })} placeholder="e.g. 07" />
        <View style={{ alignSelf: "flex-start" }}>
          <Button label="Save placement" variant="primary" size="sm" loading={saving} onPress={() => save()} />
        </View>
      </View>
    </Card>
  );
}
