// ============================================================
// GMIS — Platform console shell
// Desktop web (>= 1024px): glass sidebar, sliding active pill.
// Phones / tablets / native: top bar + slide-in drawer.
// The light ambient ConsoleBackdrop loops behind everything.
// Mirrors the school AppShell's look without touching it.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Animated, Easing, Image, Modal, Platform, Pressable, ScrollView,
  StyleSheet, TouchableOpacity, View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text, Badge, Avatar } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { useResponsive } from "@/lib/responsive";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { brand, duration, marketing, radius, sizes, spacing } from "@/theme/tokens";
import { ConsoleBackdrop } from "./ConsoleBackdrop";

const GMIS_LOGO_LIGHT = require("@/assets/gmis_logo_light.png");
const GMIS_LOGO_DARK  = require("@/assets/gmis_logo_dark.png");

export interface ConsoleNavItem<T extends string> {
  id:     T;
  label:  string;
  icon:   IconName;
  badge?: number;
  /** Small group heading shown above this item. */
  group?: string;
}

interface Props<T extends string> {
  items:     ConsoleNavItem<T>[];
  active:    T;
  onSelect:  (id: T) => void;
  adminName: string;
  adminEmail?: string;
  onSignOut: () => void;
  title:     string;
  children:  ReactNode;
}

const ROW_H = spacing[10] + spacing[1]; // 44: row height incl. gap, used by the sliding pill

export function PlatformShell<T extends string>(props: Props<T>) {
  const { showSidebar } = useResponsive();
  const { colors }      = useTheme();
  const [open, setOpen] = useState(false);

  const nav = (
    <ConsoleNav
      {...props}
      onSelect={(id) => { props.onSelect(id); setOpen(false); }}
    />
  );

  return (
    <SafeAreaView
      nativeID={IS_WEB ? "gm-app" : undefined}
      style={[styles.root, IS_WEB && web.root, { backgroundColor: colors.bg.primary }]}
      edges={["top", "bottom"]}
    >
      <ConsoleBackdrop />
      <View style={[styles.row, IS_WEB && web.row]}>
        {showSidebar && nav}
        <View style={[styles.main, IS_WEB && web.main]}>
          {!showSidebar && (
            <TopBar title={props.title} onMenu={() => setOpen(true)} count={props.items.reduce((n, i) => n + (i.badge ?? 0), 0)} />
          )}
          {props.children}
        </View>
      </View>
      {!showSidebar && <Drawer open={open} onClose={() => setOpen(false)}>{nav}</Drawer>}
    </SafeAreaView>
  );
}

// ── Sidebar / drawer content ───────────────────────────────
function ConsoleNav<T extends string>({ items, active, onSelect, adminName, adminEmail, onSignOut }: Props<T>) {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const idx     = Math.max(0, items.findIndex((i) => i.id === active));
  const groupsBefore = (i: number) => items.slice(0, i + 1).filter((it) => it.group).length;
  const pillY   = useRef(new Animated.Value(0)).current;
  const target  = idx * ROW_H + groupsBefore(idx) * GROUP_H;

  useEffect(() => {
    if (reduced) { pillY.setValue(target); return; }
    Animated.spring(pillY, { toValue: target, damping: 22, stiffness: 260, mass: 0.7, useNativeDriver: true }).start();
  }, [target, reduced, pillY]);

  const glass = Platform.OS === "web" ? ({
    backgroundColor: isDark ? marketing.glassDark : marketing.glassStrong,
    backdropFilter: "blur(24px) saturate(160%)",
    WebkitBackdropFilter: "blur(24px) saturate(160%)",
  } as any) : { backgroundColor: colors.bg.secondary };

  return (
    <View style={[styles.sidebar, glass, IS_WEB && web.sidebar, { borderRightColor: colors.border.DEFAULT }]}>
      <View style={[styles.brand, { borderBottomColor: colors.border.subtle }]}>
        <Image source={isDark ? GMIS_LOGO_DARK : GMIS_LOGO_LIGHT} style={styles.logo} resizeMode="contain" />
        <Badge label="Platform" variant="brand" size="xs" />
      </View>

      <ScrollView style={styles.fill} contentContainerStyle={styles.navList} showsVerticalScrollIndicator={false}>
        <View>
          <Animated.View
            pointerEvents="none"
            style={[styles.pill, { backgroundColor: brand.blueAlpha15, transform: [{ translateY: pillY }] }]}
          >
            <View style={[styles.pillBar, { backgroundColor: brand.blue }]} />
          </Animated.View>
          {items.map((item) => {
            const on = item.id === active;
            return (
              <View key={item.id}>
                {item.group && (
                  <Text variant="micro" color="muted" weight="bold" style={styles.group}>{item.group.toUpperCase()}</Text>
                )}
                <TouchableOpacity
                  onPress={() => onSelect(item.id)}
                  activeOpacity={0.75}
                  style={styles.navRow}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                >
                  <Icon name={item.icon} size="md" color={on ? brand.blue : colors.text.muted} filled={on} />
                  <Text variant="label" weight={on ? "semibold" : "normal"} color={on ? "brand" : "secondary"} style={styles.fill} numberOfLines={1}>
                    {item.label}
                  </Text>
                  {!!item.badge && item.badge > 0 && <Badge label={String(item.badge)} variant="amber" size="xs" />}
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      </ScrollView>

      <View style={[styles.footer, { borderTopColor: colors.border.subtle }]}>
        <View style={styles.me}>
          <Avatar name={adminName} size="sm" role="admin" />
          <View style={styles.fill}>
            <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{adminName}</Text>
            {!!adminEmail && <Text variant="micro" color="muted" numberOfLines={1}>{adminEmail}</Text>}
          </View>
        </View>
        <TouchableOpacity onPress={onSignOut} activeOpacity={0.7} style={[styles.footerBtn, { backgroundColor: colors.status.errorBg }]}>
          <Icon name="auth-logout" size="sm" color={colors.status.error} />
          <Text variant="caption" color="error" weight="medium">Sign out</Text>
        </TouchableOpacity>
        <Text variant="micro" color="muted" align="center">DAMS Technologies © {new Date().getFullYear()}</Text>
      </View>
    </View>
  );
}

const GROUP_H = spacing[8]; // height of a group heading row

// ── Mobile top bar ─────────────────────────────────────────
function TopBar({ title, onMenu, count }: { title: string; onMenu: () => void; count: number }) {
  const { colors, isDark } = useTheme();
  return (
    <View
      style={[
        styles.topBar,
        { borderBottomColor: colors.border.DEFAULT },
        IS_WEB ? [web.topBar, { backgroundColor: isDark ? marketing.glassDark : marketing.glassStrong }] : { backgroundColor: colors.bg.card },
      ]}
    >
      <TouchableOpacity onPress={onMenu} hitSlop={8} activeOpacity={0.7} accessibilityLabel="Open menu" style={styles.menuBtn}>
        <Icon name="ui-menu" size="md" color={colors.text.primary} />
        {count > 0 && <View style={[styles.dot, { backgroundColor: brand.gold }]} />}
      </TouchableOpacity>
      <Text variant="subtitle" color="primary" numberOfLines={1} style={styles.fill}>{title}</Text>
      <Image source={isDark ? GMIS_LOGO_DARK : GMIS_LOGO_LIGHT} style={styles.logoSmall} resizeMode="contain" />
    </View>
  );
}

// ── Slide-in drawer ────────────────────────────────────────
function Drawer({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { colors } = useTheme();
  const reduced    = useReducedMotion();
  const x          = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(open);

  useEffect(() => {
    if (open) setMounted(true);
    const anim = Animated.timing(x, {
      toValue: open ? 1 : 0,
      duration: reduced ? 0 : duration.normal,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => { if (finished && !open) setMounted(false); });
    return () => anim.stop();
  }, [open, reduced, x]);

  if (!mounted) return null;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg.overlay, opacity: x }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close menu" />
      </Animated.View>
      <Animated.View
        style={[
          styles.drawer,
          { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-sizes.sidebarWidth - spacing[6], 0] }) }] },
        ]}
      >
        <SafeAreaView style={[styles.fill, { backgroundColor: colors.bg.card }]} edges={["top", "bottom"]}>
          {children}
        </SafeAreaView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root:    { flex: 1 },
  row:     { flex: 1, flexDirection: "row", zIndex: 1 },
  main:    { flex: 1, overflow: "hidden" },
  fill:    { flex: 1 },
  sidebar: { width: sizes.sidebarWidth, flexShrink: 0, borderRightWidth: 1, height: "100%" },
  brand:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing[4], borderBottomWidth: 1 },
  logo:    { width: 96, height: 32 },
  logoSmall: { width: 64, height: 22 },
  navList: { padding: spacing[2] },
  group:   { height: GROUP_H, paddingTop: spacing[3], paddingHorizontal: spacing[4], letterSpacing: 1 },
  navRow:  {
    height: spacing[10], marginBottom: spacing[1], flexDirection: "row", alignItems: "center",
    gap: spacing[3], paddingHorizontal: spacing[4], borderRadius: radius.lg,
  },
  pill:    { position: "absolute", left: 0, right: 0, top: 0, height: spacing[10], borderRadius: radius.lg, overflow: "hidden" },
  pillBar: { position: "absolute", left: 0, top: spacing[2], bottom: spacing[2], width: 3, borderRadius: radius.full },
  footer:  { padding: spacing[4], borderTopWidth: 1, gap: spacing[2] },
  me:      { flexDirection: "row", alignItems: "center", gap: spacing[3], marginBottom: spacing[1] },
  footerBtn: { flexDirection: "row", alignItems: "center", gap: spacing[2], paddingHorizontal: spacing[3], paddingVertical: spacing[2], borderRadius: radius.md },
  topBar:  { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], height: sizes.headerHeight, borderBottomWidth: 1 },
  menuBtn: { padding: spacing[1] },
  dot:     { position: "absolute", top: 2, right: 2, width: spacing[2], height: spacing[2], borderRadius: radius.full },
  drawer:  { position: "absolute", top: 0, bottom: 0, left: 0, width: sizes.sidebarWidth },
});

// ── Web: the document scrolls (browser bar collapses on phones, works as a PWA).
// +html.tsx releases html/body/#root height when #gm-app is present.
const IS_WEB = Platform.OS === "web";
const web = {
  root:    { flexGrow: 0, flexShrink: 0, flexBasis: "auto", minHeight: "100dvh" },
  row:     { flexGrow: 0, flexShrink: 0, flexBasis: "auto", alignItems: "flex-start", minHeight: "100dvh" },
  main:    { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, overflow: "visible", alignSelf: "stretch" },
  sidebar: { position: "sticky", top: 0, height: "100dvh" },
  topBar:  {
    position: "sticky", top: 0, zIndex: 10,
    backdropFilter: "blur(20px) saturate(160%)", WebkitBackdropFilter: "blur(20px) saturate(160%)",
  },
} as unknown as Record<"root" | "row" | "main" | "sidebar" | "topBar", object>;
