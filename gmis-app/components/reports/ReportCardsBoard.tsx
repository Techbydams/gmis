/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Report cards for a class section + term. Used by admins (all classes,
// publish, head's comment, next-term date) and class teachers (their classes,
// generate, own comment + conduct ratings).

import { useCallback, useEffect, useState } from "react";
import { View, Alert } from "react-native";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useTenant } from "@/context/TenantContext";
import { useTerminology } from "@/hooks/useTerminology";
import { useT } from "@/lib/i18n";
import { Text, Card, Badge, Button, Input, BottomSheet, Spinner, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { ListRow, EmptyNote, describeDbError } from "@/components/academic/shared";
import { ordinal } from "@/lib/grading/engine";
import { outputDocument } from "@/lib/print/output";
import {
  loadSectionCards, generateCards, publishCards, updateCard, buildCardHtml, joinCardDocuments, studentName,
  type ReportCardRow,
} from "@/lib/reports/api";

export const DEFAULT_TRAITS = [
  "punctuality", "attendance", "neatness", "politeness", "honesty", "attentiveness",
  "relationship_with_others", "handwriting", "sports", "creativity",
];

interface Opt { value: string; label: string }

export function ReportCardsBoard({ db, mode, sections, periods }: {
  db: SupabaseClient; mode: "admin" | "teacher"; sections: Opt[]; periods: (Opt & { current?: boolean })[];
}) {
  const { tenant } = useTenant();
  const { terms } = useTerminology();
  const { language } = useT();
  const { showToast } = useToast();

  const [sectionId, setSectionId] = useState(sections[0]?.value ?? "");
  const [periodId, setPeriodId] = useState(periods.find((p) => p.current)?.value ?? periods[0]?.value ?? "");
  const [cards, setCards] = useState<ReportCardRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReportCardRow | null>(null);
  const [form, setForm] = useState({ teacher: "", head: "", next: "", traits: {} as Record<string, string> });

  useEffect(() => { if (!sectionId && sections[0]) setSectionId(sections[0].value); }, [sections, sectionId]);
  useEffect(() => { if (!periodId && periods[0]) setPeriodId(periods.find((p) => p.current)?.value ?? periods[0].value); }, [periods, periodId]);

  const load = useCallback(async () => {
    if (!sectionId || !periodId) { setCards([]); return; }
    setLoading(true);
    try { setCards(await loadSectionCards(db, sectionId, periodId)); }
    catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setLoading(false); }
  }, [db, sectionId, periodId, showToast]);

  useEffect(() => { load(); }, [load]);

  const ctx = { language: (language === "fr" ? "fr" : "en") as "en" | "fr", terms, schoolName: tenant?.name ?? "", schoolLogo: tenant?.logo_url ?? null };

  const generate = async () => {
    setBusy("generate");
    try {
      const r = await generateCards(db, sectionId, periodId);
      showToast({ message: `${r.generated} ${terms.resultPlural.toLowerCase()} generated${r.skipped_published ? `, ${r.skipped_published} already published` : ""}`, variant: "success" });
      await load();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setBusy(null); }
  };

  const publish = (on: boolean) => {
    Alert.alert(on ? "Publish" : "Unpublish", on
      ? `Students and parents will see these ${terms.resultPlural.toLowerCase()}. Published cards can't be edited until unpublished.`
      : "Students and parents will no longer see these cards.", [
      { text: "Cancel", style: "cancel" },
      { text: on ? "Publish" : "Unpublish", onPress: async () => {
        setBusy("publish");
        try { await publishCards(db, sectionId, periodId, on); showToast({ message: on ? "Published" : "Unpublished", variant: "success" }); await load(); }
        catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
        finally { setBusy(null); }
      } },
    ]);
  };

  const printCards = async (ids: string[]) => {
    setBusy(ids.length === 1 ? ids[0] : "print");
    try {
      const htmls: string[] = [];
      for (const id of ids) htmls.push(await buildCardHtml(db, id, ctx));
      await outputDocument(joinCardDocuments(htmls), { title: terms.resultPlural });
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setBusy(null); }
  };

  const openEditor = (c: ReportCardRow) => {
    setEditing(c);
    setForm({
      teacher: c.class_teacher_comment ?? "", head: c.head_comment ?? "", next: c.next_term_begins ?? "",
      traits: Object.fromEntries(DEFAULT_TRAITS.map((k) => [k, c.traits?.[k] !== undefined ? String(c.traits[k]) : ""])),
    });
  };

  const saveEditor = async () => {
    if (!editing) return;
    const traits: Record<string, number> = {};
    for (const [k, v] of Object.entries(form.traits)) {
      if (v === "") continue;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 5) { showToast({ message: "Ratings are whole numbers from 1 to 5", variant: "warning" }); return; }
      traits[k] = n;
    }
    if (form.next && !/^\d{4}-\d{2}-\d{2}$/.test(form.next)) { showToast({ message: "Next term date must be YYYY-MM-DD", variant: "warning" }); return; }
    setBusy("save");
    try {
      await updateCard(db, editing.id, {
        classTeacherComment: form.teacher, traits,
        ...(mode === "admin" ? { headComment: form.head, nextTermBegins: form.next } : {}),
      });
      showToast({ message: "Saved", variant: "success" });
      setEditing(null); await load();
    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setBusy(null); }
  };

  const published = cards.length > 0 && cards.every((c) => c.status === "published");

  return (
    <View style={{ gap: spacing[4] }}>
      <SelectModal label={terms.section} value={sectionId} options={sections} onChange={setSectionId} placeholder={sections.length ? "Select" : `No ${terms.sectionPlural.toLowerCase()} available`} />
      <SelectModal label={terms.period} value={periodId} options={periods.map((p) => ({ value: p.value, label: `${p.label}${p.current ? " (current)" : ""}` }))} onChange={setPeriodId} />

      {sectionId && periodId ? (
        <View style={[layout.rowWrap, { gap: spacing[2] }]}>
          <Button label={cards.length ? "Regenerate drafts" : "Generate"} variant="primary" size="sm" iconLeft="action-refresh" loading={busy === "generate"} onPress={generate} />
          {mode === "admin" && cards.length > 0 && (
            <Button label={published ? "Unpublish" : "Publish"} variant={published ? "secondary" : "success"} size="sm" iconLeft="action-send" loading={busy === "publish"} onPress={() => publish(!published)} />
          )}
          {cards.length > 0 && (
            <Button label="Print / share all" variant="secondary" size="sm" iconLeft="action-print" loading={busy === "print"} onPress={() => printCards(cards.map((c) => c.id))} />
          )}
        </View>
      ) : null}

      {loading ? <Spinner label="Loading..." /> : cards.length === 0 ? (
        <Card><EmptyNote icon="academic-result" text={`No ${terms.resultPlural.toLowerCase()} yet. Generate them once scores are submitted.`} /></Card>
      ) : (
        <Card>
          {cards.map((c, i) => (
            <ListRow
              key={c.id}
              isLast={i === cards.length - 1}
              onEdit={c.status === "draft" ? () => openEditor(c) : undefined}
              right={
                <View style={[layout.row, { gap: spacing[1] }]}>
                  <Badge label={c.status === "published" ? "Published" : "Draft"} variant={c.status === "published" ? "green" : "amber"} size="xs" />
                  <Button label="PDF" size="xs" variant="ghost" iconLeft="action-download" loading={busy === c.id} onPress={() => printCards([c.id])} />
                </View>
              }
            >
              <Text variant="label" color="primary">{studentName(c)}</Text>
              <Text variant="micro" color="muted">
                {c.subjects_count} {terms.unitPlural.toLowerCase()} · {terms.average} {c.average ?? "—"}
                {c.position ? ` · ${ordinal(c.position, language === "fr" ? "fr" : "en")} of ${c.class_size}` : ""}
                {c.award_label ? ` · ${c.award_label}` : ""}
                {c.class_teacher_comment ? "" : " · no comment yet"}
              </Text>
            </ListRow>
          ))}
        </Card>
      )}

      <BottomSheet visible={!!editing} onClose={() => setEditing(null)} scrollable>
        {editing && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{studentName(editing)}</Text>
            <Input label={`${terms.educator}'s comment`} value={form.teacher} onChangeText={(v) => setForm({ ...form, teacher: v })} multiline maxLength={600} placeholder="e.g. A diligent pupil who participates well in class." />
            {mode === "admin" && (
              <>
                <Input label={`${terms.head}'s comment`} value={form.head} onChangeText={(v) => setForm({ ...form, head: v })} multiline maxLength={600} />
                <Input label="Next term begins (YYYY-MM-DD)" value={form.next} onChangeText={(v) => setForm({ ...form, next: v })} placeholder="2027-01-08" />
              </>
            )}
            <Text variant="label" color="primary" weight="bold">Conduct & skills (1–5)</Text>
            <View style={[layout.rowWrap, { gap: spacing[2] }]}>
              {DEFAULT_TRAITS.map((k) => (
                <View key={k} style={{ width: 150 }}>
                  <Input label={k.replace(/_/g, " ")} value={form.traits[k] ?? ""} onChangeText={(v) => setForm({ ...form, traits: { ...form.traits, [k]: v.replace(/[^0-9]/g, "").slice(0, 1) } })} keyboardType="number-pad" />
                </View>
              ))}
            </View>
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={busy === "save"} onPress={saveEditor} />
              <Button label="Cancel" variant="secondary" onPress={() => setEditing(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </View>
  );
}
