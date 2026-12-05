// ============================================================
// GMIS — Bottom Navigation (Global Standard v2)
//
// Material Design 3 + Apple HIG compliant tab bar:
//  · 56dp active indicator pill — centered on icon only
//  · 48x48dp minimum touch targets
//  · Spring-animated sliding pill
//  · Subtle top shadow/elevation
//  · Safe-area aware for iOS home indicator
//  · Filled icon when active, outline when inactive
//  · Badge dot with border ring for clarity
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useState, useRef, useEffect } from "react";
import {
  Animated, View, TouchableOpacity, StyleSheet,
  Platform,
} from "react-native";
import { useRouter, usePathname } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { brand, light, marketing, spacing, radius } from "@/theme/tokens";

// ── Pill geometry (Material 3 spec) ───────────────────────
const TAB_H  = 56;   // total visible tab bar height (excl. safe area)

// ── Tab item types ─────────────────────────────────────────
export interface BottomNavItem {
  label:  string;
  icon:   IconName;
  href:   string;
  badge?: string | number;
}

// ── Role nav configs ───────────────────────────────────────
export const studentBottomNav: BottomNavItem[] = [
  { label: "Home",      icon: "nav-home",     href: "/(tenant)/(student)/dashboard" },
  { label: "Academics", icon: "nav-academic", href: "/(tenant)/(student)/academics" },
  { label: "Community", icon: "nav-social",   href: "/(tenant)/(student)/social"    },
  { label: "More",      icon: "ui-more-h",    href: "/(tenant)/(student)/more"      },
];

export const adminBottomNav: BottomNavItem[] = [
  { label: "Dashboard", icon: "nav-dashboard", href: "/(tenant)/(admin)/dashboard" },
  { label: "Approvals", icon: "nav-approvals", href: "/(tenant)/(admin)/approvals" },
  { label: "Students",  icon: "nav-students",  href: "/(tenant)/(admin)/students"  },
  { label: "Academic",  icon: "nav-academic",  href: "/(tenant)/(admin)/academic"  },
  { label: "More",      icon: "ui-menu",       href: "/(tenant)/(admin)/more"      },
];

export const lecturerBottomNav: BottomNavItem[] = [
  { label: "Home",    icon: "nav-home",       href: "/(tenant)/(lecturer)/dashboard"  },
  { label: "Courses", icon: "nav-courses",    href: "/(tenant)/(lecturer)/courses"    },
  { label: "Results", icon: "nav-results",    href: "/(tenant)/(lecturer)/results"    },
  { label: "Attend",  icon: "nav-attendance", href: "/(tenant)/(lecturer)/attendance" },
  { label: "More",    icon: "ui-menu",        href: "/(tenant)/(lecturer)/more"       },
];

export const parentBottomNav: BottomNavItem[] = [
  { label: "Home",     icon: "nav-home",     href: "/(tenant)/(parent)/dashboard" },
  { label: "Results",  icon: "nav-results",  href: "/(tenant)/(parent)/results"   },
  { label: "Payments", icon: "nav-payments", href: "/(tenant)/(parent)/payments"  },
  { label: "Calendar", icon: "nav-calendar", href: "/(tenant)/(parent)/calendar"  },
  { label: "More",     icon: "ui-menu",      href: "/(tenant)/(parent)/more"      },
];

// Strip Expo Router group segments so usePathname() output matches item hrefs.
// usePathname() returns "/dashboard" but item.href is "/(tenant)/(student)/dashboard".
function stripGroups(path: string): string {
  return path.replace(/\/\([^)]+\)/g, "") || "/";
}

// ── Component ──────────────────────────────────────────────
interface BottomNavProps {
  items: BottomNavItem[];
}

/** Height the floating bar occupies (excluding safe area); pages pad by this on web. */
export const BOTTOM_BAR_SPACE = 92;

/**
 * Floating glass tab bar (Dec 2026): a rounded, translucent pill that floats
 * above the content (web: content scrolls underneath, blurred through the
 * glass; it tucks away while scrolling down and returns on scroll up).
 * Sliding active pill, icon pop, safe-area aware on notched phones and PWAs.
 */
export function BottomNav({ items }: BottomNavProps) {
  const router   = useRouter();
  const pathname = usePathname();
  const insets   = useSafeAreaInsets();
  const web      = Platform.OS === "web";

  const [barWidth, setBarWidth] = useState(0);
  const pillX      = useRef(new Animated.Value(0)).current;
  const hide       = useRef(new Animated.Value(0)).current;
  const init       = useRef(false);
  const iconScales = useRef(items.map(() => new Animated.Value(1))).current;

  const strippedPathname = stripGroups(pathname);
  const activeIndex = items.findIndex((item) => {
    const stripped = stripGroups(item.href);
    return strippedPathname === stripped || strippedPathname.startsWith(stripped + "/");
  });
  const tabW = barWidth > 0 ? (barWidth - PAD * 2) / items.length : 0;

  useEffect(() => {
    if (!tabW || activeIndex < 0) return;
    const x = PAD + activeIndex * tabW;
    iconScales.forEach((sc, i) => Animated.spring(sc, { toValue: i === activeIndex ? 1.12 : 1, damping: 16, stiffness: 320, mass: 0.6, useNativeDriver: true }).start());
    if (!init.current) { pillX.setValue(x); init.current = true; }
    else Animated.spring(pillX, { toValue: x, damping: 22, stiffness: 280, mass: 0.8, useNativeDriver: true }).start();
  }, [pathname, tabW, activeIndex]);

  // Web: tuck away on scroll down, return on scroll up / near the top.
  useEffect(() => {
    if (!web || typeof window === "undefined") return;
    let last = window.scrollY, shown = true;
    const onScroll = () => {
      const y = window.scrollY, down = y > last + 6, up = y < last - 6;
      if ((down && y > 120 && shown) || ((up || y < 60) && !shown)) {
        shown = !shown;
        Animated.spring(hide, { toValue: shown ? 0 : 1, damping: 22, stiffness: 260, useNativeDriver: true }).start();
      }
      if (down || up) last = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [web]);

  const bottom = Math.max(insets.bottom, spacing[2]) + (web ? spacing[2] : 0);
  const translateY = hide.interpolate({ inputRange: [0, 1], outputRange: [0, TAB_H + bottom + 24] });

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[web ? (styles.fixedWrap as any) : styles.inlineWrap, { paddingBottom: bottom, transform: [{ translateY }] }]}
    >
      <View style={[styles.bar, web && (glassWeb as any)]} onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)} accessibilityRole="tablist">
        {activeIndex >= 0 && tabW > 0 && (
          <Animated.View pointerEvents="none" style={[styles.pill, { width: tabW, transform: [{ translateX: pillX }] }]} />
        )}
        {items.map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <TouchableOpacity key={item.href} onPress={() => router.push(item.href as any)} style={styles.tab} activeOpacity={0.8}
              accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={item.label}>
              <Animated.View style={{ transform: [{ scale: iconScales[idx] }] }}>
                <Icon name={item.icon} size="lg" color={active ? brand.blue : light.text.secondary} filled={active} />
                {item.badge != null && <View style={styles.badge} />}
              </Animated.View>
              <Text variant="micro" weight={active ? "bold" : "medium"} style={{ color: active ? brand.blue : light.text.secondary, marginTop: 2 }} numberOfLines={1}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </Animated.View>
  );
}

const PAD = 6;
const glassWeb = {
  backgroundColor: marketing.glassLight,
  backdropFilter: "blur(22px) saturate(180%)",
  WebkitBackdropFilter: "blur(22px) saturate(180%)",
};

const styles = StyleSheet.create({
  fixedWrap:  { position: "fixed" as any, left: 0, right: 0, bottom: 0, zIndex: 50, alignItems: "center", paddingHorizontal: spacing[3] },
  inlineWrap: { alignItems: "center", paddingHorizontal: spacing[3], paddingTop: spacing[1] },
  bar: {
    flexDirection: "row", width: "100%", maxWidth: 520, height: TAB_H + 8, padding: PAD,
    borderRadius: radius.full, backgroundColor: light.bg.card, borderWidth: 1, borderColor: marketing.glassEdge,
    shadowColor: brand.blueDark, shadowOpacity: 0.18, shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
  pill: { position: "absolute", top: PAD, bottom: PAD, left: 0, borderRadius: radius.full, backgroundColor: brand.blueAlpha15 },
  tab:  { flex: 1, alignItems: "center", justifyContent: "center", zIndex: 1 },
  badge:{ position: "absolute", top: -2, right: -4, width: 9, height: 9, borderRadius: radius.full, backgroundColor: light.status.error, borderWidth: 2, borderColor: light.bg.card },
});
