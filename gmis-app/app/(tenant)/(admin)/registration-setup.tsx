/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(admin)/registration-setup — windows, credit rules, fee clearance,
// advisers, prerequisites and the "enforce rules" switch (0014).

import { useCallback, useEffect, useState } from "react";
import { ScrollView, Switch, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Button, Card, Input, Text, useToast } from "@/components/ui";
import { SelectModal } from "@/components/ui/SelectModal";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { brand, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { hasRegistrationEngine } from "@/lib/registration/api";
import { PremiumSkeleton } from "@/components/premium/Kit";

const WINDOW_TYPES = [
  { value: "course_registration", label: "Course registration" }, { value: "add_drop", label: "Add / drop" },
  { value: "exam_registration", label: "Exam registration" }, { value: "accommodation", label: "Accommodation" },
  { value: "suspension", label: "Suspension requests" }, { value: "placement", label: "Placement / internship" }, { value: "custom", label: "Other" },
];
const toIso = (v: string) => { const d = new Date(v.replace(" ", "T")); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };

export default function RegistrationSetup() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();

  const [ready, setReady] = useState<boolean | null>(null);
  const [enforce, setEnforce] = useState(false);
  const [windows, setWindows] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [advisers, setAdvisers] = useState<any[]>([]);
  const [prereqs, setPrereqs] = useState<any[]>([]);
  const [opts, setOpts] = useState({ lecturers: [] as any[], departments: [] as any[], courses: [] as any[], feeTypes: [] as any[] });
  const [win, setWin] = useState({ type: "course_registration", label: "", session: "", semester: "", levels: "", opens: "", closes: "" });
  const [rule, setRule] = useState({ level: "", min: "15", max: "24", extra: "6", approval: true, fees: [] as string[] });
  const [adv, setAdv] = useState({ lecturer: "", department: "", level: "" });
  const [pre, setPre] = useState({ course: "", prereq: "" });

  const load = useCallback(async () => {
    if (!db) return;
    if (!(await hasRegistrationEngine(db))) { setReady(false); return; }
    const [o, w, r, a, p, l, d, c, f] = await Promise.all([
      db.from("org_settings").select("enforce_registration_rules, current_session, current_semester").limit(1).maybeSingle(),
      db.from("academic_windows").select("*").order("opens_at", { ascending: false }).limit(100),
      db.from("registration_rules").select("*").order("level", { nullsFirst: true }),
      db.from("academic_advisers").select("id, level, lecturers(full_name), departments(name)"),
      db.from("course_prerequisites").select("id, course:courses!course_prerequisites_course_id_fkey(course_code), pre:courses!course_prerequisites_prerequisite_course_id_fkey(course_code)"),
      db.from("lecturers").select("id, full_name").eq("is_active", true).order("full_name"),
      db.from("departments").select("id, name").order("name"),
      db.from("courses").select("id, course_code, course_name").eq("is_active", true).order("course_code").limit(2000),
      db.from("fee_types").select("id, name").order("name"),
    ]);
    setEnforce(!!(o.data as any)?.enforce_registration_rules);
    setWin((x) => ({ ...x, session: x.session || (o.data as any)?.current_session || "", semester: x.semester || (o.data as any)?.current_semester || "" }));
    setWindows(w.data ?? []); setRules(r.data ?? []); setAdvisers(a.data ?? []); setPrereqs(p.data ?? []);
    setOpts({
      lecturers: (l.data ?? []).map((x: any) => ({ value: x.id, label: x.full_name })),
      departments: (d.data ?? []).map((x: any) => ({ value: x.id, label: x.name })),
      courses: (c.data ?? []).map((x: any) => ({ value: x.id, label: `${x.course_code} · ${x.course_name}` })),
      feeTypes: (f.data ?? []).map((x: any) => ({ value: x.id, label: x.name })),
    });
    setReady(true);
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const run = async (p: PromiseLike<{ error: any }>, ok: string) => {
    const { error } = await p;
    if (error) { showToast({ message: error.code === "23505" ? "That already exists" : error.message, variant: "error" }); return false; }
    showToast({ message: ok, variant: "success" }); load(); return true;
  };

  const addWindow = async () => {
    const opens = toIso(win.opens), closes = toIso(win.closes);
    if (!win.label.trim() || !opens || !closes) { showToast({ message: "Give a label and both dates (YYYY-MM-DD HH:MM)", variant: "warning" }); return; }
    const levels = win.levels.split(",").map((s) => s.trim()).filter(Boolean);
    if (await run(db!.from("academic_windows").insert({ window_type: win.type, label: win.label.trim(), session: win.session || null,
      semester: win.semester || null, levels: levels.length ? levels : null, opens_at: opens, closes_at: closes }), "Window added"))
      setWin({ ...win, label: "", opens: "", closes: "" });
  };

  const saveRule = async () => {
    const min = Number(rule.min), max = Number(rule.max), extra = Number(rule.extra);
    if (!(max > 0) || min > max) { showToast({ message: "Maximum must be above the minimum", variant: "warning" }); return; }
    const row = { level: rule.level.trim() || null, min_credits: min || 0, max_credits: max, max_extra_credits: extra || 0,
      requires_approval: rule.approval, clearance_fee_type_ids: rule.fees, updated_at: new Date().toISOString() };
    const existing = rules.find((r) => (r.level ?? "") === (row.level ?? ""));
    await run(existing ? db!.from("registration_rules").update(row).eq("id", existing.id) : db!.from("registration_rules").insert(row), "Rule saved");
  };

  const shell = { name: user?.email || "Admin", role: "admin" as const };
  return (
    <AppShell role="admin" user={shell} schoolName={tenant?.name || ""} pageTitle="Registration setup"
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null || !db ? <PremiumSkeleton /> : !ready ? <UpgradeNotice feature="Registration windows and rules" /> : (
          <>
            <Card>
              <View style={[layout.rowBetween, { gap: spacing[3] }]}>
                <View style={layout.fill}>
                  <Text variant="subtitle" color="primary">Enforce registration rules</Text>
                  <Text variant="caption" color="muted">When on, learners can only change courses through guided registration and approved add/drop requests. Leave off until windows and rules are set.</Text>
                </View>
                <Switch value={enforce} trackColor={{ true: brand.blue }} onValueChange={async (v) => {
                  if (await run(db.from("org_settings").update({ enforce_registration_rules: v } as any).neq("id", "00000000-0000-0000-0000-000000000000"), v ? "Rules enforced" : "Rules relaxed")) setEnforce(v);
                }} />
              </View>
            </Card>

            <Card>
              <Text variant="subtitle" color="primary">Windows</Text>
              <Text variant="caption" color="muted" style={{ marginVertical: spacing[2] }}>Each activity opens only between these dates (school time). Leave session, semester or levels empty to apply to all.</Text>
              <View style={{ gap: spacing[3] }}>
                <SelectModal label="Type" value={win.type} options={WINDOW_TYPES} onChange={(v) => setWin({ ...win, type: v })} />
                <Input label="Label" value={win.label} onChangeText={(v) => setWin({ ...win, label: v })} placeholder="First semester registration" />
                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <View style={{ flex: 1, minWidth: 140 }}><Input label="Session" value={win.session} onChangeText={(v) => setWin({ ...win, session: v })} /></View>
                  <View style={{ flex: 1, minWidth: 140 }}><Input label="Semester / term" value={win.semester} onChangeText={(v) => setWin({ ...win, semester: v })} /></View>
                  <View style={{ flex: 1, minWidth: 140 }}><Input label="Levels (comma list)" value={win.levels} onChangeText={(v) => setWin({ ...win, levels: v })} placeholder="100, 200" /></View>
                </View>
                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <View style={{ flex: 1, minWidth: 180 }}><Input label="Opens (YYYY-MM-DD HH:MM)" value={win.opens} onChangeText={(v) => setWin({ ...win, opens: v })} /></View>
                  <View style={{ flex: 1, minWidth: 180 }}><Input label="Closes (YYYY-MM-DD HH:MM)" value={win.closes} onChangeText={(v) => setWin({ ...win, closes: v })} /></View>
                </View>
                <View style={{ alignSelf: "flex-start" }}><Button label="Add window" size="sm" variant="primary" onPress={addWindow} /></View>
              </View>
              <View style={{ marginTop: spacing[4], gap: spacing[2] }}>
                {windows.map((w) => {
                  const now = Date.now(), open = new Date(w.opens_at).getTime() <= now && now < new Date(w.closes_at).getTime();
                  return (
                    <View key={w.id} style={[layout.rowBetween, { gap: spacing[2] }]}>
                      <View style={layout.fill}>
                        <Text variant="label" color="primary">{w.label}</Text>
                        <Text variant="micro" color="muted">
                          {WINDOW_TYPES.find((t) => t.value === w.window_type)?.label} · {w.session ?? "any session"} · {w.semester ?? "any term"}{w.levels?.length ? ` · levels ${w.levels.join(", ")}` : ""}
                        </Text>
                        <Text variant="micro" color="muted">{new Date(w.opens_at).toLocaleString()} → {new Date(w.closes_at).toLocaleString()}</Text>
                      </View>
                      <Badge label={!w.is_active ? "Off" : open ? "Open" : new Date(w.opens_at).getTime() > now ? "Upcoming" : "Closed"}
                        variant={!w.is_active ? "gray" : open ? "green" : "outline"} size="xs" />
                      <Button label={w.is_active ? "Turn off" : "Turn on"} size="sm" variant="ghost"
                        onPress={() => run(db.from("academic_windows").update({ is_active: !w.is_active }).eq("id", w.id), "Updated")} />
                    </View>
                  );
                })}
              </View>
            </Card>

            <Card>
              <Text variant="subtitle" color="primary">Credit rules & fee clearance</Text>
              <Text variant="caption" color="muted" style={{ marginVertical: spacing[2] }}>A rule for a level overrides the school-wide rule (level left empty). Selected fees must be paid before a learner can submit.</Text>
              <View style={{ gap: spacing[3] }}>
                <View style={[layout.row, { gap: spacing[3], flexWrap: "wrap" }]}>
                  <View style={{ width: 120 }}><Input label="Level" value={rule.level} onChangeText={(v) => setRule({ ...rule, level: v })} placeholder="All" /></View>
                  <View style={{ width: 110 }}><Input label="Min credits" value={rule.min} onChangeText={(v) => setRule({ ...rule, min: v.replace(/\D/g, "") })} keyboardType="number-pad" /></View>
                  <View style={{ width: 110 }}><Input label="Max credits" value={rule.max} onChangeText={(v) => setRule({ ...rule, max: v.replace(/\D/g, "") })} keyboardType="number-pad" /></View>
                  <View style={{ width: 140 }}><Input label="Max extra (approved)" value={rule.extra} onChangeText={(v) => setRule({ ...rule, extra: v.replace(/\D/g, "") })} keyboardType="number-pad" /></View>
                </View>
                <View style={[layout.row, { gap: spacing[2], alignItems: "center" }]}>
                  <Switch value={rule.approval} trackColor={{ true: brand.blue }} onValueChange={(v) => setRule({ ...rule, approval: v })} />
                  <Text variant="caption" color="secondary">Adviser approval required</Text>
                </View>
                <SelectModal label="Add a required fee" value="" options={opts.feeTypes.filter((f) => !rule.fees.includes(f.value))}
                  onChange={(v) => setRule({ ...rule, fees: [...rule.fees, v] })} />
                <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
                  {rule.fees.map((id) => <Button key={id} size="sm" variant="ghost" label={`Remove ${opts.feeTypes.find((f) => f.value === id)?.label ?? "fee"}`}
                    onPress={() => setRule({ ...rule, fees: rule.fees.filter((x) => x !== id) })} />)}
                </View>
                <View style={{ alignSelf: "flex-start" }}><Button label="Save rule" size="sm" variant="primary" onPress={saveRule} /></View>
              </View>
              <View style={{ marginTop: spacing[4], gap: spacing[2] }}>
                {rules.map((r) => (
                  <View key={r.id} style={[layout.rowBetween, { gap: spacing[2] }]}>
                    <Text variant="label" color="primary" style={layout.fill}>
                      {r.level ? `Level ${r.level}` : "School-wide"} · {r.min_credits}–{r.max_credits} credits (+{r.max_extra_credits}) · {r.requires_approval ? "adviser approval" : "no approval"} · {r.clearance_fee_type_ids?.length ?? 0} required fee(s)
                    </Text>
                    <Button label="Edit" size="sm" variant="ghost" onPress={() => setRule({ level: r.level ?? "", min: String(r.min_credits), max: String(r.max_credits),
                      extra: String(r.max_extra_credits), approval: r.requires_approval, fees: r.clearance_fee_type_ids ?? [] })} />
                  </View>
                ))}
              </View>
            </Card>

            <Card>
              <Text variant="subtitle" color="primary">Advisers</Text>
              <Text variant="caption" color="muted" style={{ marginVertical: spacing[2] }}>Advisers approve course registrations and the first step of requests for their department and level.</Text>
              <View style={{ gap: spacing[3] }}>
                <SelectModal label="Lecturer" value={adv.lecturer} options={opts.lecturers} onChange={(v) => setAdv({ ...adv, lecturer: v })} />
                <SelectModal label="Department (optional)" value={adv.department} options={opts.departments} onChange={(v) => setAdv({ ...adv, department: v })} />
                <Input label="Level (optional)" value={adv.level} onChangeText={(v) => setAdv({ ...adv, level: v })} />
                <View style={{ alignSelf: "flex-start" }}>
                  <Button label="Add adviser" size="sm" variant="primary" disabled={!adv.lecturer} onPress={async () => {
                    if (await run(db.from("academic_advisers").insert({ lecturer_id: adv.lecturer, department_id: adv.department || null, level: adv.level.trim() || null }), "Adviser added"))
                      setAdv({ lecturer: "", department: "", level: "" });
                  }} />
                </View>
              </View>
              <View style={{ marginTop: spacing[4], gap: spacing[2] }}>
                {advisers.map((a) => (
                  <View key={a.id} style={[layout.rowBetween, { gap: spacing[2] }]}>
                    <Text variant="label" color="primary" style={layout.fill}>{a.lecturers?.full_name} · {a.departments?.name ?? "all departments"} · {a.level ?? "all levels"}</Text>
                    <Button label="Remove" size="sm" variant="ghost" onPress={() => run(db.from("academic_advisers").delete().eq("id", a.id), "Removed")} />
                  </View>
                ))}
              </View>
            </Card>

            <Card>
              <Text variant="subtitle" color="primary">Prerequisites</Text>
              <View style={{ gap: spacing[3], marginTop: spacing[3] }}>
                <SelectModal label="Course" value={pre.course} options={opts.courses} onChange={(v) => setPre({ ...pre, course: v })} />
                <SelectModal label="Must pass first" value={pre.prereq} options={opts.courses.filter((c) => c.value !== pre.course)} onChange={(v) => setPre({ ...pre, prereq: v })} />
                <View style={{ alignSelf: "flex-start" }}>
                  <Button label="Add prerequisite" size="sm" variant="primary" disabled={!pre.course || !pre.prereq} onPress={async () => {
                    if (await run(db.from("course_prerequisites").insert({ course_id: pre.course, prerequisite_course_id: pre.prereq }), "Prerequisite added")) setPre({ course: "", prereq: "" });
                  }} />
                </View>
              </View>
              <View style={{ marginTop: spacing[4], gap: spacing[2] }}>
                {prereqs.map((p) => (
                  <View key={p.id} style={[layout.rowBetween, { gap: spacing[2] }]}>
                    <Text variant="label" color="primary" style={layout.fill}>{p.course?.course_code} needs {p.pre?.course_code}</Text>
                    <Button label="Remove" size="sm" variant="ghost" onPress={() => run(db.from("course_prerequisites").delete().eq("id", p.id), "Removed")} />
                  </View>
                ))}
              </View>
            </Card>
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
