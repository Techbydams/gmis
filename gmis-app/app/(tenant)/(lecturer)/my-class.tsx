/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(tenant)/(lecturer)/my-class — class teacher view: roster of the
// classes they lead, and report cards (generate, comments, conduct ratings).

import { useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useTerminology } from "@/hooks/useTerminology";
import { AppShell } from "@/components/layout";
import { Card, Text } from "@/components/ui";
import { spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";
import { EmptyNote } from "@/components/academic/shared";
import { ReportCardsBoard } from "@/components/reports/ReportCardsBoard";
import { UpgradeNotice } from "@/components/reports/UpgradeNotice";
import { DailyRegister } from "@/components/attendance/DailyRegister";
import { hasReportCards, loadPeriodOptions, loadSectionOptions, type Option } from "@/lib/reports/options";
import { PremiumSkeleton } from "@/components/premium/Kit";

export default function MyClass() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const { tenant, tenantDb: db } = useTenant();
  const { colors } = useTheme();
  const { pagePadding } = useResponsive();
  const { terms } = useTerminology();
  const [state, setState] = useState<"loading" | "upgrade" | "ready">("loading");
  const [name, setName] = useState("");
  const [sections, setSections] = useState<Option[]>([]);
  const [periods, setPeriods] = useState<Option[]>([]);
  const [roster, setRoster] = useState<{ id: string; name: string; identifier: string }[]>([]);

  useEffect(() => {
    if (!db || !user) return;
    (async () => {
      if (!(await hasReportCards(db))) { setState("upgrade"); return; }
      const { data: lec } = await db.from("lecturers").select("id, full_name").eq("supabase_uid", user.id).maybeSingle();
      setName((lec as any)?.full_name ?? "");
      const [s, p] = await Promise.all([loadSectionOptions(db, { lecturerId: (lec as any)?.id ?? null }), loadPeriodOptions(db)]);
      setSections(s); setPeriods(p);
      const current = s.find((x) => x.current) ?? s[0];
      if (current) {
        const { data } = await db.from("student_enrollments")
          .select("student_id, roll_number, students(first_name, last_name, admission_number, matric_number)")
          .eq("class_section_id", current.value).eq("is_current", true);
        setRoster(((data ?? []) as any[]).map((r) => ({
          id: r.student_id,
          name: `${r.students?.first_name ?? ""} ${r.students?.last_name ?? ""}`.trim(),
          identifier: r.students?.admission_number || r.students?.matric_number || "",
        })).sort((a, b) => a.name.localeCompare(b.name)));
      }
      setState("ready");
    })();
  }, [db, user]);

  return (
    <AppShell role="lecturer" user={{ name: name || "Teacher", role: "lecturer" }} schoolName={tenant?.name || ""}
      pageTitle={`My ${terms.section.toLowerCase()}`} onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={[layout.fill, { backgroundColor: colors.bg.primary }]} contentContainerStyle={{ padding: pagePadding, gap: spacing[4] }}>
        {state === "loading" || !db ? <PremiumSkeleton /> : state === "upgrade" ? <UpgradeNotice feature={terms.resultPlural} /> : sections.length === 0 ? (
          <Card><EmptyNote icon="nav-students" text={`You aren't the class ${terms.educator.toLowerCase()} of any ${terms.section.toLowerCase()}.`} /></Card>
        ) : (
          <>
            <Card>
              <Text variant="subtitle" color="primary">{sections.find((s) => s.current)?.label ?? sections[0].label}</Text>
              <Text variant="caption" color="muted" style={{ marginBottom: spacing[2] }}>{roster.length} {terms.learnerPlural.toLowerCase()}</Text>
              {roster.map((r) => (
                <Text key={r.id} variant="label" color="primary">{r.name} <Text variant="micro" color="muted">{r.identifier}</Text></Text>
              ))}
            </Card>
            {(() => { const sec = sections.find((s) => s.current) ?? sections[0]; return sec ? <DailyRegister db={db} sectionId={sec.value} roster={roster} /> : null; })()}
            <Text variant="title" color="primary">{terms.resultPlural}</Text>
            <ReportCardsBoard db={db} mode="teacher" sections={sections} periods={periods} />
          </>
        )}
        <View style={{ height: spacing[8] }} />
      </ScrollView>
    </AppShell>
  );
}
