/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Dashboard pieces for lecturer, admin, parent and adviser home screens.
// Same API as before, now drawn with the premium light kit
// (components/premium/Kit): gradient hero, white frosted cards, frosted
// action tiles, grouped lists. Light theme only; one accent (ACCENT).

import { type ReactNode } from "react";
import { Image, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useResponsive } from "@/lib/responsive";
import { Text } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import {
  ACCENT, ACCENT_SOFT, ActionTiles, Chip, Glass, GradientHero, ListCard, SectionHead, toneColor,
} from "@/components/premium/Kit";
import { Reveal } from "./Reveal";
import { marketing, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export { ACCENT, ACCENT_SOFT, Reveal };

export function DashHero({ eyebrow, chip, title, lines, onPress, footer }: {
  eyebrow: string; chip?: string | null; title: string; lines?: (string | null | undefined)[];
  onPress?: () => void; footer?: ReactNode;
}) {
  return (
    <GradientHero onPress={onPress} minHeight={150}>
      <View style={layout.rowBetween}>
        <Text variant="micro" weight="semibold" style={{ color: marketing.onBrandSoft, letterSpacing: 0.8, textTransform: "uppercase" }}>{eyebrow}</Text>
        {chip ? <Chip label={chip} onBrand /> : null}
      </View>
      <Text variant="title" color="white" numberOfLines={2} style={{ marginTop: spacing[3] }}>{title}</Text>
      {(lines ?? []).filter(Boolean).map((l, i) => (
        <Text key={i} variant="caption" style={{ color: marketing.onBrandSoft, marginTop: spacing[1] }}>{l}</Text>
      ))}
      {footer ? <View style={{ marginTop: spacing[4] }}>{footer}</View> : null}
    </GradientHero>
  );
}

export interface Tile { key: string; label: string; value: string; hint?: string; tone?: "good" | "warn" | "bad"; onPress?: () => void }

export function StatTiles({ tiles, columns = 2 }: { tiles: Tile[]; columns?: number }) {
  const { colors } = useTheme();
  return (
    <View style={s.tiles}>
      {tiles.map((t) => (
        <View key={t.key} style={{ flexBasis: `${100 / columns - 4}%` as any, flexGrow: 1, minWidth: 0 }}>
          <Glass onPress={t.onPress} label={`${t.label} ${t.value}`} pad={spacing[4]}>
            <Text variant="micro" color="muted" weight="medium" numberOfLines={1}>{t.label}</Text>
            <Text variant="title" weight="bold" numberOfLines={1}
              style={{ color: t.tone ? toneColor(t.tone) : colors.text.primary, marginTop: spacing[1] }}>{t.value}</Text>
            {t.hint ? <Text variant="micro" color="muted" numberOfLines={1} style={{ marginTop: 2 }}>{t.hint}</Text> : null}
          </Glass>
        </View>
      ))}
    </View>
  );
}

export function DashSection({ title, action, onAction, children }: { title: string; action?: string; onAction?: () => void; children: ReactNode }) {
  return (
    <View>
      <SectionHead title={title} action={action} onAction={action ? onAction : undefined} />
      {children}
    </View>
  );
}

/** Grouped white list; rows separated by hairlines. */
export function DashList({ children, empty }: { children: ReactNode[]; empty?: string }) {
  return <ListCard empty={empty ?? "Nothing here yet"}>{children}</ListCard>;
}

/** One row: accent marker, title, subtitle, right value/badge, chevron when pressable. */
export function DashRow({ title, subtitle, right, onPress, accent, muted, icon }: {
  title: string; subtitle?: string | null; right?: ReactNode; onPress?: () => void; accent?: boolean; muted?: boolean; icon?: IconName;
}) {
  const { colors } = useTheme();
  const content = (
    <View style={[s.row, muted && { opacity: 0.5 }]}>
      {icon ? (
        <View style={[s.rowIcon, { backgroundColor: ACCENT_SOFT }]}><Icon name={icon} size="md" color={ACCENT} /></View>
      ) : (
        <View style={[s.rowBar, { backgroundColor: accent ? ACCENT : colors.border.DEFAULT }]} />
      )}
      <View style={layout.fill}>
        <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{title}</Text>
        {subtitle ? <Text variant="caption" color="muted" numberOfLines={1} style={{ marginTop: 2 }}>{subtitle}</Text> : null}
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
      <View style={[s.count, { backgroundColor: count > 0 ? ACCENT_SOFT : colors.bg.hover }]}>
        <Text variant="label" weight="bold" style={{ color: count > 0 ? ACCENT : colors.text.muted }}>{count > 99 ? "99+" : String(count)}</Text>
      </View>
      <View style={layout.fill}>
        <Text variant="label" weight="semibold" color={count > 0 ? "primary" : "muted"}>{label}</Text>
        {hint ? <Text variant="caption" color="muted" style={{ marginTop: 2 }}>{hint}</Text> : null}
      </View>
      <Icon name="ui-chevron-right" size="sm" color={colors.text.muted} />
    </TouchableOpacity>
  );
}

export interface QuickAction { key: string; label: string; icon: IconName; onPress: () => void }

export function ActionGrid({ actions, perRow = 4 }: { actions: QuickAction[]; perRow?: number }) {
  return <ActionTiles actions={actions} perRow={perRow} />;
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
        {photoUrl ? <Image source={{ uri: photoUrl }} style={[s.avatar, { borderColor: colors.bg.card }]} /> : (
          <View style={[s.avatar, layout.centred, { backgroundColor: ACCENT_SOFT, borderColor: colors.bg.card }]}>
            <Text variant="label" weight="bold" color="brand">{initials}</Text>
          </View>
        )}
      </TouchableOpacity>
      <View style={{ flex: 1, paddingHorizontal: spacing[3] }}>
        <Text variant="caption" color="muted" numberOfLines={1}>{greetingFor()}</Text>
        <Text variant="subtitle" color="primary" numberOfLines={1}>{parts[0]}</Text>
        {subLine ? <Text variant="micro" color="muted" numberOfLines={1}>{subLine}</Text> : null}
      </View>
      {onAction ? (
        <TouchableOpacity onPress={onAction} activeOpacity={0.7} accessibilityLabel={actionLabel}
          style={[s.iconBtn, { backgroundColor: colors.bg.card, borderColor: colors.border.subtle }]}>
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
  topBar:  { flexDirection: "row", alignItems: "center", paddingBottom: spacing[2] },
  avatar:  { width: 46, height: 46, borderRadius: radius.full, borderWidth: 2 },
  iconBtn: { width: 44, height: 44, borderRadius: radius.full, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  dot:     { position: "absolute", top: 9, right: 10, width: 9, height: 9, borderRadius: radius.full, borderWidth: 2 },
  tiles:   { flexDirection: "row", flexWrap: "wrap", gap: spacing[3] },
  row:     { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] + 2 },
  rowBar:  { width: 3, alignSelf: "stretch", borderRadius: radius.full },
  rowIcon: { width: 42, height: 42, borderRadius: radius.lg, alignItems: "center", justifyContent: "center" },
  count:   { minWidth: 42, height: 42, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing[2] },
});
