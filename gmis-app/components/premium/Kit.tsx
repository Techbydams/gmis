/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Premium light UI kit (Dec 2026 reference): soft light-blue page, white
// frosted cards, one blue gradient hero, frosted action tiles, grouped lists,
// segmented tabs, progress ring. Role-agnostic: student, teacher, parent and
// admin screens all build from these. One accent colour (ACCENT) so a school's
// own brand colour can replace it later. Light theme only.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { View, TouchableOpacity, Animated, Platform, StyleSheet, Image, type ViewStyle, type StyleProp } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { Text } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Reveal } from "@/components/dashboard/Reveal";
import { brand, light, marketing, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

export { Reveal };

export const ACCENT      = brand.blue;
export const ACCENT_DEEP = brand.blueDark;
export const ACCENT_SOFT = brand.blueAlpha10;
const C = light;
const web = Platform.OS === "web";

type Tone = "accent" | "good" | "warn" | "bad" | "muted";
export const toneColor = (t: Tone = "accent") =>
  t === "good" ? C.status.success : t === "warn" ? C.status.warning : t === "bad" ? C.status.error : t === "muted" ? C.text.muted : ACCENT;
const toneBg = (t: Tone = "accent") =>
  t === "good" ? C.status.successBg : t === "warn" ? C.status.warningBg : t === "bad" ? C.status.errorBg : t === "muted" ? C.bg.hover : ACCENT_SOFT;

/** Press feedback: a quick spring scale. */
export function Pressable({ onPress, style, children, label, disabled }: {
  onPress?: () => void; style?: StyleProp<ViewStyle>; children: ReactNode; label?: string; disabled?: boolean;
}) {
  const s = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(s, { toValue: v, damping: 18, stiffness: 380, mass: 0.7, useNativeDriver: true }).start();
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Animated.View style={{ transform: [{ scale: s }] }}>
      <TouchableOpacity activeOpacity={0.9} disabled={disabled} onPress={onPress} onPressIn={() => to(0.97)} onPressOut={() => to(1)}
        accessibilityRole="button" accessibilityLabel={label} style={style}>
        {children}
      </TouchableOpacity>
    </Animated.View>
  );
}

/** White frosted card. */
export function Glass({ children, style, onPress, pad = spacing[4], label }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; pad?: number; label?: string;
}) {
  return <Pressable onPress={onPress} label={label} style={[k.glass, web && (w.glassWeb as any), { padding: pad }, style]}>{children}</Pressable>;
}

/** Blue gradient hero with an optional photo on the right (web) and decorative light. */
export function GradientHero({ children, photo, onPress, minHeight = 168 }: {
  children: ReactNode; photo?: string | null; onPress?: () => void; minHeight?: number;
}) {
  return (
    <Pressable onPress={onPress} style={[k.hero, web && (w.heroWeb as any), { minHeight }]}>
      {web && photo ? <Image source={{ uri: photo }} style={w.heroPhoto as any} resizeMode="cover" /> : null}
      {web && photo ? <View style={w.heroFade as any} pointerEvents="none" /> : null}
      <View style={[k.heroOrb, { backgroundColor: marketing.onBrandFaint }]} pointerEvents="none" />
      <View style={{ zIndex: 1 }}>{children}</View>
    </Pressable>
  );
}

/** Small rounded chip. `onBrand` for use on the gradient hero. */
export function Chip({ label, tone = "accent", icon, onBrand }: { label: string; tone?: Tone; icon?: IconName; onBrand?: boolean }) {
  const fg = onBrand ? marketing.onBrand : toneColor(tone);
  return (
    <View style={[k.chip, { backgroundColor: onBrand ? marketing.onBrandFaint : toneBg(tone), borderColor: onBrand ? marketing.onBrandLine : "transparent" }]}>
      {icon ? <Icon name={icon} size="xs" color={fg} /> : null}
      <Text variant="micro" weight="semibold" style={{ color: fg }}>{label}</Text>
    </View>
  );
}

/** Section title with an optional "See all" link. */
export function SectionHead({ title, action = "See all", onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={[layout.rowBetween, { marginBottom: spacing[3] }]}>
      <Text variant="subtitle" color="primary">{title}</Text>
      {onAction ? (
        <TouchableOpacity onPress={onAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} activeOpacity={0.7} style={[layout.row, { gap: 4 }]}>
          <Text variant="caption" weight="semibold" color="link">{action}</Text>
          <Icon name="ui-forward" size="xs" color={ACCENT} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export interface Action { key: string; label: string; icon: IconName; onPress: () => void }

/** Frosted quick-action tiles, `perRow` across. */
export function ActionTiles({ actions, perRow = 4 }: { actions: Action[]; perRow?: number }) {
  const w = `${100 / perRow}%` as any;
  return (
    <View style={k.tiles}>
      {actions.map((a) => (
        <View key={a.key} style={{ width: w, padding: spacing[1] }}>
          <Pressable onPress={a.onPress} label={a.label} style={[k.tile, web && (w.glassWeb as any)]}>
            <View style={k.tileIcon}><Icon name={a.icon} size="lg" color={ACCENT} /></View>
            <Text variant="micro" weight="semibold" color="primary" align="center" numberOfLines={2} style={{ marginTop: spacing[2] }}>{a.label}</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}

/** Grouped white list; children are <ListItem>s. */
export function ListCard({ children, empty }: { children: ReactNode[] | ReactNode; empty?: string }) {
  const items = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return (
    <View style={[k.glass, web && (w.glassWeb as any), { padding: 0, overflow: "hidden" }]}>
      {items.length === 0
        ? <View style={{ padding: spacing[6], alignItems: "center" }}><Text variant="caption" color="muted">{empty ?? "Nothing here yet."}</Text></View>
        : items.map((c, i) => <View key={i} style={i > 0 ? k.divider : undefined}>{c}</View>)}
    </View>
  );
}

export function ListItem({ icon, iconTone = "accent", title, subtitle, right, onPress, thumb }: {
  icon?: IconName; iconTone?: Tone; title: string; subtitle?: string | null; right?: ReactNode; onPress?: () => void; thumb?: string | null;
}) {
  return (
    <Pressable onPress={onPress} label={title} style={k.item}>
      {thumb ? <Image source={{ uri: thumb }} style={k.thumb} /> :
        icon ? <View style={[k.itemIcon, { backgroundColor: toneBg(iconTone) }]}><Icon name={icon} size="md" color={toneColor(iconTone)} /></View> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="label" weight="semibold" color="primary" numberOfLines={1}>{title}</Text>
        {subtitle ? <Text variant="caption" color="muted" numberOfLines={2} style={{ marginTop: 2 }}>{subtitle}</Text> : null}
      </View>
      {right ?? (onPress ? <Icon name="ui-chevron-right" size="sm" color={C.text.muted} /> : null)}
    </Pressable>
  );
}

/** Row of small stat boxes (e.g. 9 Courses · 95% Attendance · A+ Average). */
export function StatRow({ stats }: { stats: { label: string; value: string; tone?: Tone; onPress?: () => void }[] }) {
  return (
    <View style={[layout.row, { gap: spacing[2] }]}>
      {stats.map((st) => (
        <View key={st.label} style={{ flex: 1 }}>
          <Glass onPress={st.onPress} style={{ alignItems: "center" }} pad={spacing[3]} label={`${st.label} ${st.value}`}>
            <Text variant="title" style={{ color: st.tone ? toneColor(st.tone) : ACCENT }} numberOfLines={1}>{st.value}</Text>
            <Text variant="micro" color="muted" numberOfLines={1} style={{ marginTop: 2 }}>{st.label}</Text>
          </Glass>
        </View>
      ))}
    </View>
  );
}

/** Segmented control with a sliding white pill. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const idx = Math.max(0, options.findIndex((o) => o.id === value));
  const seg = w > 0 ? (w - spacing[1] * 2) / options.length : 0;
  useEffect(() => { Animated.spring(x, { toValue: idx * seg, damping: 22, stiffness: 300, useNativeDriver: true }).start(); }, [idx, seg]);
  return (
    <View style={k.seg} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {seg > 0 && <Animated.View style={[k.segPill, { width: seg, transform: [{ translateX: x }] }]} />}
      {options.map((o) => (
        <TouchableOpacity key={o.id} style={k.segBtn} onPress={() => onChange(o.id)} activeOpacity={0.8} accessibilityRole="tab" accessibilityState={{ selected: o.id === value }}>
          <Text variant="caption" weight="semibold" style={{ color: o.id === value ? C.text.inverse : C.text.secondary }}>{o.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Circular progress (0–100) with a centred label. */
export function ProgressRing({ value, size = 96, stroke = 10, label, onBrand }: { value: number; size?: number; stroke?: number; label?: string; onBrand?: boolean }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, value));
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill as any}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={onBrand ? marketing.onBrandLine : ACCENT_SOFT} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={onBrand ? marketing.onBrand : ACCENT} strokeWidth={stroke} fill="none"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * (1 - v / 100)} strokeLinecap="round" rotation={-90} origin={`${size / 2}, ${size / 2}`} />
      </Svg>
      <Text variant="subtitle" weight="bold" style={{ color: onBrand ? marketing.onBrand : C.text.primary }}>{label ?? `${Math.round(v)}%`}</Text>
    </View>
  );
}

/** Empty / unavailable state in the premium style. */
export function EmptyNote({ icon = "status-info", title, body }: { icon?: IconName; title: string; body?: string }) {
  return (
    <Glass style={{ alignItems: "center", paddingVertical: spacing[8] }}>
      <View style={[k.itemIcon, { width: 52, height: 52 }]}><Icon name={icon} size="lg" color={ACCENT} /></View>
      <Text variant="label" weight="semibold" color="primary" align="center" style={{ marginTop: spacing[3] }}>{title}</Text>
      {body ? <Text variant="caption" color="muted" align="center" style={{ marginTop: spacing[1], maxWidth: 320 }}>{body}</Text> : null}
    </Glass>
  );
}

/** Skeleton blocks matching the premium dashboard layout. */
export function PremiumSkeleton() {
  const o = useRef(new Animated.Value(0.5)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([
      Animated.timing(o, { toValue: 1, duration: 700, useNativeDriver: true }),
      Animated.timing(o, { toValue: 0.5, duration: 700, useNativeDriver: true }),
    ]));
    a.start(); return () => a.stop();
  }, []);
  const B = ({ h, r = radius["2xl"], w = "100%" as any }: { h: number; r?: number; w?: any }) =>
    <Animated.View style={{ height: h, width: w, borderRadius: r, backgroundColor: ACCENT_SOFT, opacity: o }} />;
  return (
    <View style={{ padding: spacing[4], gap: spacing[5] }}>
      <View style={[layout.row, { gap: spacing[3] }]}><B h={48} w={48} r={radius.full} /><View style={{ flex: 1, gap: 6 }}><B h={14} w="50%" r={6} /><B h={12} w="35%" r={6} /></View></View>
      <B h={170} />
      <View style={[layout.row, { gap: spacing[2] }]}>{[0, 1, 2, 3].map((i) => <View key={i} style={{ flex: 1 }}><B h={84} r={radius.xl} /></View>)}</View>
      <B h={96} />
      <B h={140} />
    </View>
  );
}

/** Month grid with event dots; today highlighted; ‹ › to change month. */
export function MonthCalendar({ marked = [], onSelect, selected }: { marked?: string[]; onSelect?: (iso: string) => void; selected?: string | null }) {
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const y = cursor.getFullYear(), m = cursor.getMonth();
  const first = (new Date(y, m, 1).getDay() + 7) % 7;               // Sunday-first
  const days = new Date(y, m + 1, 0).getDate();
  const iso = (d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const todayIso = new Date().toISOString().slice(0, 10);
  const set = new Set(marked);
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <Glass>
      <View style={[layout.rowBetween, { marginBottom: spacing[3] }]}>
        <TouchableOpacity onPress={() => setCursor(new Date(y, m - 1, 1))} accessibilityLabel="Previous month" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Icon name="ui-chevron-left" size="md" color={C.text.secondary} />
        </TouchableOpacity>
        <Text variant="subtitle" color="primary">{cursor.toLocaleDateString(undefined, { month: "long", year: "numeric" })}</Text>
        <TouchableOpacity onPress={() => setCursor(new Date(y, m + 1, 1))} accessibilityLabel="Next month" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Icon name="ui-chevron-right" size="md" color={C.text.secondary} />
        </TouchableOpacity>
      </View>
      <View style={k.calRow}>{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <Text key={d} variant="micro" color="muted" align="center" style={k.calCell}>{d}</Text>)}</View>
      <View style={[k.calRow, { flexWrap: "wrap" }]}>
        {cells.map((d, i) => {
          if (!d) return <View key={i} style={k.calCell} />;
          const id = iso(d), on = id === (selected ?? todayIso);
          return (
            <TouchableOpacity key={i} style={k.calCell} onPress={() => onSelect?.(id)} activeOpacity={0.7}>
              <View style={[k.calDay, on && { backgroundColor: ACCENT }]}>
                <Text variant="caption" weight={on ? "bold" : "normal"} style={{ color: on ? C.text.inverse : C.text.primary }}>{d}</Text>
              </View>
              {set.has(id) ? <View style={[k.calDot, { backgroundColor: on ? ACCENT_DEEP : ACCENT }]} /> : <View style={k.calDotGap} />}
            </TouchableOpacity>
          );
        })}
      </View>
    </Glass>
  );
}

/** Web-only CSS (backdrop blur, gradients); kept out of StyleSheet.create. */
const w: Record<string, any> = {
  glassWeb: { backgroundColor: marketing.glassStrong, backdropFilter: "blur(18px) saturate(160%)", WebkitBackdropFilter: "blur(18px) saturate(160%)" },
  heroWeb:  { backgroundImage: `linear-gradient(135deg, ${brand.blueLight} 0%, ${brand.blue} 45%, ${brand.blueDark} 100%)` },
  heroPhoto:{ position: "absolute", right: 0, top: 0, bottom: 0, width: "55%", height: "100%", opacity: 0.55 },
  heroFade: { position: "absolute", inset: 0, backgroundImage: `linear-gradient(90deg, ${brand.blue} 35%, transparent 100%)` },
};

const k = StyleSheet.create({
  glass:    { backgroundColor: C.bg.card, borderRadius: radius["2xl"], borderWidth: 1, borderColor: C.border.subtle,
              shadowColor: brand.blue, shadowOpacity: 0.07, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  hero:     { borderRadius: radius["2xl"] + 4, padding: spacing[5], overflow: "hidden", backgroundColor: ACCENT,
              shadowColor: brand.blue, shadowOpacity: 0.32, shadowRadius: 26, shadowOffset: { width: 0, height: 14 }, elevation: 8 },
  heroOrb:  { position: "absolute", width: 240, height: 240, borderRadius: radius.full, top: -110, right: -70 },
  chip:     { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", borderRadius: radius.full, borderWidth: 1,
              paddingHorizontal: spacing[2] + 2, paddingVertical: 4 },
  tiles:    { flexDirection: "row", flexWrap: "wrap", marginHorizontal: -spacing[1] },
  tile:     { alignItems: "center", paddingVertical: spacing[3], paddingHorizontal: spacing[1], borderRadius: radius.xl, borderWidth: 1,
              borderColor: C.border.subtle, backgroundColor: C.bg.card, minHeight: 96,
              shadowColor: brand.blue, shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  tileIcon: { width: 40, height: 40, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: ACCENT_SOFT },
  item:     { flexDirection: "row", alignItems: "center", gap: spacing[3], paddingHorizontal: spacing[4], paddingVertical: spacing[3] + 2 },
  itemIcon: { width: 42, height: 42, borderRadius: radius.lg, alignItems: "center", justifyContent: "center", backgroundColor: ACCENT_SOFT },
  thumb:    { width: 56, height: 56, borderRadius: radius.lg, backgroundColor: ACCENT_SOFT },
  divider:  { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border.DEFAULT },
  seg:      { flexDirection: "row", padding: spacing[1], borderRadius: radius.full, backgroundColor: C.bg.card, borderWidth: 1, borderColor: C.border.subtle },
  segPill:  { position: "absolute", top: spacing[1], bottom: spacing[1], left: spacing[1], borderRadius: radius.full, backgroundColor: ACCENT,
              shadowColor: brand.blue, shadowOpacity: 0.3, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  calRow:   { flexDirection: "row" },
  calCell:  { width: `${100 / 7}%` as any, alignItems: "center", paddingVertical: 2 },
  calDay:   { width: 34, height: 34, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  calDot:   { width: 5, height: 5, borderRadius: radius.full, marginTop: 2 },
  calDotGap:{ height: 7 },
  segBtn:   { flex: 1, alignItems: "center", paddingVertical: spacing[2], zIndex: 1 },
});
