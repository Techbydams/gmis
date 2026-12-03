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
import { TenantProvider }          from "@/context/TenantContext";
import { ToastProvider }           from "@/components/ui";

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
          <ToastProvider>
            <AppContent />
          </ToastProvider>
        </TenantProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
