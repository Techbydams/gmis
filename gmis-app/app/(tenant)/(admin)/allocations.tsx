/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/allocations — who teaches what, per class section:
// class teachers and subject teachers (teaching_allocations, migration 0003).
// Drives teacher access (rosters, scores, assignments, report card comments).

import { useCallback, useEffect, useState } from "react";
import { ScrollView, View, Alert } from "react-native";
import { useRouter } from "expo-router";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card, Text, Badge, Button, BottomSheet, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { PanelHeader, ListRow, EmptyNote, describeDbError } from "@/components/academic/shared";
import { loadSectionOptions, type Option } from "@/lib/reports/options";
import { PremiumSkeleton } from "@/components/premium/Kit";

const ROLES = [
  { value: "class_teacher", label: "Class teacher" },
  { value: "subject_teacher", label: "Subject teacher" },
  { value: "teaching_assistant", label: "Teaching assistant" },
  { value: "lab_demonstrator", label: "Lab demonstrator" },
];

interface Alloc { id: string; lecturer_id: string; course_id: string | null; allocation_role: string; is_active: boolean }

export default function AdminAllocations() {
  const router = useRouter();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const { showToast } = useToast();

  const [sections, setSections] = useState<Option[] | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [teachers, setTeachers] = useState<Option[]>([]);
  const [units, setUnits] = useState<Option[]>([]);
  const [rows, setRows] = useState<Alloc[]>([]);
  const [form, setForm] = useState<{ lecturer_id: string; course_id: string; allocation_role: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!db) return;
    (async () => {
      const [s, t, u] = await Promise.all([
        loadSectionOptions(db),
        db.from("lecturers").select("id, full_name").eq("is_active", true).order("full_name"),
        db.from("courses").select("id, course_code, course_name").eq("is_active", true).order("course_name"),
      ]);
      setSections(s);
      setSectionId(s.find((x) => x.current)?.value ?? s[0]?.value ?? "");
      setTeachers(((t.data ?? []) as any[]).map((x) => ({ value: x.id, label: x.full_name })));
      setUnits(((u.data ?? []) as any[]).map((x) => ({ value: x.id, label: `${x.course_name} (${x.course_code})` })));
    })();
  }, [db]);

  const load = useCallback(async () => {
    if (!db || !sectionId) { setRows([]); return; }
    const { data, error } = await db.from("teaching_allocations").select("id, lecturer_id, course_id, allocation_role, is_active").eq("class_section_id", sectionId);
    if (error) showToast({ message: describeDbError(error), variant: "error" });
    setRows((data ?? []) as Alloc[]);
  }, [db, sectionId, showToast]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!db || !form) return;
    if (!form.lecturer_id) { showToast({ message: `Choose a ${terms.educator.toLowerCase()}`, variant: "warning" }); return; }
    if (form.allocation_role !== "class_teacher" && !form.course_id) { showToast({ message: `Choose a ${terms.unit.toLowerCase()}`, variant: "warning" }); return; }
    setSaving(true);
    const { data: sec } = await db.from("class_sections").select("academic_session_id, stage_id").eq("id", sectionId).single();
    const { error } = await db.from("teaching_allocations").insert({
      lecturer_id: form.lecturer_id, class_section_id: sectionId, course_id: form.course_id || null,
      allocation_role: form.allocation_role, academic_session_id: (sec as any)?.academic_session_id ?? null,
      stage_id: (sec as any)?.stage_id ?? null, is_active: true,
    });
    if (!error && form.allocation_role === "class_teacher") {
      await db.from("class_sections").update({ homeroom_teacher_id: form.lecturer_id }).eq("id", sectionId);
    }
    setSaving(false);
    if (error) { showToast({ message: describeDbError(error), variant: "error" }); return; }
    setForm(null); load();
  };

  const remove = (a: Alloc) => {
    Alert.alert("Remove", "Remove this allocation? The teacher loses access to this class for it.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: async () => {
        const { error } = await db!.from("teaching_allocations").delete().eq("id", a.id);
        if (error) showToast({ message: describeDbError(error), variant: "error" });
        load();
      } },
    ]);
  };

  const label = (opts: Option[], id: string | null) => opts.find((o) => o.value === id)?.label ?? "—";

  return (
    <AppShell role="admin" user={{ name: "Admin", role: "admin" }} schoolName={tenant?.name || ""} pageTitle="Teaching allocations"
      pageSubtitle={`Who teaches each ${terms.section.toLowerCase()}`} showBack onBack={() => router.back()}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {sections === null ? <PremiumSkeleton /> : sections.length === 0 ? (
          <Card><EmptyNote icon="nav-students" text={`Create ${terms.sectionPlural.toLowerCase()} in School Structure first.`} /></Card>
        ) : (
          <>
            <SelectModal label={terms.section} value={sectionId} options={sections} onChange={setSectionId} />
            <PanelHeader title="Allocations" subtitle={`Class teachers write report-card comments; subject teachers enter scores and set assignments for their ${terms.unit.toLowerCase()} in this ${terms.section.toLowerCase()}.`}
              actionLabel="Allocate" onAction={() => setForm({ lecturer_id: "", course_id: "", allocation_role: "subject_teacher" })} />
            <Card>
              {rows.length === 0 ? <EmptyNote icon="user-lecturer" text="Nobody allocated yet." /> : rows.map((a, i) => (
                <ListRow key={a.id} isLast={i === rows.length - 1} onDelete={() => remove(a)}
                  right={<Badge label={ROLES.find((r) => r.value === a.allocation_role)?.label ?? a.allocation_role} variant={a.allocation_role === "class_teacher" ? "gold" : "blue"} size="xs" />}>
                  <Text variant="label" color="primary">{label(teachers, a.lecturer_id)}</Text>
                  <Text variant="micro" color="muted">{a.course_id ? label(units, a.course_id) : `Whole ${terms.section.toLowerCase()}`}</Text>
                </ListRow>
              ))}
            </Card>
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>

      <BottomSheet visible={!!form} onClose={() => setForm(null)} scrollable>
        {form && (
          <View style={{ gap: spacing[3] }}>
            <Text variant="title" color="primary">New allocation</Text>
            <SelectModal label={terms.educator} value={form.lecturer_id} options={teachers} onChange={(v) => setForm({ ...form, lecturer_id: v })} />
            <SelectModal label="Role" value={form.allocation_role} options={ROLES} onChange={(v) => setForm({ ...form, allocation_role: v })} />
            <SelectModal label={terms.unit} value={form.course_id} options={[{ value: "", label: form.allocation_role === "class_teacher" ? `— Whole ${terms.section.toLowerCase()} —` : "Select" }, ...units]} onChange={(v) => setForm({ ...form, course_id: v })} />
            <View style={[layout.row, { gap: spacing[3] }]}>
              <Button label="Save" variant="primary" loading={saving} onPress={save} />
              <Button label="Cancel" variant="secondary" onPress={() => setForm(null)} />
            </View>
          </View>
        )}
      </BottomSheet>
    </AppShell>
  );
}
