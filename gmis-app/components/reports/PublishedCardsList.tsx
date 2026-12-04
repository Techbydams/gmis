/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Published report cards for one learner (student self or a parent's ward).

import { useEffect, useState } from "react";
import { View } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useTenant } from "@/context/TenantContext";
import { useTerminology } from "@/hooks/useTerminology";
import { useT } from "@/lib/i18n";
import { Card, Text, Badge, Button, Spinner, useToast } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote, describeDbError } from "@/components/academic/shared";
import { ordinal } from "@/lib/grading/engine";
import { outputDocument } from "@/lib/print/output";
import { loadStudentCards, buildCardHtml, type ReportCardRow } from "@/lib/reports/api";

export function PublishedCardsList({ db, studentId }: { db: SupabaseClient; studentId: string }) {
  const { tenant } = useTenant();
  const { terms } = useTerminology();
  const { language } = useT();
  const { showToast } = useToast();
  const [cards, setCards] = useState<(ReportCardRow & { periodLabel: string })[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const lang = (language === "fr" ? "fr" : "en") as "en" | "fr";

  useEffect(() => {
    loadStudentCards(db, studentId).then(setCards).catch((e) => { setCards([]); showToast({ message: describeDbError(e), variant: "error" }); });
  }, [db, studentId, showToast]);

  const download = async (id: string) => {
    setBusy(id);
    try {
      const html = await buildCardHtml(db, id, { language: lang, terms, schoolName: tenant?.name ?? "", schoolLogo: tenant?.logo_url ?? null });
      await outputDocument(html, { title: terms.result });
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setBusy(null); }
  };

  if (cards === null) return <Spinner label="Loading..." />;
  if (cards.length === 0) return <Card><EmptyNote icon="academic-result" text={`No ${terms.resultPlural.toLowerCase()} have been published yet.`} /></Card>;

  return (
    <View style={{ gap: spacing[3] }}>
      {cards.map((c) => (
        <Card key={c.id}>
          <View style={[layout.rowBetween, { gap: spacing[2] }]}>
            <View style={layout.fill}>
              <Text variant="subtitle" color="primary">{c.periodLabel}</Text>
              <Text variant="caption" color="muted">
                {terms.average} {c.average ?? "—"}
                {c.position ? ` · ${ordinal(c.position, lang)} / ${c.class_size}` : ""}
                {c.attendance_total ? ` · attendance ${c.attendance_present ?? 0}/${c.attendance_total}` : ""}
              </Text>
              <View style={[layout.rowWrap, { gap: spacing[1], marginTop: spacing[1] }]}>
                {c.award_label ? <Badge label={c.award_label} variant="gold" size="xs" /> : null}
                {c.promotion_status ? <Badge label={c.promotion_status} variant="blue" size="xs" /> : null}
              </View>
            </View>
            <Button label="PDF" size="sm" variant="primary" iconLeft="action-download" loading={busy === c.id} onPress={() => download(c.id)} />
          </View>
          {c.class_teacher_comment ? <Text variant="caption" color="secondary" style={{ marginTop: spacing[2] }}>“{c.class_teacher_comment}”</Text> : null}
        </Card>
      ))}
    </View>
  );
}
