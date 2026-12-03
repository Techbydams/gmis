/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Subjects / learning units scoped to a stage or level (Phase 2 `courses`
// columns). Tertiary courses with credit units stay in Academic Setup.

import { useMemo, useState } from "react";
import { View, Alert } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, Toggle, EmptyNote, describeDbError } from "./shared";
import type { Stage, Level, LearningUnit, TeacherLite } from "./types";

const UNIT_TYPES = [
  { value: "subject",    label: "Subject" },
  { value: "course",     label: "Course" },
  { value: "module",     label: "Module" },
  { value: "competency", label: "Competency / learning area" },
  { value: "workshop",   label: "Workshop / practical" },
];

export function LearningUnitsPanel({ db, stages, levels, units, teachers, onChanged, terms }: {
  db: SupabaseClient; stages: Stage[]; levels: Level[]; units: LearningUnit[]; teachers: TeacherLite[];
  onChanged: () => void; terms: { unit: string; unitPlural: string; educator: string; cohort: string };
}) {
  const { showToast } = useToast();
  const [stageFilter, setStageFilter] = useState("");
  const [form, setForm] = useState<Partial<LearningUnit> | null>(null);
  const [saving, setSaving] = useState(false);

  const visible = useMemo(
    () => units.filter((u) => (u.stage_id || u.level_id) && (!stageFilter || u.stage_id === stageFilter)),
    [units, stageFilter],
  );

  const save = async () => {
    const f = form!;
    if (!f.course_code?.trim() || !f.course_name?.trim() || !f.stage_id) {
      showToast({ message: `Code, name and stage are required`, variant: "warning" }); return;
    }
    setSaving(true);
    const payload = {
      course_code: f.course_code.trim().toUpperCase(),
      course_name: f.course_name.trim(),
      unit_type: f.unit_type || "subject",
      enrollment_mode: f.enrollment_mode || "cohort_assigned",
      stage_id: f.stage_id,
      level_id: f.level_id || null,
      credit_units: f.credit_units ? Number(f.credit_units) : 0,
      is_compulsory: f.is_compulsory ?? true,
      lecturer_id: f.lecturer_id || null,
      is_active: f.is_active ?? true,
    };
    const { error } = f.id
      ? await db.from("courses").update(payload).eq("id", f.id)
      : await db.from("courses").insert(payload);
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setForm(null); onChanged();
  };

  const remove = (u: LearningUnit) => {
    Alert.alert("Remove", `Remove ${u.course_name}? Registrations and results for it will be removed too.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove", style: "destructive",
        onPress: async () => {
          const { error } = await db.from("courses").delete().eq("id", u.id);
          if (error) showToast({ message: describeDbError(error), variant: "error" });
          onChanged();
        },
      },
    ]);
  };

  const scopeLabel = (u: LearningUnit) =>
    u.level_id ? levels.find((l) => l.id === u.level_id)?.name ?? "—"
               : `All of ${stages.find((s) => s.id === u.stage_id)?.name ?? "—"}`;

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader
        title={terms.unitPlural}
        subtitle={`${terms.unitPlural} offered per stage or ${terms.cohort.toLowerCase()}. "Whole class" ${terms.unitPlural.toLowerCase()} are assigned automatically to every ${terms.cohort.toLowerCase()} roster.`}
        actionLabel={terms.unit}
        onAction={() => setForm({ unit_type: "subject", enrollment_mode: "cohort_assigned", is_compulsory: true, is_active: true, stage_id: stageFilter || stages[0]?.id })}
      />
      <SelectModal
        label="Stage"
        value={stageFilter}
        options={[{ value: "", label: "All stages" }, ...stages.map((s) => ({ value: s.id, label: s.name }))]}
        onChange={setStageFilter}
      />
      <Card>
        {visible.length === 0 ? (
          <EmptyNote icon="academic-course" text={`No ${terms.unitPlural.toLowerCase()} for this stage yet.`} />
        ) : visible.map((u, i) => (
          <ListRow
            key={u.id}
            isLast={i === visible.length - 1}
            onEdit={() => setForm(u)}
            onDelete={() => remove(u)}
            right={<Badge label={u.enrollment_mode === "self_registration" ? "Elective" : "Whole class"} variant={u.enrollment_mode === "self_registration" ? "indigo" : "brand"} size="xs" />}
          >
            <Text variant="label" color="primary">{u.course_name} <Text variant="mono" color="muted">{u.course_code}</Text></Text>
            <Text variant="micro" color="muted">
              {scopeLabel(u)}
              {u.lecturer_id ? ` · ${teachers.find((t) => t.id === u.lecturer_id)?.full_name ?? ""}` : ""}
              {u.is_compulsory === false ? " · optional" : ""}
            </Text>
          </ListRow>
        ))}
      </Card>

      <BottomSheet visible={!!form} onClose={() => setForm(null)} scrollable>
        {form && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{form.id ? `Edit ${terms.unit.toLowerCase()}` : `New ${terms.unit.toLowerCase()}`}</Text>
            <Input label="Name" value={form.course_name ?? ""} onChangeText={(v) => setForm({ ...form, course_name: v })} placeholder="e.g. Mathematics" />
            <Input label="Code" value={form.course_code ?? ""} onChangeText={(v) => setForm({ ...form, course_code: v })} placeholder="e.g. MTH-P4" autoCapitalize="characters" hint="Must be unique across the school" />
            <SelectModal label="Type" value={form.unit_type ?? "subject"} options={UNIT_TYPES} onChange={(v) => setForm({ ...form, unit_type: v })} />
            <SelectModal label="Stage" value={form.stage_id ?? ""} options={stages.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => setForm({ ...form, stage_id: v, level_id: null })} />
            <SelectModal
              label={terms.cohort}
              value={form.level_id ?? ""}
              options={[{ value: "", label: "All in this stage" }, ...levels.filter((l) => l.stage_id === form.stage_id).map((l) => ({ value: l.id, label: l.name }))]}
              onChange={(v) => setForm({ ...form, level_id: v || null })}
            />
            <SelectModal
              label="How students get it"
              value={form.enrollment_mode ?? "cohort_assigned"}
              options={[
                { value: "cohort_assigned", label: `Whole ${terms.cohort.toLowerCase()} (assigned automatically)` },
                { value: "self_registration", label: "Students choose / register" },
              ]}
              onChange={(v) => setForm({ ...form, enrollment_mode: v })}
            />
            <SelectModal label={terms.educator} value={form.lecturer_id ?? ""} options={[{ value: "", label: "— None —" }, ...teachers.filter((t) => t.is_active).map((t) => ({ value: t.id, label: t.full_name }))]} onChange={(v) => setForm({ ...form, lecturer_id: v || null })} />
            <Input label="Credit units (optional)" value={form.credit_units ? String(form.credit_units) : ""} onChangeText={(v) => setForm({ ...form, credit_units: v ? Number(v) : 0 })} keyboardType="number-pad" hint="Leave empty for primary/secondary subjects" />
            <Toggle label="Compulsory" value={form.is_compulsory ?? true} onChange={(v) => setForm({ ...form, is_compulsory: v })} />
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
