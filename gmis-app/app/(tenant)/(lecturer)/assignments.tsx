/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(lecturer)/assignments — create assignments, review and grade
// submissions. Optionally link to an assessment component so grades count
// towards the subject total automatically.

import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View, Linking, Alert } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { useInstitutionFormat } from "@/hooks/useInstitutionFormat";
import { AppShell } from "@/components/layout";
import { Card, Text, Badge, Button, Input, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, EmptyNote, describeDbError } from "@/components/academic/shared";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { loadPeriodOptions, type Option } from "@/lib/reports/options";
import { PremiumSkeleton } from "@/components/premium/Kit";
import {
  hasAssignments, listAssignments, listSubmissions, gradeSubmission, pickAndUpload, signedUrl, isOverdue,
  type AssignmentRow, type SubmissionRow,
} from "@/lib/assignments/api";

interface Target { key: string; course_id: string; section_id: string | null; label: string }

export default function LecturerAssignments() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const fmt = useInstitutionFormat();
  const { showToast } = useToast();

  const [state, setState] = useState<"loading" | "upgrade" | "ready">("loading");
  const [lecturer, setLecturer] = useState<{ id: string; full_name: string } | null>(null);
  const [targets, setTargets] = useState<Target[]>([]);
  const [periods, setPeriods] = useState<Option[]>([]);
  const [items, setItems] = useState<AssignmentRow[]>([]);
  const [subs, setSubs] = useState<SubmissionRow[]>([]);
  const [open, setOpen] = useState<AssignmentRow | null>(null);
  const [roster, setRoster] = useState<Record<string, string>>({});
  const [form, setForm] = useState<{ target: string; title: string; instructions: string; due: string; max: string; period: string; component: string; brief: { path: string; name: string } | null } | null>(null);
  const [components, setComponents] = useState<Option[]>([]);
  const [grades, setGrades] = useState<Record<string, { score: string; feedback: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!db || !user) return;
    if (!(await hasAssignments(db))) { setState("upgrade"); return; }
    const { data: lec } = await db.from("lecturers").select("id, full_name").eq("supabase_uid", user.id).maybeSingle();
    setLecturer(lec as any);
    const lid = (lec as any)?.id;
    const [owned, alloc, ps, list] = await Promise.all([
      db.from("courses").select("id, course_code, course_name").eq("lecturer_id", lid).eq("is_active", true),
      db.from("teaching_allocations").select("course_id, class_section_id, courses(course_code, course_name), class_sections(name)").eq("lecturer_id", lid).eq("is_active", true).not("course_id", "is", null),
      loadPeriodOptions(db),
      listAssignments(db),
    ]);
    const t: Target[] = ((owned.data ?? []) as any[]).map((c) => ({ key: `${c.id}|`, course_id: c.id, section_id: null, label: `${c.course_code} · ${c.course_name}` }));
    for (const a of (alloc.data ?? []) as any[]) {
      const key = `${a.course_id}|${a.class_section_id ?? ""}`;
      if (!t.some((x) => x.key === key)) t.push({ key, course_id: a.course_id, section_id: a.class_section_id, label: `${a.courses?.course_code} · ${a.courses?.course_name}${a.class_sections?.name ? ` · ${a.class_sections.name}` : ""}` });
    }
    setTargets(t); setPeriods(ps); setItems(list);
    setSubs(await listSubmissions(db, list.map((a) => a.id)));
    setState("ready");
  }, [db, user]);

  useEffect(() => { load(); }, [load]);

  // Components of the selected subject's assessment structure (to count the grade).
  useEffect(() => {
    if (!db || !form?.target) { setComponents([]); return; }
    const courseId = form.target.split("|")[0];
    db.rpc("resolve_blueprint", { p_course_id: courseId }).then(async ({ data: bp }) => {
      if (!bp) { setComponents([]); return; }
      const { data } = await db.from("assessment_components").select("id, name, weight").eq("blueprint_id", bp).order("sort_order");
      setComponents(((data ?? []) as any[]).map((c) => ({ value: c.id, label: `${c.name} (${c.weight}%)` })));
    });
  }, [db, form?.target]);

  const create = async () => {
    if (!db || !form || !lecturer) return;
    const t = targets.find((x) => x.key === form.target);
    if (!t || !form.title.trim()) { showToast({ message: `Choose a ${terms.unit.toLowerCase()} and give a title`, variant: "warning" }); return; }
    const max = Number(form.max);
    if (!(max > 0)) { showToast({ message: "Max score must be above 0", variant: "warning" }); return; }
    let due: string | null = null;
    if (form.due.trim()) {
      const d = new Date(form.due.trim().replace(" ", "T"));
      if (Number.isNaN(d.getTime())) { showToast({ message: "Due date must look like 2026-12-20 17:00", variant: "warning" }); return; }
      due = d.toISOString();
    }
    if (form.component && !form.period) { showToast({ message: `Choose the ${terms.period.toLowerCase()} the grade counts towards`, variant: "warning" }); return; }
    setBusy("create");
    const { error } = await db.from("assignments").insert({
      course_id: t.course_id, class_section_id: t.section_id, title: form.title.trim(), instructions: form.instructions.trim() || null,
      due_at: due, max_score: max, status: "published", created_by: lecturer.id,
      period_id: form.period || null, component_id: form.component || null, attachment_path: form.brief?.path ?? null,
    });
    setBusy(null);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setForm(null); load();
  };

  const openAssignment = async (a: AssignmentRow) => {
    setOpen(a);
    const { data } = await db!.rpc("get_course_roster", { p_course_id: a.course_id, p_section_id: a.class_section_id });
    setRoster(Object.fromEntries(((data ?? []) as any[]).map((r) => [r.student_id, `${r.first_name ?? ""} ${r.last_name ?? ""}`.trim()])));
    setGrades(Object.fromEntries(subs.filter((s) => s.assignment_id === a.id).map((s) => [s.id, { score: s.score === null ? "" : String(s.score), feedback: s.feedback ?? "" }])));
  };

  const saveGrade = async (s: SubmissionRow) => {
    const g = grades[s.id];
    const n = Number(g?.score);
    if (!g || g.score === "" || Number.isNaN(n)) { showToast({ message: "Enter a score", variant: "warning" }); return; }
    setBusy(s.id);
    try { await gradeSubmission(db!, s.id, n, g.feedback); showToast({ message: "Graded", variant: "success" }); await load(); }
    catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
    finally { setBusy(null); }
  };

  const closeAssignment = (a: AssignmentRow) => Alert.alert("Close", "Stop accepting submissions?", [
    { text: "Cancel", style: "cancel" },
    { text: "Close", onPress: async () => { await db!.from("assignments").update({ status: "closed" }).eq("id", a.id); setOpen(null); load(); } },
  ]);

  const openFile = async (path: string) => {
    try { await Linking.openURL(await signedUrl(db!, path)); } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
  };

  const openSubs = useMemo(() => (open ? subs.filter((s) => s.assignment_id === open.id) : []), [open, subs]);

  return (
    <AppShell role="lecturer" user={{ name: lecturer?.full_name || "Teacher", role: "lecturer" }} schoolName={tenant?.name || ""}
      pageTitle="Assignments" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {state === "loading" || !db ? <PremiumSkeleton /> : state === "upgrade" ? <UpgradeNotice feature="Assignments" /> : (
          <>
            <PanelHeader title="Assignments" subtitle={`Homework and projects for your ${terms.unitPlural.toLowerCase()}.`} actionLabel="New"
              onAction={() => setForm({ target: targets[0]?.key ?? "", title: "", instructions: "", due: "", max: "10", period: periods.find((p) => p.current)?.value ?? "", component: "", brief: null })} />
            {items.length === 0 ? <Card><EmptyNote icon="content-file" text="No assignments yet." /></Card> : (
              <Card>
                {items.map((a, i) => {
                  const n = subs.filter((s) => s.assignment_id === a.id);
                  const ungraded = n.filter((s) => s.score === null).length;
                  return (
                    <ListRow key={a.id} isLast={i === items.length - 1}
                      right={<View style={[layout.row, { gap: spacing[1] }]}>
                        {ungraded > 0 ? <Badge label={`${ungraded} to grade`} variant="amber" size="xs" /> : null}
                        <Badge label={a.status === "closed" ? "Closed" : isOverdue(a) ? "Past due" : "Open"} variant={a.status === "closed" ? "gray" : isOverdue(a) ? "red" : "green"} size="xs" />
                        <Button label="Open" size="xs" variant="ghost" onPress={() => openAssignment(a)} />
                      </View>}>
                      <Text variant="label" color="primary">{a.title}</Text>
                      <Text variant="micro" color="muted">
                        {a.courses?.course_code}{a.class_sections?.name ? ` · ${a.class_sections.name}` : ""} · {n.length} submitted
                        {a.due_at ? ` · due ${fmt.dateTime(a.due_at)}` : ""}{a.component_id ? " · counts towards total" : ""}
                      </Text>
                    </ListRow>
                  );
                })}
              </Card>
            )}
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>

      <BottomSheet visible={!!form} onClose={() => setForm(null)} scrollable>
        {form && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">New assignment</Text>
            <SelectModal label={terms.unit} value={form.target} options={targets.map((t) => ({ value: t.key, label: t.label }))} onChange={(v) => setForm({ ...form, target: v, component: "" })} />
            <Input label="Title" value={form.title} onChangeText={(v) => setForm({ ...form, title: v })} placeholder="e.g. Fractions worksheet" />
            <Input label="Instructions" value={form.instructions} onChangeText={(v) => setForm({ ...form, instructions: v })} multiline />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <View style={layout.fill}><Input label="Due (YYYY-MM-DD HH:MM)" value={form.due} onChangeText={(v) => setForm({ ...form, due: v })} placeholder="2026-12-20 17:00" /></View>
              <View style={{ width: 110 }}><Input label="Max score" value={form.max} onChangeText={(v) => setForm({ ...form, max: v })} keyboardType="decimal-pad" /></View>
            </View>
            <SelectModal label="Counts towards (optional)" value={form.component} options={[{ value: "", label: "Practice only" }, ...components]} onChange={(v) => setForm({ ...form, component: v })} />
            {form.component ? <SelectModal label={terms.period} value={form.period} options={periods} onChange={(v) => setForm({ ...form, period: v })} /> : null}
            <Text variant="micro" color="muted">You can attach a brief (PDF, image, Word) from the assignment after publishing.</Text>
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Publish" variant="primary" loading={busy === "create"} onPress={create} />
              <Button label="Cancel" variant="secondary" onPress={() => setForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>

      <BottomSheet visible={!!open} onClose={() => setOpen(null)} scrollable>
        {open && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">{open.title}</Text>
            {open.instructions ? <Text variant="body" color="secondary">{open.instructions}</Text> : null}
            <View style={[layout.rowWrap, { gap: spacing[2] }]}>
              {open.attachment_path
                ? <Button label="Open brief" size="sm" variant="secondary" iconLeft="content-file" onPress={() => openFile(open.attachment_path!)} />
                : <Button label="Attach brief" size="sm" variant="secondary" iconLeft="action-upload" loading={busy === "brief"} onPress={async () => {
                    setBusy("brief");
                    try {
                      const up = await pickAndUpload(db!, `assignments/${open.id}/brief`);
                      if (up) { await db!.from("assignments").update({ attachment_path: up.path }).eq("id", open.id); setOpen({ ...open, attachment_path: up.path }); load(); }
                    } catch (e: any) { showToast({ message: describeDbError(e), variant: "error" }); }
                    finally { setBusy(null); }
                  }} />}
              {open.status !== "closed" && <Button label="Close submissions" size="sm" variant="ghost" onPress={() => closeAssignment(open)} />}
            </View>
            <Text variant="label" color="primary" weight="bold">
              {openSubs.length} of {Object.keys(roster).length} submitted
            </Text>
            {openSubs.length === 0 ? <EmptyNote icon="content-file" text="No submissions yet." /> : openSubs.map((s) => (
              <Card key={s.id} padding="sm">
                <View style={layout.rowBetween}>
                  <Text variant="label" color="primary">{roster[s.student_id] ?? "Student"}</Text>
                  <View style={[layout.row, { gap: spacing[1] }]}>
                    {s.is_late ? <Badge label="Late" variant="red" size="xs" /> : null}
                    {s.score !== null ? <Badge label={`${s.score}/${open.max_score}`} variant="green" size="xs" /> : null}
                  </View>
                </View>
                {s.body ? <Text variant="caption" color="secondary">{s.body}</Text> : null}
                {s.attachment_path ? <Button label="Open file" size="xs" variant="ghost" iconLeft="content-file" onPress={() => openFile(s.attachment_path!)} /> : null}
                {s.score === null && (
                  <View style={[layout.row, { gap: spacing[2], alignItems: "flex-end" }]}>
                    <View style={{ width: 90 }}><Input label={`Score /${open.max_score}`} value={grades[s.id]?.score ?? ""} onChangeText={(v) => setGrades({ ...grades, [s.id]: { score: v, feedback: grades[s.id]?.feedback ?? "" } })} keyboardType="decimal-pad" /></View>
                    <View style={layout.fill}><Input label="Feedback" value={grades[s.id]?.feedback ?? ""} onChangeText={(v) => setGrades({ ...grades, [s.id]: { score: grades[s.id]?.score ?? "", feedback: v } })} /></View>
                    <Button label="Grade" size="sm" variant="primary" loading={busy === s.id} onPress={() => saveGrade(s)} />
                  </View>
                )}
                {s.feedback ? <Text variant="micro" color="muted">Feedback: {s.feedback}</Text> : null}
              </Card>
            ))}
          </View>
        )}
      </BottomSheet>
    </AppShell>
  );
}
