/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { View, ScrollView, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { useAuth }   from "@/context/AuthContext";
import { useTenant } from "@/context/TenantContext";
import { Text }      from "@/components/ui/Text";
import { Icon, type IconName } from "@/components/ui/Icon";
import { AppShell }  from "@/components/layout";
import { useTheme }  from "@/context/ThemeContext";
import { ROUTE_FEATURE_MAP, isFeatureEnabledForTenant } from "@/lib/features";
import { brand, spacing, radius, fontWeight } from "@/theme/tokens";
import { layout }    from "@/styles/shared";

const MORE_ITEMS: { label: string; icon: IconName; href: string; description: string }[] = [
  { label: "School Structure", icon: "academic-faculty", href: "/(tenant)/(admin)/structure", description: "Stages, classes, arms, subjects & templates" },
  { label: "Report Cards",  icon: "academic-result", href: "/(tenant)/(admin)/report-cards", description: "Generate, comment, publish & print" },
  { label: "Promotions",    icon: "ui-forward",      href: "/(tenant)/(admin)/promotions",   description: "End-of-year promotion & graduation" },
  { label: "Teaching Allocations", icon: "user-lecturer", href: "/(tenant)/(admin)/allocations", description: "Class & subject teachers per class" },
  { label: "Rooms",         icon: "nav-timetable",   href: "/(tenant)/(admin)/rooms",        description: "Rooms for clash-free timetables" },
  { label: "Staff Attendance", icon: "nav-attendance", href: "/(tenant)/(admin)/staff-attendance", description: "Daily staff register" },
  { label: "Attendance Devices", icon: "nav-attendance", href: "/(tenant)/(admin)/attendance-devices", description: "Late cutoff & biometric readers" },
  { label: "Grading",       icon: "academic-gpa",    href: "/(tenant)/(admin)/grading",      description: "Scales, assessments & distinctions" },
  { label: "Results",       icon: "nav-results",   href: "/(tenant)/(admin)/results",       description: "Manage and publish results"        },
  { label: "Timetable",     icon: "nav-timetable", href: "/(tenant)/(admin)/timetable",     description: "Class schedule management"         },
  { label: "Fees",          icon: "nav-fees",      href: "/(tenant)/(admin)/fees",          description: "Fee structure & payments"          },
  { label: "ID Cards",      icon: "nav-idcards",   href: "/(tenant)/(admin)/idcards",       description: "Student ID card management"        },
  { label: "Elections",     icon: "nav-elections", href: "/(tenant)/(admin)/elections",     description: "SUG elections setup"               },
  { label: "News",          icon: "nav-news",      href: "/(tenant)/(admin)/news",          description: "Announcements & notifications"     },
  { label: "Transactions",  icon: "nav-paystack",  href: "/(tenant)/(admin)/paystack",      description: "Online payment transactions"       },
  { label: "Registration approvals", icon: "nav-courses", href: "/(tenant)/(admin)/registration-approvals", description: "Course registrations & requests to decide" },
  { label: "Registration setup", icon: "nav-settings", href: "/(tenant)/(admin)/registration-setup", description: "Windows, credit rules, advisers, prerequisites" },
  { label: "Bank transfers", icon: "nav-payments", href: "/(tenant)/(admin)/transfers",     description: "Approve uploaded payment receipts" },
  { label: "Payment gateways", icon: "nav-settings", href: "/(tenant)/(admin)/payment-gateway", description: "Paystack, Flutterwave, Stripe, bank transfer" },
  { label: "Notifications", icon: "ui-bell",       href: "/(tenant)/(admin)/notifications", description: "All system notifications"          },
  { label: "Settings",      icon: "nav-settings",  href: "/(tenant)/(admin)/settings",      description: "School settings & configuration"   },
];

export default function AdminMore() {
  const router            = useRouter();
  const { user, signOut } = useAuth();
  const { tenant }        = useTenant();
  const { colors }        = useTheme();

  const shellUser = { name: user?.email || "Admin", role: "admin" as const };
  const visibleItems = MORE_ITEMS.filter((item) =>
    isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[item.href]),
  );

  return (
    <AppShell
      role="admin"
      user={shellUser}
      schoolName={tenant?.name || ""}
      pageTitle="More"
      onLogout={async () => { await signOut(); router.replace("/(tenant)/login"); }}
    >
      <ScrollView
        style={[layout.fill, { backgroundColor: colors.bg.primary }]}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <Text variant="heading" color="primary" style={{ marginBottom: spacing[1] }}>More</Text>
        <Text variant="caption" color="muted" style={{ marginBottom: spacing[5] }}>Admin tools & settings</Text>

        {visibleItems.map((item) => (
          <TouchableOpacity
            key={item.href}
            onPress={() => router.push(item.href as any)}
            activeOpacity={0.75}
            style={[styles.row, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}
          >
            <View style={[styles.iconBox, { backgroundColor: brand.goldAlpha10 }]}>
              <Icon name={item.icon} size="md" color={brand.gold} />
            </View>
            <View style={layout.fill}>
              <Text variant="label" weight="semibold" color="primary">{item.label}</Text>
              <Text variant="caption" color="muted">{item.description}</Text>
            </View>
            <Icon name="ui-forward" size="sm" color={colors.text.muted} />
          </TouchableOpacity>
        ))}

        <TouchableOpacity
          onPress={async () => { await signOut(); router.replace("/(tenant)/login"); }}
          activeOpacity={0.75}
          style={[styles.row, { backgroundColor: colors.status.errorBg, borderColor: colors.status.errorBorder, marginTop: spacing[4] }]}
        >
          <View style={[styles.iconBox, { backgroundColor: colors.status.errorBg }]}>
            <Icon name="auth-logout" size="md" color={colors.status.error} />
          </View>
          <Text variant="label" weight="semibold" color="error">Sign out</Text>
        </TouchableOpacity>
      </ScrollView>
    </AppShell>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing[5], gap: spacing[3] },
  row: {
    flexDirection: "row", alignItems: "center",
    gap: spacing[4], padding: spacing[4],
    borderRadius: radius.xl, borderWidth: 1,
  },
  iconBox: {
    width: spacing[10], height: spacing[10],
    borderRadius: radius.lg, alignItems: "center", justifyContent: "center",
  },
});
