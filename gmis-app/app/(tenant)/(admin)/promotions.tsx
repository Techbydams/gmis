/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/promotions — rule-based end-of-year promotion:
// rules → preview (suggested outcome + next class per learner) → adjust → commit.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View, Alert } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card, Text, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, EmptyNote, Segmented, describeDbError } from "@/components/academic/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { hasReportCards, loadSessionOptions, type Option } from "@/lib/reports/options";
import { PremiumSkeleton } from "@/components/premium/Kit";

type Outcome = "promoted" | "repeated" | "probation" | "conditional" | "transferred" | "graduated" | "withdrawn";
const OUTCOMES: { value: Outcome; label: string; variant: "green" | "amber" | "red" | "blue" | "gold" | "gray" }[] = [
  { value: "promoted", label: "Promote", variant: "green" },
  { value: "probation", label: "Promote on probation", variant: "amber" },
  { value: "conditional", label: "Conditional promotion", variant: "amber" },
  { value: "repeated", label: "Repeat", variant: "red" },
  { value: "transferred", label: "Transfer (choose class)", variant: "blue" },
  { value: "graduated", label: "Graduate", variant: "gold" },
  { value: "withdrawn", label: "Withdraw", variant: "gray" },
];

interface PreviewRow {
  student_id: string; name: string; identifier: string; level_id: string | null; section_id: string | null;
  average: number | null; gpa: number | null; failed_units: number; rule: string | null;
  suggested_outcome: Outcome; to_level_id: string | null; to_section_id: string | null;
}
interface Decision { outcome: Outcome; to_level_id: string | null; to_section_id: string | null }
interface Rule { id: string; name: string; stage_id: string | null; basis: string; min_value: number; max_failed_units: number | null; outcome_on_fail: string; probation_min: number | null; is_active: boolean }

export default function AdminPromotions() {
  const router = useRouter();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const { showToast } = useToast();

  const [ready, setReady] = useState<boolean | null>(null);
  const [tab, setTab] = useState<"run" | "rules">("run");
  const [sessions, setSessions] = useState<Option[]>([]);
  const [stages, setStages] = useState<Option[]>([]);
  const [levels, setLevels] = useState<Option[]>([]);
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [stageId, setStageId] = useState("");
  const [targetSections, setTargetSections] = useState<(Option & { level_id: string })[]>([]);
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [rules, setRules] = useState<Rule[]>([]);
  const [ruleForm, setRuleForm] = useState<Partial<Rule> | null>(null);

  const loadRules = useCallback(async () => {
    if (!db) return;
    const { data } = await db.from("student_progression_rules").select("*").order("created_at");
    setRules((data ?? []) as Rule[]);
  }, [db]);

  useEffect(() => {
    if (!db) return;
    (async () => {
      const ok = await hasReportCards(db);
      setReady(ok);
      if (!ok) return;
      const [ss, st, lv] = await Promise.all([
        loadSessionOptions(db),
        db.from("education_stages").select("id, name").eq("is_active", true).order("sort_order"),
        db.from("academic_levels").select("id, name").order("sequence_order"),
      ]);
      setSessions(ss);
      setStages(((st.data ?? []) as any[]).map((s) => ({ value: s.id, label: s.name })));
      setLevels(((lv.data ?? []) as any[]).map((l) => ({ value: l.id, label: l.name })));
      const cur = ss.find((s) => s.current);
      setFromId(cur?.value ?? ss[0]?.value ?? "");
      loadRules();
    })();
  }, [db, loadRules]);

  useEffect(() => {
    if (!db || !toId) { setTargetSections([]); return; }
    db.from("class_sections").select("id, name, level_id").eq("academic_session_id", toId).eq("is_active", true).order("name")
      .then(({ data }) => setTargetSections(((data ?? []) as any[]).map((s) => ({ value: s.id, label: s.name, level_id: s.level_id }))));
  }, [db, toId]);

  const preview = async () => {
    if (!db || !fromId || !toId) { showToast({ message: `Choose the current and next ${terms.cycle.toLowerCase()}`, variant: "warning" }); return; }
    if (fromId === toId) { showToast({ message: "The next year must be different", variant: "warning" }); return; }
    setBusy("preview");
    const { data, error } = await db.rpc("preview_promotions", { p_session_id: fromId, p_target_session_id: toId, p_stage_id: stageId || null });
    setBusy(null);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    const list = (data ?? []) as PreviewRow[];
    setRows(list);
    setDecisions(Object.fromEntries(list.map((r) => [r.student_id, { outcome: r.suggested_outcome, to_level_id: r.to_level_id, to_section_id: r.to_section_id }])));
  };

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    Object.values(decisions).forEach((d) => { c[d.outcome] = (c[d.outcome] ?? 0) + 1; });
    return c;
  }, [decisions]);

  const commit = () => {
    if (!db || !rows) return;
    const missing = rows.filter((r) => decisions[r.student_id]?.outcome === "transferred" && !decisions[r.student_id]?.to_level_id);
    if (missing.length) { showToast({ message: `Choose a class for transferred ${terms.learnerPlural.toLowerCase()}`, variant: "warning" }); return; }
    Alert.alert("Apply promotions",
      `Apply decisions for ${rows.length} ${terms.learnerPlural.toLowerCase()}? This creates their placements for the next ${terms.cycle.toLowerCase()} and records an audit log. It can't be undone automatically.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Apply", style: "destructive", onPress: async () => {
        setBusy("commit");
        const payload = rows.map((r) => ({ student_id: r.student_id, ...decisions[r.student_id] }));
        const { data, error } = await db.rpc("commit_promotions", { p_from_session_id: fromId, p_to_session_id: toId, p_decisions: payload });
        setBusy(null);
        if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
        showToast({ message: `${(data as any)?.applied ?? payload.length} decisions applied`, variant: "success" });
        setRows(null);
      } },
    ]);
  };

  const saveRule = async () => {
    if (!db || !ruleForm) return;
    const f = ruleForm;
    if (!f.name?.trim()) { showToast({ message: "Give the rule a name", variant: "warning" }); return; }
    const payload = {
      name: f.name.trim(), stage_id: f.stage_id || null, basis: f.basis || "average", min_value: Number(f.min_value) || 0,
      max_failed_units: f.max_failed_units === null || f.max_failed_units === undefined || String(f.max_failed_units) === "" ? null : Number(f.max_failed_units),
      outcome_on_fail: f.outcome_on_fail || "repeated",
      probation_min: f.probation_min === null || f.probation_min === undefined || String(f.probation_min) === "" ? null : Number(f.probation_min),
      is_active: f.is_active ?? true,
    };
    const { error } = f.id ? await db.from("student_progression_rules").update(payload).eq("id", f.id) : await db.from("student_progression_rules").insert(payload);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setRuleForm(null); loadRules();
  };

  const name = (opts: Option[], id: string | null) => opts.find((o) => o.value === id)?.label ?? "—";

  return (
    <AppShell role="admin" user={{ name: "Admin", role: "admin" }} schoolName={tenant?.name || ""} pageTitle="Promotions"
      pageSubtitle={`End-of-${terms.cycle.toLowerCase()} promotion`} showBack onBack={() => router.back()}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Promotions" /> : (
          <>
            <Segmented<"run" | "rules"> value={tab} onChange={setTab} options={[{ value: "run", label: "Run promotions" }, { value: "rules", label: "Rules" }]} />

            {tab === "rules" && (
              <>
                <PanelHeader title="Promotion rules" subtitle="Most specific rule wins: stage rule, otherwise the school-wide rule. No rule = everyone is promoted." actionLabel="Rule"
                  onAction={() => setRuleForm({ basis: "average", min_value: 50, max_failed_units: 0, outcome_on_fail: "repeated", is_active: true })} />
                <Card>
                  {rules.length === 0 ? <EmptyNote icon="ui-forward" text="No rules yet." /> : rules.map((r, i) => (
                    <ListRow key={r.id} isLast={i === rules.length - 1} onEdit={() => setRuleForm(r)}
                      onDelete={async () => { await db.from("student_progression_rules").delete().eq("id", r.id); loadRules(); }}>
                      <Text variant="label" color="primary">{r.name}{r.is_active ? "" : " (off)"}</Text>
                      <Text variant="micro" color="muted">
                        {r.stage_id ? name(stages, r.stage_id) : "Whole school"} · {r.basis} ≥ {r.min_value}
                        {r.max_failed_units !== null ? ` · max ${r.max_failed_units} failed` : ""} · otherwise {r.outcome_on_fail}
                        {r.probation_min !== null ? ` (probation from ${r.probation_min})` : ""}
                      </Text>
                    </ListRow>
                  ))}
                </Card>
              </>
            )}

            {tab === "run" && (
              <>
                <SelectModal label={`Current ${terms.cycle.toLowerCase()}`} value={fromId} options={sessions} onChange={(v) => { setFromId(v); setRows(null); }} />
                <SelectModal label={`Next ${terms.cycle.toLowerCase()}`} value={toId} options={sessions.filter((s) => s.value !== fromId)} onChange={(v) => { setToId(v); setRows(null); }}
                  placeholder="Create next year's classes first (School Structure)" />
                <SelectModal label="Stage" value={stageId} options={[{ value: "", label: "All stages" }, ...stages]} onChange={(v) => { setStageId(v); setRows(null); }} />
                <Button label="Preview" variant="primary" iconLeft="action-search" loading={busy === "preview"} onPress={preview} />

                {rows && (rows.length === 0 ? (
                  <Card><EmptyNote icon="nav-students" text={`No ${terms.learnerPlural.toLowerCase()} are enrolled in that ${terms.cycle.toLowerCase()}.`} /></Card>
                ) : (
                  <>
                    <View style={[layout.rowWrap, { gap: spacing[1] }]}>
                      {OUTCOMES.filter((o) => counts[o.value]).map((o) => <Badge key={o.value} label={`${o.label}: ${counts[o.value]}`} variant={o.variant} size="sm" />)}
                    </View>
                    {rows.map((r) => {
                      const d = decisions[r.student_id];
                      const needsClass = ["promoted", "repeated", "probation", "conditional", "transferred"].includes(d.outcome);
                      const levelForTarget = d.outcome === "transferred" ? d.to_level_id : d.outcome === "promoted" ? r.to_level_id : r.level_id;
                      return (
                        <Card key={r.student_id} padding="sm">
                          <Text variant="label" color="primary">{r.name} <Text variant="micro" color="muted">{r.identifier}</Text></Text>
                          <Text variant="micro" color="muted">
                            {name(levels, r.level_id)} · {terms.average} {r.average ?? "—"}{r.gpa !== null ? ` · GPA ${r.gpa}` : ""} · {r.failed_units} failed
                            {r.rule ? ` · ${r.rule}` : ""}
                          </Text>
                          <View style={[layout.row, { gap: spacing[2], marginTop: spacing[2] }]}>
                            <View style={layout.fill}>
                              <SelectModal label="Decision" value={d.outcome} options={OUTCOMES} onChange={(v) => setDecisions({
                                ...decisions,
                                [r.student_id]: {
                                  outcome: v as Outcome,
                                  to_level_id: v === "promoted" ? r.to_level_id : ["repeated", "probation", "conditional"].includes(v) ? r.level_id : v === "transferred" ? d.to_level_id : null,
                                  to_section_id: null,
                                },
                              })} />
                            </View>
                            {needsClass && (
                              <View style={layout.fill}>
                                {d.outcome === "transferred" && (
                                  <SelectModal label={terms.cohort} value={d.to_level_id ?? ""} options={levels} onChange={(v) => setDecisions({ ...decisions, [r.student_id]: { ...d, to_level_id: v, to_section_id: null } })} />
                                )}
                                <SelectModal label={`Next ${terms.section.toLowerCase()}`} value={d.to_section_id ?? ""}
                                  options={[{ value: "", label: "Place later" }, ...targetSections.filter((s) => s.level_id === levelForTarget)]}
                                  onChange={(v) => setDecisions({ ...decisions, [r.student_id]: { ...d, to_section_id: v || null } })} />
                              </View>
                            )}
                          </View>
                        </Card>
                      );
                    })}
                    <Button label={`Apply ${rows.length} decisions`} variant="primary" iconLeft="action-save" loading={busy === "commit"} onPress={commit} />
                  </>
                ))}
              </>
            )}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>

      <BottomSheet visible={!!ruleForm} onClose={() => setRuleForm(null)} scrollable>
        {ruleForm && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{ruleForm.id ? "Edit rule" : "New rule"}</Text>
            <Input label="Name" value={ruleForm.name ?? ""} onChangeText={(v) => setRuleForm({ ...ruleForm, name: v })} placeholder="e.g. Primary pass mark" />
            <SelectModal label="Applies to" value={ruleForm.stage_id ?? ""} options={[{ value: "", label: "Whole school" }, ...stages]} onChange={(v) => setRuleForm({ ...ruleForm, stage_id: v || null })} />
            <SelectModal label="Based on" value={ruleForm.basis ?? "average"} options={[{ value: "average", label: `Year ${terms.average.toLowerCase()}` }, { value: "gpa", label: "Year GPA" }, { value: "cgpa", label: "CGPA" }]} onChange={(v) => setRuleForm({ ...ruleForm, basis: v })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <View style={layout.fill}><Input label="Minimum" value={String(ruleForm.min_value ?? "")} onChangeText={(v) => setRuleForm({ ...ruleForm, min_value: v as any })} keyboardType="decimal-pad" /></View>
              <View style={layout.fill}><Input label="Max failed subjects" value={ruleForm.max_failed_units === null || ruleForm.max_failed_units === undefined ? "" : String(ruleForm.max_failed_units)} onChangeText={(v) => setRuleForm({ ...ruleForm, max_failed_units: v as any })} keyboardType="number-pad" hint="Empty = no limit" /></View>
            </View>
            <SelectModal label="Otherwise" value={ruleForm.outcome_on_fail ?? "repeated"} options={[{ value: "repeated", label: "Repeat" }, { value: "probation", label: "Probation" }, { value: "conditional", label: "Conditional" }]} onChange={(v) => setRuleForm({ ...ruleForm, outcome_on_fail: v })} />
            <Input label="Probation from (optional)" value={ruleForm.probation_min === null || ruleForm.probation_min === undefined ? "" : String(ruleForm.probation_min)} onChangeText={(v) => setRuleForm({ ...ruleForm, probation_min: v as any })} keyboardType="decimal-pad" hint="Between this and the minimum: promoted on probation instead of repeating" />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" onPress={saveRule} />
              <Button label="Cancel" variant="secondary" onPress={() => setRuleForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </AppShell>
  );
}
