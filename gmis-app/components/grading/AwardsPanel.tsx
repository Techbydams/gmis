/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Distinctions / honours (award classes) per grading scale.
// "cumulative" = on CGPA (degree classes); "period" = on a term's average.

import { useEffect, useState } from "react";
import { View, TouchableOpacity } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Button, Input, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { Icon } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, EmptyNote, describeDbError } from "@/components/academic/shared";
import { AWARD_PRESETS } from "@/lib/grading/catalog";
import { seedGradingPreset, scalePayload, type AwardRow, type ScaleRow } from "@/lib/grading/api";

interface AwardDraft { label: string; applies_to: "cumulative" | "period"; min_value: string; max_value: string }

const PRESET_LABELS: Record<string, string> = {
  ng_degree_classes: "Degree classes (First Class … Pass, on CGPA)",
  k12_distinction: "Distinction / Credit / Pass (on term average %)",
  fr_mentions: "Mentions & tableau d'honneur (sur 20)",
};

export function AwardsPanel({ db, scales, awards, onChanged }: {
  db: SupabaseClient; scales: ScaleRow[]; awards: AwardRow[]; onChanged: () => void;
}) {
  const { showToast } = useToast();
  const { colors } = useTheme();
  const [scaleId, setScaleId] = useState(scales.find((s) => s.is_default)?.id ?? scales[0]?.id ?? "");
  const [rows, setRows] = useState<AwardDraft[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setRows(awards.filter((a) => a.scale_id === scaleId).map((a) => ({
      label: a.label, applies_to: a.applies_to, min_value: String(a.min_value), max_value: String(a.max_value),
    })));
  }, [awards, scaleId]);

  const scale = scales.find((s) => s.id === scaleId);

  const save = async (list: AwardDraft[]) => {
    if (!scale) return;
    for (const r of list) {
      const lo = Number(r.min_value), hi = Number(r.max_value);
      if (!r.label.trim() || Number.isNaN(lo) || Number.isNaN(hi) || hi < lo) {
        showToast({ message: "Each distinction needs a label and a valid range", variant: "warning" }); return;
      }
    }
    setSaving(true);
    try {
      await seedGradingPreset(db, {
        scale: scalePayload(scale, false),
        awards: list.map((r) => ({ label: r.label.trim(), applies_to: r.applies_to, min_value: Number(r.min_value), max_value: Number(r.max_value) })),
      });
      showToast({ message: "Distinctions saved", variant: "success" });
      onChanged();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setSaving(false); }
  };

  const applyPreset = (key: string) => {
    const list = (AWARD_PRESETS[key] ?? []).map((a) => ({ label: a.label, applies_to: a.applies_to, min_value: String(a.min_value), max_value: String(a.max_value) }));
    setRows(list);
  };

  const setRow = (i: number, patch: Partial<AwardDraft>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader title="Distinctions & honours" subtitle="Shown on report cards and transcripts, e.g. First Class, Distinction, Tableau d'honneur." />
      {scales.length === 0 ? (
        <Card><EmptyNote icon="content-trophy" text="Create a grading scale first." /></Card>
      ) : (
        <>
          <SelectModal label="Grading scale" value={scaleId} options={scales.map((s) => ({ value: s.id, label: s.name }))} onChange={setScaleId} />
          <SelectModal label="Start from a preset" placeholder="Choose a preset (replaces the list below)" value="" options={Object.keys(AWARD_PRESETS).map((k) => ({ value: k, label: PRESET_LABELS[k] ?? k }))} onChange={applyPreset} />
          <Card>
            {rows.length === 0 ? <EmptyNote icon="content-trophy" text="No distinctions for this scale." /> : rows.map((r, i) => (
              <View key={i} style={{ marginBottom: spacing[3] }}>
                <View style={[layout.row, { gap: spacing[2] }]}>
                  <View style={layout.fill}><Input label="Label" value={r.label} onChangeText={(v) => setRow(i, { label: v })} placeholder="Distinction" /></View>
                  <TouchableOpacity accessibilityLabel="Remove" onPress={() => setRows(rows.filter((_, j) => j !== i))} style={{ padding: spacing[2] }}>
                    <Icon name="action-delete" size="sm" color={colors.status.error} />
                  </TouchableOpacity>
                </View>
                <View style={[layout.row, { gap: spacing[2] }]}>
                  <View style={layout.fill}>
                    <SelectModal label="Based on" value={r.applies_to} options={[{ value: "cumulative", label: "CGPA (whole programme)" }, { value: "period", label: "Term / semester average" }]} onChange={(v) => setRow(i, { applies_to: v as AwardDraft["applies_to"] })} />
                  </View>
                  <View style={layout.fill}><Input label="From" value={r.min_value} onChangeText={(v) => setRow(i, { min_value: v })} keyboardType="decimal-pad" /></View>
                  <View style={layout.fill}><Input label="To" value={r.max_value} onChangeText={(v) => setRow(i, { max_value: v })} keyboardType="decimal-pad" /></View>
                </View>
              </View>
            ))}
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Add" size="sm" variant="ghost" iconLeft="action-add" onPress={() => setRows([...rows, { label: "", applies_to: "period", min_value: "", max_value: "" }])} />
              <Button label="Save distinctions" size="sm" variant="primary" loading={saving} onPress={() => save(rows)} />
            </View>
          </Card>
        </>
      )}
    </View>
  );
}
