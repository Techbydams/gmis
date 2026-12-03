/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Stages (Nursery, Primary, JSS…) and their levels/classes, incl. the
// promotion chain (next level) and terminal (graduating) levels.

import { useState } from "react";
import { View, Alert } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, Toggle, EmptyNote, describeDbError } from "./shared";
import type { Stage, Level } from "./types";

const AGE_TIERS = [
  { value: "early_childhood", label: "Early childhood" },
  { value: "child",           label: "Child (primary)" },
  { value: "teen",            label: "Teen (secondary)" },
  { value: "adult",           label: "Adult (tertiary)" },
];

export function StagesLevelsPanel({ db, stages, levels, onChanged, cohortWord }: {
  db: SupabaseClient; stages: Stage[]; levels: Level[]; onChanged: () => void; cohortWord: string;
}) {
  const { showToast } = useToast();
  const [stageForm, setStageForm] = useState<Partial<Stage> | null>(null);
  const [levelForm, setLevelForm] = useState<Partial<Level> | null>(null);
  const [saving, setSaving] = useState(false);

  const saveStage = async () => {
    const f = stageForm!;
    if (!f.name?.trim() || !f.stage_key?.trim()) { showToast({ message: "Name and key are required", variant: "warning" }); return; }
    setSaving(true);
    const payload = {
      name: f.name.trim(),
      stage_key: f.stage_key.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_"),
      short_label: f.short_label?.trim() || null,
      age_tier: f.age_tier || "adult",
      sort_order: Number(f.sort_order) || stages.length + 1,
      is_active: f.is_active ?? true,
    };
    const { error } = f.id
      ? await db.from("education_stages").update(payload).eq("id", f.id)
      : await db.from("education_stages").insert(payload);
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setStageForm(null); onChanged();
  };

  const saveLevel = async () => {
    const f = levelForm!;
    if (!f.stage_id || !f.name?.trim() || !f.level_code?.trim()) {
      showToast({ message: "Stage, name and code are required", variant: "warning" }); return;
    }
    setSaving(true);
    const payload = {
      stage_id: f.stage_id,
      name: f.name.trim(),
      level_code: f.level_code.trim().toUpperCase(),
      sequence_order: Number(f.sequence_order) || 1,
      is_terminal: !!f.is_terminal,
      next_level_id: f.is_terminal ? null : (f.next_level_id || null),
      is_active: f.is_active ?? true,
    };
    const { error } = f.id
      ? await db.from("academic_levels").update(payload).eq("id", f.id)
      : await db.from("academic_levels").insert(payload);
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setLevelForm(null); onChanged();
  };

  const remove = (table: "education_stages" | "academic_levels", id: string, name: string) => {
    Alert.alert("Remove", `Remove "${name}"? Anything linked to it may lose its placement.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove", style: "destructive",
        onPress: async () => {
          const { error } = await db.from(table).delete().eq("id", id);
          if (error) showToast({ message: describeDbError(error), variant: "error" });
          onChanged();
        },
      },
    ]);
  };

  const levelOptions = (exceptId?: string) => [
    { value: "", label: "— None —" },
    ...levels.filter((l) => l.id !== exceptId).map((l) => ({
      value: l.id, label: `${l.name} (${stages.find((s) => s.id === l.stage_id)?.name ?? "?"})`,
    })),
  ];

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader
        title="Stages & levels"
        subtitle={`Stages group your ${cohortWord.toLowerCase()}es (e.g. Primary → Primary 1–6). The "next" link drives promotions.`}
        actionLabel="Stage"
        onAction={() => setStageForm({ age_tier: "child", is_active: true })}
      />

      {stages.length === 0 ? (
        <Card><EmptyNote icon="academic-faculty" text="No stages yet. Add one, or apply a starter template." /></Card>
      ) : stages.map((s) => {
        const own = levels.filter((l) => l.stage_id === s.id).sort((a, b) => a.sequence_order - b.sequence_order);
        return (
          <Card key={s.id}>
            <ListRow
              isLast={false}
              onEdit={() => setStageForm(s)}
              onDelete={() => remove("education_stages", s.id, s.name)}
              right={<Badge label={AGE_TIERS.find((a) => a.value === s.age_tier)?.label ?? s.age_tier} variant="indigo" size="xs" />}
            >
              <Text variant="subtitle" color="primary">{s.name}</Text>
              <Text variant="mono" color="muted">{s.stage_key}{s.is_active ? "" : " · inactive"}</Text>
            </ListRow>

            {own.map((l, i) => (
              <ListRow
                key={l.id}
                isLast={i === own.length - 1}
                onEdit={() => setLevelForm(l)}
                onDelete={() => remove("academic_levels", l.id, l.name)}
                right={l.is_terminal ? <Badge label="Graduating" variant="gold" size="xs" /> : undefined}
              >
                <Text variant="label" color="primary">{l.sequence_order}. {l.name}</Text>
                <Text variant="micro" color="muted">
                  {l.level_code}
                  {l.next_level_id ? ` → ${levels.find((n) => n.id === l.next_level_id)?.name ?? "?"}` : l.is_terminal ? "" : " → (no next level)"}
                </Text>
              </ListRow>
            ))}
            <View style={{ marginTop: spacing[2] }}>
              <Button
                label={`Add ${cohortWord.toLowerCase()}`}
                size="sm"
                variant="ghost"
                iconLeft="action-add"
                onPress={() => setLevelForm({ stage_id: s.id, sequence_order: own.length + 1, is_active: true })}
              />
            </View>
          </Card>
        );
      })}

      <BottomSheet visible={!!stageForm} onClose={() => setStageForm(null)} scrollable>
        {stageForm && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{stageForm.id ? "Edit stage" : "New stage"}</Text>
            <Input label="Name" value={stageForm.name ?? ""} onChangeText={(v) => setStageForm({ ...stageForm, name: v })} placeholder="e.g. Primary School" />
            <Input label="Key" value={stageForm.stage_key ?? ""} onChangeText={(v) => setStageForm({ ...stageForm, stage_key: v })} placeholder="e.g. primary" autoCapitalize="none" hint="Lowercase identifier used by templates and grading defaults" />
            <Input label="Short label" value={stageForm.short_label ?? ""} onChangeText={(v) => setStageForm({ ...stageForm, short_label: v })} placeholder="e.g. PRY" />
            <SelectModal label="Age group" value={stageForm.age_tier ?? "child"} options={AGE_TIERS} onChange={(v) => setStageForm({ ...stageForm, age_tier: v as Stage["age_tier"] })} />
            <Input label="Order" value={String(stageForm.sort_order ?? "")} onChangeText={(v) => setStageForm({ ...stageForm, sort_order: Number(v) || 0 })} keyboardType="number-pad" />
            <Toggle label="Active" value={stageForm.is_active ?? true} onChange={(v) => setStageForm({ ...stageForm, is_active: v })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={saving} onPress={saveStage} />
              <Button label="Cancel" variant="secondary" onPress={() => setStageForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>

      <BottomSheet visible={!!levelForm} onClose={() => setLevelForm(null)} scrollable>
        {levelForm && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{levelForm.id ? `Edit ${cohortWord.toLowerCase()}` : `New ${cohortWord.toLowerCase()}`}</Text>
            <SelectModal label="Stage" value={levelForm.stage_id ?? ""} options={stages.map((s) => ({ value: s.id, label: s.name }))} onChange={(v) => setLevelForm({ ...levelForm, stage_id: v })} />
            <Input label="Name" value={levelForm.name ?? ""} onChangeText={(v) => setLevelForm({ ...levelForm, name: v })} placeholder="e.g. Primary 4" />
            <Input label="Code" value={levelForm.level_code ?? ""} onChangeText={(v) => setLevelForm({ ...levelForm, level_code: v })} placeholder="e.g. P4" autoCapitalize="characters" />
            <Input label="Order within stage" value={String(levelForm.sequence_order ?? "")} onChangeText={(v) => setLevelForm({ ...levelForm, sequence_order: Number(v) || 0 })} keyboardType="number-pad" />
            <Toggle label="Graduating level" hint="Students completing it graduate instead of being promoted" value={!!levelForm.is_terminal} onChange={(v) => setLevelForm({ ...levelForm, is_terminal: v })} />
            {!levelForm.is_terminal && (
              <SelectModal label="Promotes to" value={levelForm.next_level_id ?? ""} options={levelOptions(levelForm.id)} onChange={(v) => setLevelForm({ ...levelForm, next_level_id: v || null })} />
            )}
            <Toggle label="Active" value={levelForm.is_active ?? true} onChange={(v) => setLevelForm({ ...levelForm, is_active: v })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={saving} onPress={saveLevel} />
              <Button label="Cancel" variant="secondary" onPress={() => setLevelForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </View>
  );
}
