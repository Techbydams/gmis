// ============================================================
// GMIS — App Shell (Native-first)
//
// Mobile: No PageHeader. Each screen owns its own top bar.
//         Drawer triggered via DrawerContext → useDrawer().
// Desktop: Sidebar layout, no bottom nav.
//
// Context: DrawerContext.openDrawer() is provided to all
//          children so any screen can open the nav drawer.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState } from "react";
import { View, StyleSheet, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, usePathname } from "expo-router";
import { Sidebar }       from "./Sidebar";
import { BottomNav, BOTTOM_BAR_SPACE } from "./BottomNav";
import Reanimated, { FadeInDown } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { PageMeta } from "@/components/app/PageMeta";
import { PageHeader }    from "./PageHeader";
import { DrawerOverlay } from "./DrawerOverlay";
import {
  studentNav, adminNav, lecturerNav, parentNav,
} from "./Sidebar";
import {
  studentBottomNav, adminBottomNav, lecturerBottomNav, parentBottomNav,
} from "./BottomNav";
import { useTheme }      from "@/context/ThemeContext";
import { useTerminology } from "@/hooks/useTerminology";
import { adaptStudentNav } from "@/lib/studentExperience";
import { useTenant }     from "@/context/TenantContext";
import { useResponsive } from "@/lib/responsive";
import { ROUTE_FEATURE_MAP, isFeatureEnabledForTenant } from "@/lib/features";
import { DrawerContext } from "@/context/DrawerContext";
import { layout }        from "@/styles/shared";
import type { NavItem, SidebarUser } from "./Sidebar";

type AppRole = "student" | "lecturer" | "admin" | "parent";

export interface AppShellUser extends SidebarUser {}

interface AppShellProps {
  role:           AppRole;
  user:           AppShellUser;
  schoolName:     string;
  schoolLogoUrl?: string | null;
  /** Used only on desktop sidebar. Mobile screens own their top bar. */
  pageTitle?:     string;
  pageSubtitle?:  string;
  showBack?:      boolean;
  onBack?:        () => void;
  headerRight?:   React.ReactNode;
  onLogout?:      () => void;
  /** Show GMIS logo in desktop sidebar header */
  showLogo?:      boolean;
  /**
   * Web scrolling. "page" (default): the whole document scrolls, so mobile
   * browsers collapse their address bar and the app fills the screen (also
   * as an installed PWA). "inner": fixed-height screen with its own scroll
   * area, for chat-style screens whose input must stay pinned at the bottom.
   */
  scroll?:        "page" | "inner";
  children:       React.ReactNode;
}

const sidebarNavMap: Record<AppRole, NavItem[]> = {
  student:  studentNav,
  lecturer: lecturerNav,
  admin:    adminNav,
  parent:   parentNav,
};

const bottomNavMap: Record<AppRole, any[]> = {
  student:  studentBottomNav,
  lecturer: lecturerBottomNav,
  admin:    adminBottomNav,
  parent:   parentBottomNav,
};

export function AppShell({
  role,
  user,
  schoolName,
  schoolLogoUrl,
  pageTitle    = "",
  pageSubtitle,
  showBack     = false,
  onBack,
  headerRight,
  onLogout,
  showLogo     = false,
  scroll       = "page",
  children,
}: AppShellProps) {
  const router                         = useRouter();
  const { colors }                     = useTheme();
  const { tenant }                     = useTenant();
  const { showSidebar, showBottomNav } = useResponsive();
  const insets  = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [drawerOpen, setDrawerOpen]    = useState(false);

  // Learners see only the screens that fit their kind of institution, in its words.
  const { terms, k12 } = useTerminology();
  const sidebarItems = role === "student" ? adaptStudentNav(sidebarNavMap[role], terms, k12) : sidebarNavMap[role];
  const visibleSidebarItems = sidebarItems.filter((item) =>
    isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[item.href]),
  );
  const bottomItems = role === "student" ? adaptStudentNav(bottomNavMap[role], terms, k12, true) : bottomNavMap[role];
  const visibleBottomItems = bottomItems.filter((item) =>
    item.label === "More" || isFeatureEnabledForTenant(tenant, ROUTE_FEATURE_MAP[item.href]),
  );

  // Back arrow only on inner pages. Tab roots (bottom-nav items, the dashboard)
  // have nowhere sensible to go back to; with no history, back goes home.
  const pathname = usePathname();
  const strip    = (h: string) => h.replace(/\/\([^)]+\)/g, "") || "/";
  const isRoot   = visibleBottomItems.some((i) => strip(i.href) === pathname) || /\/dashboard$/.test(pathname);
  const goBack   = onBack ?? (() => {
    if (router.canGoBack()) router.back();
    else router.replace((role === "student" ? "/(tenant)/(student)/dashboard" : `/(tenant)/(${role})/dashboard`) as any);
  });

  const handleNavigate = (path: string) => {
    router.push(path as any);
  };

  const doc = Platform.OS === "web" && scroll === "page";

  return (
    <DrawerContext.Provider value={{ openDrawer: () => setDrawerOpen(true) }}>
      <SafeAreaView
        nativeID={doc ? "gm-app" : undefined}
        style={[styles.root, { backgroundColor: colors.bg.primary }, doc && (web.grow as any)]}
        edges={showSidebar ? ["top", "bottom"] : ["bottom"]}
      >
        <PageMeta title={`${pageTitle || "Dashboard"} — ${schoolName || "GMIS"}`} />
        {/* Main layout row */}
        <View style={[layout.fillRow, styles.inner, doc && (web.growRow as any)]}>

          {/* Desktop sidebar — only when showSidebar (sticky while the page scrolls) */}
          {showSidebar && (
            <View style={doc ? (web.stickySide as any) : undefined}>
              <Sidebar
                items={visibleSidebarItems}
                user={user}
                schoolName={schoolName}
                schoolLogoUrl={schoolLogoUrl}
                onLogout={onLogout}
              />
            </View>
          )}

          {/* Main content column */}
          <View style={[layout.fillCol, styles.main, doc && (web.main as any)]}>

            {/* Page header — sticky glass bar while the page scrolls */}
            {pageTitle ? (
              <View style={doc ? (web.stickyHead as any) : undefined}>
                <PageHeader
                  title={pageTitle}
                  subtitle={pageSubtitle}
                  showBack={showBack || (!showSidebar && !isRoot)}
                  onBack={goBack}
                  rightSlot={headerRight}
                  showLogo={showLogo}
                />
              </View>
            ) : null}

            {/* Page content — gentle entrance on every navigation */}
            <Reanimated.View entering={reduced ? undefined : FadeInDown.duration(260)} style={[layout.fillCol, doc && (web.grow as any)]}>
              {children}
              {doc && showBottomNav ? <View style={{ height: BOTTOM_BAR_SPACE + insets.bottom }} /> : null}
            </Reanimated.View>

            {/* Mobile bottom nav — floating glass bar */}
            {showBottomNav && (
              <BottomNav items={visibleBottomItems} />
            )}
          </View>
        </View>

        {/* Mobile drawer — absolute overlay, same tree */}
        {!showSidebar && (
          <DrawerOverlay
            visible={drawerOpen}
            onClose={() => setDrawerOpen(false)}
            onNavigate={handleNavigate}
            items={visibleSidebarItems}
            user={user}
            schoolName={schoolName}
            schoolLogoUrl={schoolLogoUrl}
            onLogout={onLogout}
          />
        )}
      </SafeAreaView>
    </DrawerContext.Provider>
  );
}

// Web-only layout for document scrolling (see `scroll` prop).
const web = {
  grow:       { flexGrow: 0, flexShrink: 0, flexBasis: "auto", minHeight: "100dvh" },
  growRow:    { flexGrow: 0, flexShrink: 0, flexBasis: "auto", alignItems: "flex-start", minHeight: "100dvh" },
  main:       { overflow: "visible", minHeight: "100dvh", alignSelf: "stretch" },
  stickySide: { position: "sticky", top: 0, height: "100dvh", alignSelf: "flex-start", zIndex: 30 },
  stickyHead: { position: "sticky", top: 0, zIndex: 40 },
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  inner: {
    flex: 1,
  },
  main: {
    flex:     1,
    overflow: "hidden",
  },
});
