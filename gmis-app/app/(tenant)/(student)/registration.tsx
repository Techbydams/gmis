/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(student)/registration — one guided course registration (0014).
// Steps: choose courses → fees → submit → approval → course form.
// The server re-checks every rule (window, prerequisites, clashes, places, credits, fees).

import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import { Badge, Button, Card, EmptyState, Spinner, Text, useToast } from "@/components/ui";
import { Icon } from "@/components/ui/Icon";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { outputDocument } from "@/lib/print/output";
import { brand, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import {
  buildCourseFormHtml, currentPeriod, hasRegistrationEngine, loadRegistrationContext, localClashes, saveRegistration,
  type OfferedCourse, type Problem, type RegistrationContext,
} from "@/lib/registration/api";

const STEPS = ["Courses", "Fees", "Submit", "Approval", "Course form"] as const;

export default function StudentRegistration() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db, slug } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { showToast } = useToast();

  const [ready, setReady] = useState<boolean | null>(null);
  const [period, setPeriod] = useState<{ session: string; semester: string } | null>(null);
  const [ctx, setCtx] = useState<RegistrationContext | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState<"save" | "submit" | "print" | null>(null);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    if (!db) return;
    if (!(await hasRegistrationEngine(db))) { setReady(false); return; }
    const p = await currentPeriod(db);
    if (!p.session || !p.semester) { setReady(true); setPeriod(null); return; }
    setPeriod({ session: p.session, semester: p.semester });
    try {
      const c = await loadRegistrationContext(db, p.session, p.semester);
      setCtx(c); setChosen(new Set(c.selected)); setProblems([]); setReady(true);
    } catch (e: any) { showToast({ message: e?.message || "Could not load registration", variant: "error" }); setReady(true); }
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const byId = useMemo(() => new Map((ctx?.courses ?? []).map((c) => [c.id, c])), [ctx]);
  const credits = useMemo(() => [...chosen].reduce((a, id) => a + (byId.get(id)?.credits ?? 0), 0), [chosen, byId]);
  const clashes = useMemo(() => localClashes(ctx?.courses ?? [], chosen), [ctx, chosen]);
  const status = ctx?.registration?.status ?? "draft";
  const locked = status === "submitted" || status === "approved";
  const editable = !!ctx?.window && !locked;
  const stepIndex = status === "approved" ? 4 : status === "submitted" ? 3 : !ctx?.fee_clearance.cleared ? (chosen.size ? 1 : 0) : (chosen.size ? 2 : 0);

  const toggle = (c: OfferedCourse) => {
    if (!editable) return;
    const next = new Set(chosen);
    if (next.has(c.id)) next.delete(c.id); else next.add(c.id);
    setChosen(next); setProblems([]);
  };

  const save = async (submit: boolean) => {
    if (!db || !period) return;
    setBusy(submit ? "submit" : "save");
    try {
      const r = await saveRegistration(db, period.session, period.semester, [...chosen], submit);
      if ("problems" in r) { setProblems(r.problems); showToast({ message: r.problems[0]?.message ?? "Check your courses", variant: "warning" }); return; }
      showToast({ message: submit ? (r.status === "approved" ? "Registration complete" : "Submitted for approval") : "Draft saved", variant: "success" });
      await load();
    } catch (e: any) { showToast({ message: e?.message || "Could not save", variant: "error" }); }
    finally { setBusy(null); }
  };

  const printForm = async () => {
    if (!db || !ctx || !period) return;
    setBusy("print");
    try {
      const { data: s } = await db.from("students").select("first_name, last_name, matric_number, admission_number, level, academic_programmes(name)").eq("id", ctx.student.id).maybeSingle();
      const code = ctx.registration?.form_code ?? null;
      const origin = typeof window !== "undefined" && window.location?.origin ? window.location.origin : `https://${slug}.gmis.app`;
      const html = await buildCourseFormHtml({
        school: tenant?.name ?? "", learner: `${(s as any)?.first_name ?? ""} ${(s as any)?.last_name ?? ""}`.trim(),
        identifier: (s as any)?.matric_number || (s as any)?.admission_number || "", programme: (s as any)?.academic_programmes?.name ?? null,
        level: (s as any)?.level ?? null, session: period.session, semester: period.semester,
        status: status === "approved" ? "Approved" : "Not yet approved", formCode: code,
        verifyUrl: code ? `${origin}/verify-form?code=${code}` : null,
        courses: [...chosen].map((id) => byId.get(id)).filter(Boolean).map((c) => ({ code: c!.code, name: c!.name, credits: c!.credits })),
      });
      await outputDocument(html, { title: "Course form" });
    } catch { showToast({ message: "Could not create the course form", variant: "error" }); }
    finally { setBusy(null); }
  };

  const problemFor = (id: string) => problems.find((p) => p.course_id === id)?.message;
  const visible = (ctx?.courses ?? []).filter((c) => showAll || c.in_programme || chosen.has(c.id));

  return (
    <AppShell role="student" user={{ name: user?.email?.split("@")[0] || "Student", role: "student" }} schoolName={tenant?.name || ""}
      pageTitle="Course registration" onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {ready === null ? <Spinner size="lg" /> : ready === false ? <UpgradeNotice feature="Guided course registration" /> : !period || !ctx ? (
          <EmptyState icon="nav-courses" title="No active period" description="Your school hasn't set the current session and semester yet." />
        ) : (
          <>
            {/* Steps */}
            <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]} accessibilityRole="progressbar">
              {STEPS.map((s, i) => (
                <View key={s} style={[layout.row, { gap: spacing[1], alignItems: "center" }]}>
                  <View style={{ width: 22, height: 22, borderRadius: radius.full, alignItems: "center", justifyContent: "center",
                    backgroundColor: i < stepIndex ? colors.status.success : i === stepIndex ? brand.blue : colors.border.DEFAULT }}>
                    {i < stepIndex ? <Icon name="ui-check" size="xs" color={colors.text.inverse} />
                      : <Text variant="micro" weight="bold" style={{ color: i === stepIndex ? colors.text.inverse : colors.text.muted }}>{i + 1}</Text>}
                  </View>
                  <Text variant="caption" weight={i === stepIndex ? "bold" : "normal"} color={i === stepIndex ? "primary" : "muted"}>{s}</Text>
                </View>
              ))}
            </View>

            {/* Window + status */}
            <Card>
              <View style={[layout.rowBetween, { gap: spacing[3], flexWrap: "wrap" }]}>
                <View style={layout.fill}>
                  <Text variant="subtitle" color="primary">{period.session} · {period.semester}</Text>
                  <Text variant="caption" color="muted">
                    {ctx.window ? `${ctx.window.label} closes ${new Date(ctx.window.closes_at).toLocaleString()}`
                      : ctx.next_window ? `${ctx.next_window.label} opens ${new Date(ctx.next_window.opens_at).toLocaleString()}`
                      : "Registration is closed. Your school will announce the next window."}
                  </Text>
                </View>
                <Badge label={{ draft: "Draft", submitted: "Awaiting approval", approved: "Approved", rejected: "Returned" }[status]}
                  variant={{ draft: "gray", submitted: "blue", approved: "green", rejected: "red" }[status] as any} />
              </View>
              {ctx.registration?.status === "rejected" && ctx.registration.decision_note ? (
                <Text variant="caption" color="secondary" style={{ marginTop: spacing[2] }}>Adviser: {ctx.registration.decision_note}</Text>
              ) : null}
            </Card>

            {/* Credit meter + fees */}
            <Card>
              <View style={layout.rowBetween}>
                <Text variant="label" weight="semibold" color="primary">Credits</Text>
                <Text variant="label" weight="bold" style={{ color: credits > ctx.rules.max_credits || credits < ctx.rules.min_credits ? colors.status.warning : colors.status.success }}>
                  {credits} / {ctx.rules.min_credits}–{ctx.rules.max_credits}
                </Text>
              </View>
              <View style={{ height: 6, borderRadius: radius.full, backgroundColor: colors.border.DEFAULT, marginTop: spacing[2], overflow: "hidden" }}>
                <View style={{ height: "100%", width: `${Math.min(100, (credits / Math.max(1, ctx.rules.max_credits)) * 100)}%` as any,
                  backgroundColor: credits > ctx.rules.max_credits ? colors.status.error : brand.blue }} />
              </View>
              {ctx.rules.max_credits > ctx.rules.base_max_credits ? (
                <Text variant="micro" color="muted" style={{ marginTop: spacing[1] }}>Includes approved extra credits.</Text>
              ) : null}
              <View style={{ marginTop: spacing[3], gap: spacing[1] }}>
                <Text variant="label" weight="semibold" color="primary">Fee clearance</Text>
                {ctx.fee_clearance.items.length === 0 ? <Text variant="caption" color="muted">No fees are required before registering.</Text> :
                  ctx.fee_clearance.items.map((f) => (
                    <View key={f.fee_type_id} style={[layout.rowBetween]}>
                      <Text variant="caption" color="secondary">{f.name ?? "Fee"}</Text>
                      <Badge label={f.paid ? "Paid" : "Unpaid"} variant={f.paid ? "green" : "amber"} size="xs" />
                    </View>
                  ))}
                {!ctx.fee_clearance.cleared ? (
                  <View style={{ alignSelf: "flex-start", marginTop: spacing[1] }}>
                    <Button label="Pay fees" size="sm" variant="ghost" onPress={() => router.push("/(tenant)/(student)/payments" as any)} />
                  </View>
                ) : null}
              </View>
            </Card>

            {/* Courses */}
            <Card>
              <View style={[layout.rowBetween, { marginBottom: spacing[3] }]}>
                <Text variant="subtitle" color="primary">Courses</Text>
                <Button label={showAll ? "My programme only" : "Show all courses"} size="sm" variant="ghost" onPress={() => setShowAll(!showAll)} />
              </View>
              {visible.length === 0 ? <Text variant="caption" color="muted">No courses are offered for this period yet.</Text> : visible.map((c) => {
                const on = chosen.has(c.id);
                const blocked = c.passed ? "Passed" : c.prereq_missing.length ? `Needs ${c.prereq_missing.join(", ")}` :
                  c.places_left !== null && c.places_left <= 0 && !on ? "Full" : null;
                const warn = problemFor(c.id) ?? (on && clashes.has(c.id) ? `Clashes with ${clashes.get(c.id)}` : null);
                return (
                  <Pressable key={c.id} onPress={() => !blocked && toggle(c)} disabled={!editable || !!blocked}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: !editable || !!blocked }}
                    style={[layout.row, { gap: spacing[3], paddingVertical: spacing[3], borderBottomWidth: 1, borderBottomColor: colors.border.subtle, opacity: blocked ? 0.55 : 1 }]}>
                    <View style={{ width: 20, height: 20, borderRadius: radius.xs, borderWidth: 2, alignItems: "center", justifyContent: "center",
                      borderColor: on ? brand.blue : colors.border.strong, backgroundColor: on ? brand.blue : "transparent" }}>
                      {on ? <Icon name="ui-check" size="xs" color={colors.text.inverse} /> : null}
                    </View>
                    <View style={layout.fill}>
                      <Text variant="label" weight="semibold" color="primary">{c.code} · {c.name}</Text>
                      <View style={[layout.row, { gap: spacing[1], flexWrap: "wrap", marginTop: spacing[1] }]}>
                        {c.compulsory ? <Badge label="Required" variant="indigo" size="xs" /> : null}
                        {c.is_elective ? <Badge label="Elective" variant="gray" size="xs" /> : null}
                        {c.carry_over ? <Badge label="Carry-over" variant="amber" size="xs" /> : null}
                        {c.places_left !== null && c.places_left > 0 ? <Badge label={`${c.places_left} places left`} variant="outline" size="xs" /> : null}
                        {blocked ? <Badge label={blocked} variant="gray" size="xs" /> : null}
                      </View>
                      {warn ? <Text variant="micro" style={{ color: colors.status.error, marginTop: spacing[1] }}>{warn}</Text> : null}
                    </View>
                    <Text variant="label" weight="bold" color="primary">{c.credits}</Text>
                  </Pressable>
                );
              })}
            </Card>

            {problems.filter((p) => !p.course_id).map((p) => (
              <Card key={p.code} variant="warning"><Text variant="caption" style={{ color: colors.status.warning }}>{p.message}</Text></Card>
            ))}

            <View style={[layout.row, { gap: spacing[2], flexWrap: "wrap" }]}>
              {editable ? (
                <>
                  <Button label="Save draft" variant="ghost" loading={busy === "save"} onPress={() => save(false)} />
                  <Button label={ctx.rules.requires_approval ? "Submit for approval" : "Submit registration"} variant="primary"
                    loading={busy === "submit"} disabled={!chosen.size || clashes.size > 0} onPress={() => save(true)} />
                </>
              ) : null}
              {chosen.size ? <Button label={status === "approved" ? "Print course form" : "Preview course form"} variant={status === "approved" ? "primary" : "ghost"}
                loading={busy === "print"} onPress={printForm} /> : null}
              {locked && ctx.add_drop_window ? (
                <Button label="Request add/drop" variant="ghost" onPress={() => router.push("/(tenant)/(student)/requests?type=add_drop" as any)} />
              ) : null}
            </View>
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
