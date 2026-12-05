// ============================================================
// GMIS — More (bottom-bar tab)
// Everything not on Home / Academics / Community, grouped and filtered by
// institution type (lib/studentExperience) and feature entitlements.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { View, ScrollView } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { useTerminology } from "@/hooks/useTerminology";
import { useStudentShellUser } from "@/hooks/useStudentShellUser";
import { useResponsive } from "@/lib/responsive";
import { AppShell } from "@/components/layout";
import type { IconName } from "@/components/ui/Icon";
import { ROUTE_FEATURE_MAP, isFeatureEnabledForTenant } from "@/lib/features";
import { STUDENT_ROUTES as R, isStudentRouteForSector } from "@/lib/studentExperience";
import { ListCard, ListItem, SectionHead, Reveal } from "@/components/premium/Kit";
import { light, spacing } from "@/theme/tokens";

type Item = { label: string; icon: IconName; href: string; hint: string };

export default function StudentMore() {
  const router = useRouter();
  const { signOut } = useAuth();
  const { tenant } = useTenant();
  const { terms, k12 } = useTerminology();
  const { pagePadding } = useResponsive();
  const shellUser = useStudentShellUser();
  const units = terms.unitPlural.toLowerCase();

  const groups: { title: string; items: Item[] }[] = [
    { title: "Academics", items: [
      { label: "Registration",            icon: "nav-approvals",   href: R.registration, hint: "Guided semester registration" },
      { label: `Register ${units}`,       icon: "nav-courses",     href: R.courses,      hint: `Add or drop ${units}` },
      { label: "Course form",             icon: "action-print",    href: R.courseForm,   hint: "Print your registration form" },
      { label: "Requests",                icon: "nav-approvals",   href: R.requests,     hint: "Add/drop, extra credit, deferment" },
      { label: terms.resultPlural,        icon: "nav-results",     href: k12 ? R.reportCards : R.results, hint: k12 ? `Termly ${terms.resultPlural.toLowerCase()}` : "Grades by semester" },
      { label: "Transcript",              icon: "academic-result", href: R.transcript,   hint: "Download your transcript" },
      { label: "Degree progress",         icon: "nav-gpa",         href: R.progress,     hint: "Credits and fee statement" },
      { label: `${terms.average} calculator`, icon: "nav-gpa",     href: R.gpa,          hint: "Simulate your grades" },
      { label: "Assignments",             icon: "content-file",    href: R.assignments,  hint: "Homework and submissions" },
      { label: "Timetable",               icon: "nav-timetable",   href: R.timetable,    hint: "Your weekly schedule" },
      { label: "Clearance",               icon: "nav-clearance",   href: R.clearance,    hint: "Track office sign-offs" },
      { label: "Attendance",              icon: "nav-attendance",  href: R.attendance,   hint: k12 ? "Daily register and fingerprint check-ins" : "Your lecture attendance" },
      { label: "QR attendance",           icon: "nav-attendance",  href: R.qr,           hint: "Scan in to lectures" },
    ] },
    { title: k12 ? "School life" : "Campus life", items: [
      { label: "Fees and payments",       icon: "nav-payments",    href: R.payments,     hint: "Pay and view receipts" },
      { label: "Messages",                icon: "nav-chat",        href: R.chat,         hint: k12 ? "Class messages" : "Course group chats" },
      { label: "Elections",               icon: "nav-voting",      href: R.voting,       hint: "Vote in student elections" },
      { label: k12 ? "School calendar" : "Calendar", icon: "nav-calendar", href: R.calendar, hint: "Term dates and events" },
      { label: k12 ? "Study helper" : "AI assistant", icon: "nav-ai", href: R.ai,          hint: "Help with your studies" },
    ] },
    { title: "Account", items: [
      { label: "Profile",                 icon: "user-student",    href: R.profile,      hint: "Your details and photo" },
      { label: "Notifications",           icon: "ui-bell",         href: R.notifications, hint: "All school notices" },
      { label: "Settings",                icon: "nav-settings",    href: R.settings,     hint: "Password and preferences" },
    ] },
  ];

  const visible = (i: Item) => isStudentRouteForSector(i.href, k12) && isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[i.href]);

  return (
    <AppShell role="student" user={shellUser} schoolName={tenant?.name || ""} schoolLogoUrl={tenant?.logo_url} pageTitle="More"
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}>
      <ScrollView style={{ backgroundColor: light.bg.primary }} contentContainerStyle={{ padding: pagePadding, gap: spacing[6], paddingBottom: spacing[12] }}>
        {groups.map((g, gi) => {
          const items = g.items.filter(visible);
          if (!items.length) return null;
          return (
            <Reveal key={g.title} index={gi}>
              <SectionHead title={g.title} />
              <ListCard>{items.map((i) => <ListItem key={i.href} icon={i.icon} title={i.label} subtitle={i.hint} onPress={() => router.push(i.href as any)} />)}</ListCard>
            </Reveal>
          );
        })}
        <ListCard>
          <ListItem icon="auth-logout" iconTone="bad" title="Sign out" onPress={async () => { await signOut(); router.replace("/(tenant)/login"); }} right={<View />} />
        </ListCard>
      </ScrollView>
    </AppShell>
  );
}
