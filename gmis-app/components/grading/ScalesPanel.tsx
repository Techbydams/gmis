/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Grading scales + bands, with presets and a live grade preview.

import { useMemo, useState } from "react";
import { View, Alert, TouchableOpacity } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, Toggle, EmptyNote, describeDbError } from "@/components/academic/shared";
import { gradeForScore, type GradeBand, type ScaleType } from "@/lib/grading/engine";
import { SCALE_PRESETS } from "@/lib/grading/catalog";
import { seedGradingPreset, scalePayload, type ScaleRow } from "@/lib/grading/api";

const SCALE_TYPES: { value: ScaleType; label: string }[] = [
  { value: "gpa", label: "GPA (grade points)" },
  { value: "letter", label: "Letter grades (e.g. A1–F9)" },
  { value: "percentage", label: "Percentage" },
  { value: "points", label: "Points (e.g. /20)" },
  { value: "competency", label: "Competency rubric" },
  { value: "pass_fail", label: "Pass / Fail" },
];

interface BandDraft { label: string; min_score: string; max_score: string; grade_point: string; remark: string; is_pass: boolean }
interface ScaleDraft {
  id?: string; code: string; name: string; scale_type: ScaleType; score_max: string; point_max: string;
  pass_mark: string; decimals: string; show_class_rank: boolean; make_default: boolean; bands: BandDraft[];
}

const toDraft = (s: Partial<ScaleRow> & { code: string; name: string }): ScaleDraft => ({
  id: s.id, code: s.code, name: s.name, scale_type: s.scale_type ?? "gpa",
  score_max: String(s.score_max ?? 100), point_max: s.point_max === null || s.point_max === undefined ? "" : String(s.point_max),
  pass_mark: String(s.pass_mark ?? 40), decimals: String(s.decimals ?? 0), show_class_rank: !!s.show_class_rank,
  make_default: !!s.is_default,
  bands: (s.bands ?? []).map((b) => ({
    label: b.label, min_score: String(b.min_score), max_score: String(b.max_score),
    grade_point: b.grade_point === null ? "" : String(b.grade_point), remark: b.remark ?? "", is_pass: b.is_pass,
  })),
});

const num = (v: string): number | null => (v.trim() === "" || Number.isNaN(Number(v)) ? null : Number(v));

export function ScalesPanel({ db, scales, onChanged }: { db: SupabaseClient; scales: ScaleRow[]; onChanged: () => void }) {
  const { showToast } = useToast();
  const { colors } = useTheme();
  const [draft, setDraft] = useState<ScaleDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState("65");

  const presetOptions = Object.entries(SCALE_PRESETS)
    .filter(([code]) => !scales.some((s) => s.code === code))
    .map(([code, p]) => ({ value: code, label: p.name }));

  const draftScale = useMemo(() => {
    if (!draft) return null;
    const bands: GradeBand[] = draft.bands
      .filter((b) => b.label.trim() && num(b.min_score) !== null && num(b.max_score) !== null)
      .map((b) => ({ label: b.label.trim(), min_score: num(b.min_score)!, max_score: num(b.max_score)!, grade_point: num(b.grade_point), remark: b.remark || null, is_pass: b.is_pass }));
    return {
      code: draft.code, name: draft.name, scale_type: draft.scale_type,
      score_max: num(draft.score_max) ?? 100, point_max: num(draft.point_max), pass_mark: num(draft.pass_mark) ?? 0,
      decimals: Math.max(0, Math.min(3, num(draft.decimals) ?? 0)), show_class_rank: draft.show_class_rank, bands,
    };
  }, [draft]);

  const previewResult = draftScale && num(preview) !== null ? gradeForScore(draftScale, num(preview)!) : null;

  const validate = (): string | null => {
    if (!draft || !draftScale) return "Nothing to save";
    if (!draft.name.trim() || !draft.code.trim()) return "Name and code are required";
    if (draftScale.bands.length === 0) return "Add at least one band";
    if (draftScale.pass_mark > draftScale.score_max) return "Pass mark can't exceed the maximum score";
    for (const b of draftScale.bands) {
      if (b.max_score < b.min_score) return `Band ${b.label}: max is below min`;
      if (b.max_score > draftScale.score_max) return `Band ${b.label}: max is above the scale maximum`;
    }
    const labels = new Set(draftScale.bands.map((b) => b.label.toLowerCase()));
    if (labels.size !== draftScale.bands.length) return "Band labels must be unique";
    return null;
  };

  const save = async () => {
    const err = validate();
    if (err) { showToast({ message: err, variant: "warning" }); return; }
    setSaving(true);
    try {
      await seedGradingPreset(db, {
        scale: scalePayload({ ...draftScale!, code: draft!.code.trim().toLowerCase(), name: draft!.name.trim() }),
        make_default: draft!.make_default,
      });
      showToast({ message: "Scale saved. Recompute results of open courses if grades should change.", variant: "success" });
      setDraft(null); onChanged();
    } catch (e: any) {
      showToast({ message: describeDbError(e), variant: "error" });
    } finally { setSaving(false); }
  };

  const addPreset = async (code: string) => {
    const p = SCALE_PRESETS[code];
    try {
      await seedGradingPreset(db, { scale: scalePayload(p), make_default: scales.length === 0 });
      showToast({ message: `${p.name} added`, variant: "success" });
      onChanged();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
  };

  const remove = (s: ScaleRow) => {
    if (s.is_default) { showToast({ message: "Make another scale the default first.", variant: "warning" }); return; }
    Alert.alert("Remove scale", `Remove "${s.name}"? Subjects using it fall back to their stage or school default.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        const { error } = await db.from("grading_scales").delete().eq("id", s.id);
        if (error) showToast({ message: describeDbError(error), variant: "error" });
        onChanged();
      } },
    ]);
  };

  const setBand = (i: number, patch: Partial<BandDraft>) =>
    setDraft((d) => d && ({ ...d, bands: d.bands.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader
        title="Grading scales"
        subtitle="How a total score becomes a grade. Bands match on their minimum score; the highest matching band wins."
        actionLabel="Scale"
        onAction={() => setDraft(toDraft({ code: "", name: "", scale_type: "gpa", bands: [] }))}
      />
      {presetOptions.length > 0 && (
        <SelectModal label="Add a ready-made scale" placeholder="Choose a preset" value="" options={presetOptions} onChange={addPreset} />
      )}

      {scales.length === 0 ? (
        <Card><EmptyNote icon="academic-gpa" text="No scales yet. Add a preset or create your own." /></Card>
      ) : scales.map((s) => (
        <Card key={s.id}>
          <ListRow
            isLast
            onEdit={() => setDraft(toDraft(s))}
            onDelete={() => remove(s)}
            right={s.is_default ? <Badge label="Default" variant="gold" size="xs" /> : undefined}
          >
            <Text variant="subtitle" color="primary">{s.name}</Text>
            <Text variant="micro" color="muted">
              {SCALE_TYPES.find((t) => t.value === s.scale_type)?.label} · out of {s.score_max}
              {s.point_max ? ` · ${s.point_max}-point` : ""} · pass {s.pass_mark}{s.show_class_rank ? " · shows class rank" : ""}
            </Text>
            <View style={[layout.rowWrap, { gap: spacing[1], marginTop: spacing[2] }]}>
              {s.bands.map((b) => (
                <Badge key={b.label} label={`${b.label} ≥${b.min_score}`} variant={b.is_pass ? "blue" : "red"} size="xs" />
              ))}
            </View>
          </ListRow>
        </Card>
      ))}

      <BottomSheet visible={!!draft} onClose={() => setDraft(null)} scrollable>
        {draft && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{draft.id ? "Edit scale" : "New scale"}</Text>
            <Input label="Name" value={draft.name} onChangeText={(v) => setDraft({ ...draft, name: v })} placeholder="e.g. Secondary (WAEC style)" />
            <Input label="Code" value={draft.code} editable={!draft.id} onChangeText={(v) => setDraft({ ...draft, code: v })} placeholder="e.g. secondary_waec" autoCapitalize="none" />
            <SelectModal label="Type" value={draft.scale_type} options={SCALE_TYPES} onChange={(v) => setDraft({ ...draft, scale_type: v as ScaleType })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <View style={layout.fill}><Input label="Out of" value={draft.score_max} onChangeText={(v) => setDraft({ ...draft, score_max: v })} keyboardType="decimal-pad" /></View>
              <View style={layout.fill}><Input label="Pass mark" value={draft.pass_mark} onChangeText={(v) => setDraft({ ...draft, pass_mark: v })} keyboardType="decimal-pad" /></View>
            </View>
            <View style={[layout.row, { gap: spacing[3] }]}>
              <View style={layout.fill}><Input label="Grade point max" value={draft.point_max} onChangeText={(v) => setDraft({ ...draft, point_max: v })} keyboardType="decimal-pad" hint="e.g. 5 or 4; empty if not GPA" /></View>
              <View style={layout.fill}><Input label="Decimals" value={draft.decimals} onChangeText={(v) => setDraft({ ...draft, decimals: v })} keyboardType="number-pad" hint="Rounding of totals (0–3)" /></View>
            </View>
            <Toggle label="Show class position on report cards" hint="Also needs rankings switched on in Defaults" value={draft.show_class_rank} onChange={(v) => setDraft({ ...draft, show_class_rank: v })} />
            <Toggle label="School default scale" value={draft.make_default} onChange={(v) => setDraft({ ...draft, make_default: v })} />

            <Text variant="label" color="primary" weight="bold">Bands</Text>
            {draft.bands.map((b, i) => (
              <Card key={i} padding="sm">
                <View style={[layout.row, { gap: spacing[2] }]}>
                  <View style={layout.fill}><Input label="Label" value={b.label} onChangeText={(v) => setBand(i, { label: v })} placeholder="A1" /></View>
                  <View style={layout.fill}><Input label="Min" value={b.min_score} onChangeText={(v) => setBand(i, { min_score: v })} keyboardType="decimal-pad" /></View>
                  <View style={layout.fill}><Input label="Max" value={b.max_score} onChangeText={(v) => setBand(i, { max_score: v })} keyboardType="decimal-pad" /></View>
                  <View style={layout.fill}><Input label="Points" value={b.grade_point} onChangeText={(v) => setBand(i, { grade_point: v })} keyboardType="decimal-pad" /></View>
                </View>
                <View style={[layout.row, { gap: spacing[2] }]}>
                  <View style={layout.fill}><Input label="Remark" value={b.remark} onChangeText={(v) => setBand(i, { remark: v })} placeholder="e.g. Excellent" /></View>
                  <TouchableOpacity accessibilityLabel="Remove band" onPress={() => setDraft({ ...draft, bands: draft.bands.filter((_, j) => j !== i) })} style={{ padding: spacing[2] }}>
                    <Icon name="action-delete" size="sm" color={colors.status.error} />
                  </TouchableOpacity>
                </View>
                <Toggle label="Counts as a pass" value={b.is_pass} onChange={(v) => setBand(i, { is_pass: v })} />
              </Card>
            ))}
            <View style={{ alignSelf: "flex-start" }}>
              <Button label="Add band" size="sm" variant="ghost" iconLeft="action-add" onPress={() => setDraft({ ...draft, bands: [...draft.bands, { label: "", min_score: "", max_score: "", grade_point: "", remark: "", is_pass: true }] })} />
            </View>

            <Card variant="info" padding="sm">
              <View style={[layout.row, { gap: spacing[3] }]}>
                <View style={{ width: 120 }}><Input label="Try a score" value={preview} onChangeText={setPreview} keyboardType="decimal-pad" /></View>
                <View style={layout.fill}>
                  {previewResult ? (
                    <>
                      <Text variant="subtitle" color="primary">{previewResult.label}{previewResult.grade_point !== null ? ` · ${previewResult.grade_point}` : ""}</Text>
                      <Text variant="micro" color="muted">{previewResult.is_pass ? "Pass" : "Fail"}{previewResult.remark ? ` · ${previewResult.remark}` : ""}</Text>
                    </>
                  ) : <Text variant="caption" color="muted">Enter a score to preview</Text>}
                </View>
              </View>
            </Card>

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
