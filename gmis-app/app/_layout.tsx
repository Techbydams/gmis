// ============================================================
// GMIS — Root Layout
// SafeAreaProvider MUST wrap everything for mobile safe areas.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import "../global.css";
import { Stack }      from "expo-router";
import { StatusBar }  from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ThemeProvider, useTheme } from "@/context/ThemeContext";
import { TenantProvider, useTenant } from "@/context/TenantContext";
import { ToastProvider }           from "@/components/ui";
import { LocalizationProvider }    from "@/lib/i18n";
import type { ReactNode }          from "react";

// Language: institution default (org_settings.default_language) → English.
// A per-user preference can override via useT().changeLanguage().
function InstitutionLocalization({ children }: { children: ReactNode }) {
  const { tenant } = useTenant();
  return (
    <LocalizationProvider language={tenant?.config?.defaultLanguage ?? "en"}>
      {children}
    </LocalizationProvider>
  );
}

function AppContent() {
  const { isDark } = useTheme();
  return (
    <>
      {/* SDK 58: expo-status-bar no longer accepts backgroundColor (edge-to-edge is default) */}
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack id={undefined} screenOptions={{ headerShown: false }} />
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <TenantProvider>
          <InstitutionLocalization>
            <ToastProvider>
              <AppContent />
            </ToastProvider>
          </InstitutionLocalization>
        </TenantProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
