/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Shared dashboard pieces for staff and guardian home screens. Same visual
// language as the student dashboard: one accent (ACCENT, swappable per school
// later), light theme first, status colours only for status, minimal icons.
// Entrances are short and skipped when the device asks for reduced motion.

import { type ReactNode } from "react";
import { Image, Pressable, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "@/lib/responsive";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Text } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { brand, marketing, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export const ACCENT = brand.blue;
export const ACCENT_SOFT = brand.blueAlpha10;

/** Staggered fade-up on mount. index = position in the page. */
export function Reveal({ index = 0, children }: { index?: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  if (reduced) return <View>{children}</View>;
  return <Animated.View entering={FadeInDown.duration(360).delay(Math.min(index, 8) * 55)}>{children}</Animated.View>;
}

export function DashHero({ eyebrow, chip, title, lines, onPress, footer }: {
  eyebrow: string; chip?: string | null; title: string; lines?: (string | null | undefined)[];
  onPress?: () => void; footer?: ReactNode;
}) {
  const body = (
    <View style={[s.hero, { backgroundColor: ACCENT }]}>
      <View style={[s.heroGlow, { backgroundColor: marketing.onBrandFaint }]} pointerEvents="none" />
      <View style={layout.rowBetween}>
        <Text variant="micro" weight="semibold" style={{ color: marketing.onBrandSoft, letterSpacing: 0.8, textTransform: "uppercase" }}>{eyebrow}</Text>
        {chip ? <View style={[s.heroChip, { borderColor: marketing.onBrandLine }]}><Text variant="micro" weight="medium" style={{ color: marketing.onBrand }}>{chip}</Text></View> : null}
      </View>
      <Text variant="title" color="white" numberOfLines={2} style={{ marginTop: spacing[3] }}>{title}</Text>
      {(lines ?? []).filter(Boolean).map((l, i) => (
        <Text key={i} variant="caption" style={{ color: marketing.onBrandSoft, marginTop: spacing[1] }}>{l}</Text>
      ))}
      {footer ? <View style={{ marginTop: spacing[4] }}>{footer}</View> : null}
    </View>
  );
  return onPress ? <TouchableOpacity activeOpacity={0.92} onPress={onPress} accessibilityRole="button">{body}</TouchableOpacity> : body;
}

export interface Tile { key: string; label: string; value: string; hint?: string; tone?: "good" | "warn" | "bad"; onPress?: () => void }

export function StatTiles({ tiles, columns = 2 }: { tiles: Tile[]; columns?: number }) {
  const { colors } = useTheme();
  const tone = (t?: Tile["tone"]) => t === "good" ? colors.status.success : t === "warn" ? colors.status.warning : t === "bad" ? colors.status.error : colors.text.primary;
  return (
    <View style={s.tiles}>
      {tiles.map((t) => (
        <Pressable key={t.key} onPress={t.onPress} disabled={!t.onPress} accessibilityRole={t.onPress ? "button" : undefined}
          style={({ pressed }) => [s.tile, { flexBasis: `${100 / columns - 4}%` as any, backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT, opacity: pressed ? 0.85 : 1 }]}>
          <Text variant="micro" color="muted" weight="medium">{t.label}</Text>
          <Text variant="title" weight="bold" style={{ color: tone(t.tone), marginTop: spacing[1] }} numberOfLines={1}>{t.value}</Text>
          {t.hint ? <Text variant="micro" color="muted" numberOfLines={1} style={{ marginTop: 2 }}>{t.hint}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

export function DashSection({ title, action, onAction, children }: { title: string; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <View style={{ gap: spacing[3] }}>
      <View style={layout.rowBetween}>
        <Text variant="label" weight="semibold" color="primary">{title}</Text>
        {action && onAction ? (
          <TouchableOpacity onPress={onAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} activeOpacity={0.7}>
            <Text variant="caption" color="link" weight="medium">{action}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** A card-like list. Rows separated by hairlines. */
export function DashList({ children, empty }: { children: ReactNode[]; empty?: string }) {
  const { colors } = useTheme();
  const rows = children.filter(Boolean);
  return (
    <View style={[s.list, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
      {rows.length === 0 ? (
        <View style={[s.row, { justifyContent: "center", paddingVertical: spacing[6] }]}><Text variant="caption" color="muted">{empty ?? "Nothing here yet"}</Text></View>
      ) : rows.map((r, i) => (
        <View key={i} style={i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border.DEFAULT } : undefined}>{r}</View>
      ))}
    </View>
  );
}

/** One row: optional left bar, title, subtitle, right value/badge, chevron when pressable. */
export function DashRow({ title, subtitle, right, onPress, accent, muted }: {
  title: string; subtitle?: string | null; right?: ReactNode; onPress?: () => void; accent?: boolean; muted?: boolean;
}) {
  const { colors } = useTheme();
  const content = (
    <View style={[s.row, muted && { opacity: 0.5 }]}>
      <View style={[s.rowBar, { backgroundColor: accent ? ACCENT : colors.border.DEFAULT }]} />
      <View style={layout.fill}>
        <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{title}</Text>
        {subtitle ? <Text variant="micro" color="muted" numberOfLines={1}>{subtitle}</Text> : null}
      </View>
      {right}
      {onPress ? <Icon name="ui-chevron-right" size="sm" color={colors.text.muted} /> : null}
    </View>
  );
  return onPress ? <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button">{content}</TouchableOpacity> : content;
}

/** "Needs you" item: a count that leads to the screen where it is handled. */
export function TaskRow({ count, label, hint, onPress }: { count: number; label: string; hint?: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button" style={s.row}>
      <View style={[s.count, { backgroundColor: count > 0 ? ACCENT_SOFT : colors.bg.secondary }]}>
        <Text variant="label" weight="bold" style={{ color: count > 0 ? ACCENT : colors.text.muted }}>{count > 99 ? "99+" : String(count)}</Text>
      </View>
      <View style={layout.fill}>
        <Text variant="label" weight="semibold" color={count > 0 ? "primary" : "muted"}>{label}</Text>
        {hint ? <Text variant="micro" color="muted">{hint}</Text> : null}
      </View>
      <Icon name="ui-chevron-right" size="sm" color={colors.text.muted} />
    </TouchableOpacity>
  );
}

export interface QuickAction { key: string; label: string; icon: IconName; onPress: () => void }

export function ActionGrid({ actions, perRow = 4 }: { actions: QuickAction[]; perRow?: number }) {
  const { colors } = useTheme();
  return (
    <View style={s.actions}>
      {actions.map((a) => (
        <TouchableOpacity key={a.key} onPress={a.onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={a.label}
          style={[s.action, { width: `${100 / perRow}%` as any }]}>
          <View style={[s.actionIcon, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
            <Icon name={a.icon} size="md" color={ACCENT} />
          </View>
          <Text variant="micro" color="secondary" align="center" numberOfLines={2} style={{ marginTop: spacing[2] }}>{a.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Avatar · greeting · one action (e.g. notifications). Sits above the scroll view. */
export function DashTopBar({ name, subLine, photoUrl, onAvatar, actionIcon = "ui-bell", actionLabel = "Notifications", onAction, dot }: {
  name: string; subLine?: string | null; photoUrl?: string | null; onAvatar?: () => void;
  actionIcon?: IconName; actionLabel?: string; onAction?: () => void; dot?: boolean;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { pagePadding } = useResponsive();
  const parts = name.trim().split(/\s+/);
  const initials = `${parts[0]?.[0] ?? ""}${parts.length > 1 ? parts[parts.length - 1][0] : ""}`.toUpperCase();
  return (
    <View style={[s.topBar, { backgroundColor: colors.bg.primary, paddingTop: insets.top + spacing[3], paddingHorizontal: pagePadding }]}>
      <TouchableOpacity onPress={onAvatar} disabled={!onAvatar} activeOpacity={0.8}>
        {photoUrl ? <Image source={{ uri: photoUrl }} style={s.avatar} /> : (
          <View style={[s.avatar, layout.centred, { backgroundColor: ACCENT_SOFT }]}>
            <Text variant="label" weight="bold" color="brand">{initials}</Text>
          </View>
        )}
      </TouchableOpacity>
      <View style={{ flex: 1, paddingHorizontal: spacing[3] }}>
        <Text variant="subtitle" color="primary" numberOfLines={1}>{greetingFor()}, {parts[0]}</Text>
        {subLine ? <Text variant="caption" color="muted" numberOfLines={1}>{subLine}</Text> : null}
      </View>
      {onAction ? (
        <TouchableOpacity onPress={onAction} activeOpacity={0.7} accessibilityLabel={actionLabel}
          style={[s.iconBtn, { backgroundColor: colors.bg.card, borderColor: colors.border.DEFAULT }]}>
          <Icon name={actionIcon} size="md" color={colors.text.secondary} />
          {dot ? <View style={[s.dot, { backgroundColor: colors.status.error, borderColor: colors.bg.card }]} /> : null}
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function greetingFor(d = new Date()): string {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

const s = StyleSheet.create({
  topBar:     { flexDirection: "row", alignItems: "center", paddingBottom: spacing[2] },
  avatar:     { width: 44, height: 44, borderRadius: radius.full },
  iconBtn:    { width: 42, height: 42, borderRadius: radius.full, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  dot:        { position: "absolute", top: 9, right: 10, width: 9, height: 9, borderRadius: radius.full, borderWidth: 2 },
  hero:       { borderRadius: radius["2xl"], padding: spacing[5], overflow: "hidden", minHeight: 140 },
  heroGlow:   { position: "absolute", width: 220, height: 220, borderRadius: radius.full, top: -90, right: -60 },
  heroChip:   { borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing[2] + 2, paddingVertical: 3 },
  tiles:      { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] },
  tile:       { flexGrow: 1, borderWidth: 1, borderRadius: radius.xl, padding: spacing[4], minWidth: 0 },
  actions:    { flexDirection: "row", flexWrap: "wrap", rowGap: spacing[4], marginHorizontal: -spacing[1] },
  action:     { alignItems: "center", paddingHorizontal: spacing[1] },
  actionIcon: { width: 52, height: 52, borderRadius: radius.lg, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  list:       { borderWidth: 1, borderRadius: radius.xl, overflow: "hidden" },
  row:        { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
  rowBar:     { width: 3, alignSelf: "stretch", borderRadius: radius.full },
  count:      { minWidth: 40, height: 40, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing[2] },
});
