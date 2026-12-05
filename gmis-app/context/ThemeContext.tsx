// ============================================================
// GMIS — Theme Context
// Wraps NativeWind's color scheme system with AsyncStorage
// persistence so the user's choice survives app restarts.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  type ReactNode,
} from "react";
import { useColorScheme } from "nativewind";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { dark, light } from "@/theme/tokens";

type ThemeMode = "dark" | "light";

const STORAGE_KEY = "gmis:theme";

// The full colour set available to any component
export type ThemeColors = typeof dark | typeof light;

interface ThemeContextValue {
  theme:        ThemeMode;
  isDark:       boolean;
  colors:       ThemeColors;
  toggleTheme:  () => void;
  setTheme:     (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { setColorScheme } = useColorScheme();

  // Light only for now (product decision, Dec 2026): dark theme is stripped
  // from every dashboard. The toggle API stays so callers keep compiling, but
  // it no longer switches. Restore the saved-preference logic to bring dark back.
  useEffect(() => {
    setColorScheme("light");
    AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  }, []);

  const isDark  = false;
  const theme   = "light" as const;
  const colors  = light;

  const toggleTheme = useCallback(() => {}, []);
  const setTheme = useCallback((_mode: ThemeMode) => {}, []);

  return (
    <ThemeContext.Provider value={{ theme, isDark, colors, toggleTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

// ── Hooks ──────────────────────────────────────────────────

/** Returns the current theme mode, toggle function, and full colour set */
export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}

/** Shorthand — returns only the colour set for the current theme */
export function useThemeColors(): ThemeColors {
  return useTheme().colors;
}
