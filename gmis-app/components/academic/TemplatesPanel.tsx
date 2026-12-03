/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Apply a platform starter template (stages, levels, terms, grading, locale)
// through the tenant RPC instantiate_academic_template. Idempotent upserts.

import { useEffect, useState } from "react";
import { View, Alert } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Text, Card, Badge, Button, Input, useToast, Spinner } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, EmptyNote, describeDbError } from "./shared";
import { buildTemplatePayload, buildTemplateGradingPayload, fetchStarterTemplates } from "@/lib/academicTemplates";
import type { AcademicStructureTemplate } from "@/lib/phase1/types";

export function TemplatesPanel({ db, onApplied, category }: {
  db: SupabaseClient; onApplied: () => void; category: string | null;
}) {
  const { showToast } = useToast();
  const [templates, setTemplates] = useState<AcademicStructureTemplate[] | null>(null);
  const [applying, setApplying] = useState<string | null>(null);
  const year = new Date().getFullYear();
  const [sessionName, setSessionName] = useState(`${year}/${year + 1}`);

  useEffect(() => {
    fetchStarterTemplates()
      .then(setTemplates)
      .catch((e) => { setTemplates([]); showToast({ message: describeDbError(e), variant: "error" }); });
  }, [showToast]);

  const apply = (t: AcademicStructureTemplate) => {
    const m = /^(\d{4})\D+(\d{4})$/.exec(sessionName.trim());
    if (!m) { showToast({ message: "Academic year must look like 2026/2027", variant: "warning" }); return; }
    Alert.alert(
      "Apply template",
      `Apply "${t.name}"? It adds stages, levels, terms and grading for ${sessionName} and sets it as the current year. Existing items with the same codes are updated, nothing is deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Apply",
          onPress: async () => {
            setApplying(t.key);
            const payload = buildTemplatePayload(t, {
              sessionName: sessionName.trim(), startYear: Number(m[1]), endYear: Number(m[2]),
              category: category ?? undefined,
            });
            const { error } = await db.rpc("instantiate_academic_template", { p_payload: payload });
            setApplying(null);
            if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
            // Grading engine schools: also install the template's scale + assessment structure.
            const grading = buildTemplateGradingPayload(t);
            if (grading) {
              const { error: gErr } = await db.rpc("seed_grading_preset", { p_payload: grading });
              if (gErr && gErr.code !== "PGRST202" && gErr.code !== "42883") {
                showToast({ message: `Structure applied, but grading setup failed: ${describeDbError(gErr)}`, variant: "warning" });
              }
            }
            showToast({ message: `${t.name} applied`, variant: "success" });
            onApplied();
          },
        },
      ],
    );
  };

  return (
    <View style={{ gap: spacing[4] }}>
      <PanelHeader title="Starter templates" subtitle="Set up a whole school structure in one step, then adjust anything you need." />
      <Input label="Academic year to create" value={sessionName} onChangeText={setSessionName} placeholder="2026/2027" />
      {templates === null ? (
        <Spinner label="Loading templates..." />
      ) : templates.length === 0 ? (
        <Card><EmptyNote icon="academic-faculty" text="No templates available." /></Card>
      ) : templates.map((t) => (
        <Card key={t.key}>
          <View style={[layout.rowBetween, { gap: spacing[3] }]}>
            <View style={layout.fill}>
              <Text variant="subtitle" color="primary">{t.name}</Text>
              {t.description ? <Text variant="caption" color="muted">{t.description}</Text> : null}
              <View style={[layout.rowWrap, { gap: spacing[1], marginTop: spacing[2] }]}>
                <Badge label={t.country_code} variant="gray" size="xs" />
                <Badge label={t.default_currency} variant="gray" size="xs" />
                <Badge label={t.default_language.toUpperCase()} variant="gray" size="xs" />
                <Badge label={`${t.stages_seed?.length ?? 0} stages`} variant="blue" size="xs" />
                <Badge label={`${t.levels_seed?.length ?? 0} levels`} variant="blue" size="xs" />
                <Badge label={`${t.periods_seed?.length ?? 0} periods`} variant="blue" size="xs" />
              </View>
            </View>
            <Button label="Apply" size="sm" variant="primary" loading={applying === t.key} onPress={() => apply(t)} />
          </View>
        </Card>
      ))}
    </View>
  );
}
