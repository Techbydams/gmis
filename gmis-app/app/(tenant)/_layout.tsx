// ============================================================
// GMIS — Tenant Layout  (FIXED — full role-based routing)
// Route: /(tenant)/_layout.tsx
//
// WHAT WAS BROKEN:
//   AuthGate only checked `if (!user) → /login`.
//   After login every user just got <Slot /> with no redirect.
//   Lecturers, admins and parents were stuck with no dashboard.
//
// HOW IT'S FIXED:
//   Uses useSegments() — the correct Expo Router API.
//   usePathname() strips group names so "(student)" becomes "".
//   useSegments() keeps them: ["(tenant)", "(student)", "dashboard"]
//   This lets us:
//     1. Detect public paths  (login, signup, setup, admin-login)
//     2. Redirect after login → correct role dashboard
//     3. Block cross-role access (student can't reach /(admin)/*)
//
// ROLE → DASHBOARD MAP:
//   student  → /(tenant)/(student)/dashboard
//   admin    → /(tenant)/(admin)/dashboard
//   lecturer → /(tenant)/(lecturer)/dashboard
//   parent   → /(tenant)/(parent)/dashboard
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useRef }            from "react";
import { Slot, useRouter, useSegments, usePathname } from "expo-router";
import { View }                         from "react-native";
import { EmptyState }                   from "@/components/ui";
import { PortalLoader }                 from "@/components/app/PortalLoader";
import { PageMeta }                     from "@/components/app/PageMeta";
import { InstallPrompt }                from "@/components/app/InstallPrompt";
import { SchoolPwaMeta }                from "@/components/app/SchoolPwaMeta";
import { Text }                         from "@/components/ui/Text";
import { useTenant }                    from "@/context/TenantContext";
import { AuthProvider, useAuth }        from "@/context/AuthContext";
import { useTheme }                     from "@/context/ThemeContext";
import { FEATURE_KEYS, featureKeyForTenantSegments, isFeatureEnabledForTenant } from "@/lib/features";
import { layout }                       from "@/styles/shared";
import { spacing }                      from "@/theme/tokens";
import { registerForPushNotifications } from "@/lib/notifications";
import { useT }                         from "@/lib/i18n";

// ── Constants ──────────────────────────────────────────────
// Pages inside /(tenant)/ that don't require auth
const PUBLIC_SEGMENTS = new Set(["login", "admin-login", "signup", "setup", "forgot-password", "verify-form", "set-password", "reset-password"]);
// Public pages a signed-in user may also open without being sent to their dashboard.
const OPEN_TO_ALL = new Set(["verify-form", "set-password", "reset-password"]);

// Where each role goes after login
const ROLE_DASHBOARDS: Record<string, string> = {
  student:  "/(tenant)/(student)/dashboard",
  admin:    "/(tenant)/(admin)/dashboard",
  lecturer: "/(tenant)/(lecturer)/dashboard",
  parent:   "/(tenant)/(parent)/dashboard",
};

// The route group each role belongs to
// Used to block cross-role navigation
const ROLE_GROUPS: Record<string, string> = {
  student:  "(student)",
  admin:    "(admin)",
  lecturer: "(lecturer)",
  parent:   "(parent)",
};

// ── Auth Gate (inner — has AuthContext) ────────────────────
const BILLING_ROUTE = "/(tenant)/(admin)/billing";

function PortalUnavailable({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const { colors } = useTheme();
  const { t }      = useT();
  return (
    <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary, paddingHorizontal: spacing[6] }]}>
      <EmptyState
        icon="status-info"
        title={t("portal.unavailable.title")}
        description={t("portal.unavailable.body")}
        actionLabel={t("auth.sign_out")}
        onAction={() => { void onSignOut(); }}
      />
    </View>
  );
}

function AuthGate() {
  const { user, loading, signOut } = useAuth();
  const { tenant }         = useTenant();
  const router             = useRouter();
  const segments           = useSegments();
  const { colors }         = useTheme();
  const registeredRef      = useRef(false);

  // Register for push notifications once after login
  useEffect(() => {
    if (!user || registeredRef.current) return;
    registeredRef.current = true;
    registerForPushNotifications().then((token) => {
      if (__DEV__ && token) console.log("[GMIS] Push token registered");
      // TODO: Store token in tenant DB (students/lecturers.push_token)
      // when that column is added to the schema.
    });
  }, [user]);

  useEffect(() => {
    if (loading) return;

    // segments looks like: ["(tenant)", "login"]
    //                  or: ["(tenant)", "(student)", "dashboard"]
    //                  or: ["(tenant)", "(admin)", "academic"]
    const afterTenant = (segments as string[])[1];

    // Is the user on a public page (login, signup, etc.)?
    const onPublicPage = !afterTenant || PUBLIC_SEGMENTS.has(afterTenant);

    // ── NOT logged in ──────────────────────────────────────
    if (!user) {
      if (!onPublicPage) {
        // Protected page with no session → send to login
        router.replace("/(tenant)/login");
      }
      // On public page with no session → just show it
      return;
    }

    // ── LOGGED IN on a public/login page ──────────────────
    // e.g. user is already signed in but hits /login again
    if (onPublicPage && !OPEN_TO_ALL.has(afterTenant ?? "")) {
      const dashboard = ROLE_DASHBOARDS[user.role] ?? ROLE_DASHBOARDS.student;
      router.replace(dashboard as any);
      return;
    }

    // ── CROSS-ROLE GUARD ──────────────────────────────────
    // afterTenant is now a group like "(student)", "(admin)", etc.
    // If it doesn't match this user's expected group, kick them out.
    const expectedGroup = ROLE_GROUPS[user.role];
    if (
      expectedGroup &&
      afterTenant &&
      afterTenant.startsWith("(") &&          // it's a role group, not a page name
      afterTenant !== expectedGroup
    ) {
      // e.g. student trying to access /(admin)/* → redirect to student dashboard
      const dashboard = ROLE_DASHBOARDS[user.role] ?? ROLE_DASHBOARDS.student;
      router.replace(dashboard as any);
      return;
    }

    // ── PORTAL RESTRICTED (0013) ──────────────────────────
    // Admins are held on the billing page until the portal reopens.
    // Everyone else gets a neutral notice (rendered below), never a reason.
    if (tenant?.portalAccess === "restricted" && user.role === "admin" && (segments as string[])[2] !== "billing") {
      router.replace(BILLING_ROUTE as any);
      return;
    }

    // All good — user is authenticated, on the right section
  }, [user, loading, segments, tenant?.portalAccess]);

  const afterTenant = (segments as string[])[1];
  const onPublicPage = !afterTenant || PUBLIC_SEGMENTS.has(afterTenant);
  const requiredFeature = featureKeyForTenantSegments(segments as string[]);
  const isParentPortalDisabled =
    user?.role === "parent" && !isFeatureEnabledForTenant(tenant, FEATURE_KEYS.PARENT_PORTAL);
  const isFeatureBlocked =
    Boolean(user) &&
    !onPublicPage &&
    (isParentPortalDisabled || !isFeatureEnabledForTenant(tenant, requiredFeature));

  // ── Loading state ──────────────────────────────────────
  if (loading) {
    return (
      <PortalLoader name={tenant?.name} logoUrl={tenant?.logo_url} label="Signing you in" />
    );
  }

  if (isFeatureBlocked && user) {
    const dashboard = ROLE_DASHBOARDS[user.role] ?? ROLE_DASHBOARDS.student;
    return (
      <View style={[layout.fill, layout.centred, { backgroundColor: colors.bg.primary, paddingHorizontal: spacing[6] }]}>
        <EmptyState
          icon="status-locked"
          title="Module unavailable"
          description={
            isParentPortalDisabled
              ? "The Parent Portal is currently disabled for this institution."
              : "This module is disabled for your institution. Contact your administrator."
          }
          actionLabel={isParentPortalDisabled ? undefined : "Go to Dashboard"}
          onAction={isParentPortalDisabled ? undefined : () => router.replace(dashboard as any)}
        />
      </View>
    );
  }

  // ── Portal restricted: neutral notice for everyone but admins ─
  // Students, staff and parents must not learn anything about the
  // school's GMIS billing, so the copy is the same for every cause.
  if (user && !onPublicPage && tenant?.portalAccess === "restricted" && user.role !== "admin") {
    return <PortalUnavailable onSignOut={signOut} />;
  }

  // ── Not logged in on a public page (e.g. /login itself) ─
  // Render the page — it will handle its own UI
  if (!user) {
    return <Slot />;
  }

  // ── Logged in → render requested page ─────────────────
  return <Slot />;
}

// ── Tenant Layout (outer — provides AuthContext) ──────────
export default function TenantLayout() {
  const { tenantClient, loading, slug, error } = useTenant();
  const pathname = usePathname();
  const router   = useRouter();
  const { colors } = useTheme();

  useEffect(() => {
    if (!loading && (!slug || error)) {
      // No tenant context → send to institution search
      router.replace("/find-school");
    }
  }, [loading, slug, error]);

  // Waiting for tenant resolution
  if (loading || !tenantClient) {
    return (
      <>
        <PageMeta index={pathname === "/login"} title="School portal sign-in — GMIS"
          description="Sign in to your school's GMIS portal for results, timetable, fees, attendance and notices." />
        <PortalLoader label="Connecting to your school" />
      </>
    );
  }

  // Tenant found → wrap with AuthProvider then gate
  return (
    <AuthProvider>
      <AuthGate />
      <InstallPrompt />
      <SchoolPwaMeta />
    </AuthProvider>
  );
}
