/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Which scale/structure each stage uses, and the institution-wide rankings switch.
// Resolution for a subject: subject override → stage default → school default.

import { useEffect, useState } from "react";
import { View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { PanelHeader, Toggle, EmptyNote, describeDbError } from "@/components/academic/shared";
import type { BlueprintRow, ScaleRow } from "@/lib/grading/api";

interface StageRow { id: string; name: string; default_grading_scale_id: string | null; default_blueprint_id: string | null }

export function DefaultsPanel({ db, scales, blueprints, rankings, onChanged }: {
  db: SupabaseClient; scales: ScaleRow[]; blueprints: BlueprintRow[]; rankings: boolean; onChanged: () => void;
}) {
  const { showToast } = useToast();
  const [stages, setStages] = useState<StageRow[]>([]);
  const [ranks, setRanks] = useState(rankings);

  useEffect(() => { setRanks(rankings); }, [rankings]);
  useEffect(() => {
    db.from("education_stages").select("id, name, default_grading_scale_id, default_blueprint_id").eq("is_active", true).order("sort_order")
      .then(({ data }) => setStages((data ?? []) as StageRow[]));
  }, [db, scales, blueprints]);

  const updateStage = async (id: string, patch: Partial<StageRow>) => {
    const { error } = await db.from("education_stages").update(patch).eq("id", id);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setStages((ss) => ss.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const toggleRankings = async (v: boolean) => {
    setRanks(v);
    const { error } = await db.rpc("set_enable_rankings", { p_enabled: v });
    if (error) { setRanks(!v); showToast({ message: describeDbError(error), variant: "error" }); return; }
    onChanged();
  };

  const scaleOpts = [{ value: "", label: "School default" }, ...scales.map((s) => ({ value: s.id, label: s.name }))];
  const bpOpts = [{ value: "", label: "School default" }, ...blueprints.map((b) => ({ value: b.id, label: b.name }))];

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader title="Defaults" subtitle="A subject uses its own setting if set, otherwise its stage's, otherwise the school default." />
      <Card>
        <Toggle
          label="Show class positions"
          hint="Off by default. When on, positions appear only for scales that also have 'show class position' enabled."
          value={ranks}
          onChange={toggleRankings}
        />
      </Card>
      {stages.length === 0 ? (
        <Card><EmptyNote icon="academic-faculty" text="No stages yet — the school default applies everywhere." /></Card>
      ) : stages.map((st) => (
        <Card key={st.id}>
          <Text variant="subtitle" color="primary" style={{ marginBottom: spacing[2] }}>{st.name}</Text>
          <View style={{ gap: spacing[3] }}>
            <SelectModal label="Grading scale" value={st.default_grading_scale_id ?? ""} options={scaleOpts} onChange={(v) => updateStage(st.id, { default_grading_scale_id: v || null })} />
            <SelectModal label="Assessment structure" value={st.default_blueprint_id ?? ""} options={bpOpts} onChange={(v) => updateStage(st.id, { default_blueprint_id: v || null })} />
          </View>
        </Card>
      ))}
    </View>
  );
}
