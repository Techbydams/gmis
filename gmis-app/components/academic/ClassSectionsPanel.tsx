/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Class sections / arms per academic year: capacity, class teacher, next-year
// section, live occupancy, and one-tap "assign this class's subjects".

import { useEffect, useState, useCallback } from "react";
import { View, Alert } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, Toggle, EmptyNote, describeDbError } from "./shared";
import type { Stage, Level, Session, ClassSection, TeacherLite } from "./types";

export function ClassSectionsPanel({ db, stages, levels, sessions, teachers, terms }: {
  db: SupabaseClient; stages: Stage[]; levels: Level[]; sessions: Session[]; teachers: TeacherLite[];
  terms: { cohort: string; section: string; sectionPlural: string; educator: string; unitPlural: string; cycle: string };
}) {
  const { showToast } = useToast();
  const [sessionId, setSessionId] = useState<string>(sessions.find((s) => s.is_current)?.id ?? sessions[0]?.id ?? "");
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [occupancy, setOccupancy] = useState<Record<string, number>>({});
  const [form, setForm] = useState<Partial<ClassSection> | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionId && sessions.length) setSessionId(sessions.find((s) => s.is_current)?.id ?? sessions[0].id);
  }, [sessions, sessionId]);

  const load = useCallback(async () => {
    if (!sessionId) { setSections([]); return; }
    const [secRes, occRes] = await Promise.all([
      db.from("class_sections").select("*").eq("academic_session_id", sessionId).order("name"),
      db.from("section_enrollment_counts").select("class_section_id, enrolled"),
    ]);
    if (secRes.error) showToast({ message: describeDbError(secRes.error), variant: "error" });
    setSections((secRes.data ?? []) as ClassSection[]);
    const occ: Record<string, number> = {};
    for (const r of (occRes.data ?? []) as { class_section_id: string; enrolled: number }[]) occ[r.class_section_id] = Number(r.enrolled) || 0;
    setOccupancy(occ);
  }, [db, sessionId, showToast]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const f = form!;
    if (!f.level_id || !f.section_code?.trim() || !f.name?.trim()) {
      showToast({ message: `${terms.cohort}, arm code and name are required`, variant: "warning" }); return;
    }
    const capacity = f.capacity ? Number(f.capacity) : null;
    if (capacity !== null && (!Number.isInteger(capacity) || capacity <= 0)) {
      showToast({ message: "Capacity must be a whole number above 0", variant: "warning" }); return;
    }
    setSaving(true);
    const payload = {
      academic_session_id: sessionId,
      level_id: f.level_id,
      stage_id: levels.find((l) => l.id === f.level_id)?.stage_id ?? null,
      section_code: f.section_code.trim().toUpperCase(),
      name: f.name.trim(),
      capacity,
      homeroom_teacher_id: f.homeroom_teacher_id || null,
      room_label: f.room_label?.trim() || null,
      next_class_section_id: f.next_class_section_id || null,
      is_active: f.is_active ?? true,
    };
    const { error } = f.id
      ? await db.from("class_sections").update(payload).eq("id", f.id)
      : await db.from("class_sections").insert(payload);
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setForm(null); load();
  };

  const remove = (s: ClassSection) => {
    Alert.alert("Remove", `Remove ${s.name}? Students placed in it will become unassigned.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove", style: "destructive",
        onPress: async () => {
          const { error } = await db.from("class_sections").delete().eq("id", s.id);
          if (error) showToast({ message: describeDbError(error), variant: "error" });
          load();
        },
      },
    ]);
  };

  const assignUnits = async (s: ClassSection) => {
    setBusyId(s.id);
    const { data, error } = await db.rpc("bulk_assign_cohort_units", { p_section_id: s.id });
    setBusyId(null);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    const n = (data as { enrolled_count?: number } | null)?.enrolled_count ?? null;
    showToast({ message: n !== null ? `${terms.unitPlural} assigned (${n} registrations)` : `${terms.unitPlural} assigned`, variant: "success" });
  };

  const levelName = (id: string) => levels.find((l) => l.id === id)?.name ?? "—";
  const teacherName = (id: string | null) => (id ? teachers.find((t) => t.id === id)?.full_name ?? "—" : null);

  const grouped = [...levels]
    .sort((a, b) => {
      const sa = stages.find((s) => s.id === a.stage_id)?.sort_order ?? 0;
      const sb = stages.find((s) => s.id === b.stage_id)?.sort_order ?? 0;
      return sa - sb || a.sequence_order - b.sequence_order;
    })
    .map((l) => ({ level: l, items: sections.filter((s) => s.level_id === l.id) }))
    .filter((g) => g.items.length > 0);

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader
        title={`${terms.cohort}es & ${terms.sectionPlural.toLowerCase()}`}
        subtitle={`Each ${terms.section.toLowerCase()} belongs to a ${terms.cycle.toLowerCase()} and has its own roster, ${terms.educator.toLowerCase()} and capacity.`}
        actionLabel={terms.section}
        onAction={sessionId ? () => setForm({ is_active: true }) : undefined}
      />

      <SelectModal
        label={terms.cycle}
        value={sessionId}
        options={sessions.map((s) => ({ value: s.id, label: `${s.name}${s.is_current ? " (current)" : ""}` }))}
        onChange={setSessionId}
        placeholder={sessions.length ? "Select" : "Create an academic year first"}
      />

      {grouped.length === 0 ? (
        <Card><EmptyNote icon="nav-students" text={`No ${terms.sectionPlural.toLowerCase()} in this ${terms.cycle.toLowerCase()} yet.`} /></Card>
      ) : grouped.map(({ level, items }) => (
        <Card key={level.id}>
          <Text variant="subtitle" color="primary" style={{ marginBottom: spacing[1] }}>{level.name}</Text>
          {items.map((s, i) => {
            const used = occupancy[s.id] ?? 0;
            const full = s.capacity !== null && used >= s.capacity;
            return (
              <ListRow
                key={s.id}
                isLast={i === items.length - 1}
                onEdit={() => setForm(s)}
                onDelete={() => remove(s)}
                right={<Badge label={s.capacity ? `${used}/${s.capacity}` : `${used}`} variant={full ? "red" : "green"} size="xs" />}
              >
                <Text variant="label" color="primary">{s.name} <Text variant="mono" color="muted">{s.section_code}</Text></Text>
                <Text variant="micro" color="muted">
                  {teacherName(s.homeroom_teacher_id) ? `${terms.educator}: ${teacherName(s.homeroom_teacher_id)}` : `No ${terms.educator.toLowerCase()} assigned`}
                  {s.room_label ? ` · ${s.room_label}` : ""}
                </Text>
                <View style={{ marginTop: spacing[1], alignSelf: "flex-start" }}>
                  <Button
                    label={`Assign ${terms.unitPlural.toLowerCase()}`}
                    size="xs"
                    variant="ghost"
                    iconLeft="academic-course"
                    loading={busyId === s.id}
                    onPress={() => assignUnits(s)}
                  />
                </View>
              </ListRow>
            );
          })}
        </Card>
      ))}

      <BottomSheet visible={!!form} onClose={() => setForm(null)} scrollable>
        {form && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{form.id ? `Edit ${terms.section.toLowerCase()}` : `New ${terms.section.toLowerCase()}`}</Text>
            <SelectModal label={terms.cohort} value={form.level_id ?? ""} options={levels.map((l) => ({ value: l.id, label: l.name }))} onChange={(v) => setForm({ ...form, level_id: v, name: form.name || `${levelName(v)}${form.section_code ? form.section_code : ""}` })} />
            <Input label="Arm code" value={form.section_code ?? ""} onChangeText={(v) => setForm({ ...form, section_code: v })} placeholder="e.g. A or GOLD" autoCapitalize="characters" />
            <Input label="Display name" value={form.name ?? ""} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="e.g. Primary 4A" />
            <Input label="Capacity" value={form.capacity ? String(form.capacity) : ""} onChangeText={(v) => setForm({ ...form, capacity: v ? Number(v) : null })} keyboardType="number-pad" placeholder="Leave empty for no limit" />
            <SelectModal label={`Class ${terms.educator.toLowerCase()}`} value={form.homeroom_teacher_id ?? ""} options={[{ value: "", label: "— None —" }, ...teachers.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.full_name }))]} onChange={(v) => setForm({ ...form, homeroom_teacher_id: v || null })} />
            <Input label="Room" value={form.room_label ?? ""} onChangeText={(v) => setForm({ ...form, room_label: v })} placeholder="e.g. Block B, Room 4" />
            <Toggle label="Active" value={form.is_active ?? true} onChange={(v) => setForm({ ...form, is_active: v })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={saving} onPress={save} />
              <Button label="Cancel" variant="secondary" onPress={() => setForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </View>
  );
}
