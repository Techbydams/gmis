/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Assessment blueprints: weighted components (CA, tests, exam, observation…).

import { useState } from "react";
import { View, Alert, TouchableOpacity } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, Toggle, EmptyNote, describeDbError } from "@/components/academic/shared";
import type { AssessmentComponent } from "@/lib/grading/engine";
import { BLUEPRINT_PRESETS } from "@/lib/grading/catalog";
import { seedGradingPreset, type BlueprintRow, type ScaleRow } from "@/lib/grading/api";

const COMPONENT_TYPES: { value: AssessmentComponent["component_type"]; label: string }[] = [
  { value: "ca", label: "Continuous assessment" },
  { value: "test", label: "Test / quiz" },
  { value: "assignment", label: "Assignment / homework" },
  { value: "practical", label: "Practical" },
  { value: "observation", label: "Observation" },
  { value: "exam", label: "Examination" },
];

interface CompDraft { code: string; name: string; component_type: AssessmentComponent["component_type"]; weight: string; max_score: string }
interface BpDraft { id?: string; code: string; name: string; scale_id: string; make_default: boolean; components: CompDraft[] }

export function BlueprintsPanel({ db, blueprints, scales, onChanged }: {
  db: SupabaseClient; blueprints: BlueprintRow[]; scales: ScaleRow[]; onChanged: () => void;
}) {
  const { showToast } = useToast();
  const { colors } = useTheme();
  const [draft, setDraft] = useState<BpDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const total = draft ? draft.components.reduce((s, c) => s + (Number(c.weight) || 0), 0) : 0;
  const presetOptions = Object.entries(BLUEPRINT_PRESETS)
    .filter(([code]) => !blueprints.some((b) => b.code === code))
    .map(([code, p]) => ({ value: code, label: p.name }));

  // The scale link is written separately: sending the scale in the same call
  // would also make it the default scale when the structure is marked default.
  const payloadFor = (d: BpDraft) => {
    return {
      blueprint: {
        code: d.code.trim().toLowerCase(), name: d.name.trim(),
        components: d.components.map((c) => ({
          code: c.code.trim().toLowerCase(), name: c.name.trim(), component_type: c.component_type,
          weight: Number(c.weight), max_score: Number(c.max_score),
        })),
      },
      make_default: d.make_default,
    };
  };

  const save = async () => {
    const d = draft!;
    if (!d.name.trim() || !d.code.trim()) { showToast({ message: "Name and code are required", variant: "warning" }); return; }
    if (d.components.length === 0) { showToast({ message: "Add at least one component", variant: "warning" }); return; }
    for (const c of d.components) {
      if (!c.code.trim() || !c.name.trim() || !(Number(c.weight) > 0) || !(Number(c.max_score) > 0)) {
        showToast({ message: "Every component needs a code, name, weight and max score", variant: "warning" }); return;
      }
    }
    if (Math.abs(total - 100) > 0.001) { showToast({ message: `Weights add up to ${total}%, they must total 100%`, variant: "warning" }); return; }
    setSaving(true);
    try {
      await seedGradingPreset(db, payloadFor(d));
      const { error: linkErr } = await db.from("assessment_blueprints")
        .update({ grading_scale_id: d.scale_id || null })
        .eq("code", d.code.trim().toLowerCase());
      if (linkErr) throw linkErr;
      showToast({ message: "Assessment structure saved", variant: "success" });
      setDraft(null); onChanged();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setSaving(false); }
  };

  const addPreset = async (code: string) => {
    const p = BLUEPRINT_PRESETS[code];
    try {
      await seedGradingPreset(db, {
        blueprint: { code, name: p.name, components: p.components.map((c) => ({ code: c.code, name: c.name, component_type: c.component_type, weight: c.weight, max_score: c.max_score })) },
      });
      showToast({ message: `${p.name} added`, variant: "success" });
      onChanged();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
  };

  const remove = (b: BlueprintRow) => {
    if (b.is_default) { showToast({ message: "Make another structure the default first.", variant: "warning" }); return; }
    Alert.alert("Remove", `Remove "${b.name}"? Scores already entered against it are deleted too.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        const { error } = await db.from("assessment_blueprints").delete().eq("id", b.id);
        if (error) showToast({ message: describeDbError(error), variant: "error" });
        onChanged();
      } },
    ]);
  };

  const setComp = (i: number, patch: Partial<CompDraft>) =>
    setDraft((d) => d && ({ ...d, components: d.components.map((c, j) => (j === i ? { ...c, ...patch } : c)) }));

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader
        title="Assessment structures"
        subtitle="What makes up a subject's total, e.g. Homework 10% + Test 20% + Mid-term 20% + Exam 50%."
        actionLabel="Structure"
        onAction={() => setDraft({ code: "", name: "", scale_id: "", make_default: false, components: [] })}
      />
      {presetOptions.length > 0 && (
        <SelectModal label="Add a ready-made structure" placeholder="Choose a preset" value="" options={presetOptions} onChange={addPreset} />
      )}
      {blueprints.length === 0 ? (
        <Card><EmptyNote icon="academic-exam" text="No assessment structures yet." /></Card>
      ) : blueprints.map((b) => (
        <Card key={b.id}>
          <ListRow
            isLast
            onEdit={() => setDraft({
              id: b.id, code: b.code, name: b.name, scale_id: b.grading_scale_id ?? "", make_default: b.is_default,
              components: b.components.map((c) => ({ code: c.code, name: c.name, component_type: c.component_type, weight: String(c.weight), max_score: String(c.max_score) })),
            })}
            onDelete={() => remove(b)}
            right={b.is_default ? <Badge label="Default" variant="gold" size="xs" /> : undefined}
          >
            <Text variant="subtitle" color="primary">{b.name}</Text>
            <Text variant="micro" color="muted">{scales.find((s) => s.id === b.grading_scale_id)?.name ?? "Uses the subject's scale"}</Text>
            <View style={[layout.rowWrap, { gap: spacing[1], marginTop: spacing[2] }]}>
              {b.components.map((c) => <Badge key={c.code} label={`${c.name} ${c.weight}% (/${c.max_score})`} variant={c.component_type === "exam" ? "indigo" : "blue"} size="xs" />)}
            </View>
          </ListRow>
        </Card>
      ))}

      <BottomSheet visible={!!draft} onClose={() => setDraft(null)} scrollable>
        {draft && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{draft.id ? "Edit structure" : "New structure"}</Text>
            <Input label="Name" value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder="e.g. Secondary term" />
            <Input label="Code" value={draft.code} editable={!draft.id} onChangeText={(v) => setDraft({ ...draft, code: v })} placeholder="e.g. secondary_term" autoCapitalize="none" />
            <SelectModal label="Grading scale (optional)" value={draft.scale_id} options={[{ value: "", label: "Use the subject's / stage scale" }, ...scales.map((s) => ({ value: s.id, label: s.name }))]} onChange={(v) => setDraft({ ...draft, scale_id: v })} />
            <Toggle label="School default structure" value={draft.make_default} onChange={(v) => setDraft({ ...draft, make_default: v })} />

            <View style={layout.rowBetween}>
              <Text variant="label" color="primary" weight="bold">Components</Text>
              <Badge label={`${total}% / 100%`} variant={Math.abs(total - 100) < 0.001 ? "green" : "amber"} size="sm" />
            </View>
            {draft.components.map((c, i) => (
              <Card key={i} padding="sm">
                <View style={[layout.row, { gap: spacing[2] }]}>
                  <View style={layout.fill}><Input label="Name" value={c.name} onChangeText={(v) => setComp(i, { name: v, code: c.code || v.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 32) })} placeholder="Class test" /></View>
                  <TouchableOpacity accessibilityLabel="Remove component" onPress={() => setDraft({ ...draft, components: draft.components.filter((_, j) => j !== i) })} style={{ padding: spacing[2] }}>
                    <Icon name="action-delete" size="sm" color={colors.status.error} />
                  </TouchableOpacity>
                </View>
                <View style={[layout.row, { gap: spacing[2] }]}>
                  <View style={layout.fill}><Input label="Code" value={c.code} onChangeText={(v) => setComp(i, { code: v })} autoCapitalize="none" /></View>
                  <View style={layout.fill}><Input label="Weight %" value={c.weight} onChangeText={(v) => setComp(i, { weight: v })} keyboardType="decimal-pad" /></View>
                  <View style={layout.fill}><Input label="Marked out of" value={c.max_score} onChangeText={(v) => setComp(i, { max_score: v })} keyboardType="decimal-pad" /></View>
                </View>
                <SelectModal label="Type" value={c.component_type} options={COMPONENT_TYPES} onChange={(v) => setComp(i, { component_type: v as CompDraft["component_type"] })} />
              </Card>
            ))}
            <View style={{ alignSelf: "flex-start" }}>
              <Button label="Add component" size="sm" variant="ghost" iconLeft="action-add" onPress={() => setDraft({ ...draft, components: [...draft.components, { code: "", name: "", component_type: "test", weight: "", max_score: "" }] })} />
            </View>
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={saving} onPress={save} />
              <Button label="Cancel" variant="secondary" onPress={() => setDraft(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </View>
  );
}
