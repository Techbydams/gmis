/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Route: /(onboarding) — first launch on iOS/Android, then /find-school.
// Swipeable pages driven by one scroll value on the UI thread: the orb moves
// with parallax, copy fades by distance, the progress pill stretches with the
// swipe. The orb floats and its ring turns slowly; all ambient motion stops
// when the device asks for reduced motion.

import { useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import Animated, {
  Easing, Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue,
  withRepeat, withTiming, type SharedValue,
} from "react-native-reanimated";
import { Button, Text } from "@/components/ui";
import { Icon, type IconName } from "@/components/ui/Icon";
import { useTheme } from "@/context/ThemeContext";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { brand, marketing, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

const LOGO_LIGHT = require("@/assets/gmis_logo_light.png");
const LOGO_DARK = require("@/assets/gmis_logo_dark.png");

interface Page { icon: IconName; tint: string; wash: string; eyebrow: string; title: string; body: string }

const PAGES: Page[] = [
  { icon: "academic-faculty", tint: brand.blue, wash: brand.blueAlpha15, eyebrow: "One portal",
    title: "Your school, wherever you are",
    body: "Nursery to postgraduate, in any country. Timetable, results, fees and news from your own school, in one secure app." },
  { icon: "nav-results", tint: brand.emerald, wash: brand.emeraldAlpha15, eyebrow: "Progress",
    title: "Know where you stand",
    body: "Results and report cards the moment they're published. Attendance, assignments and what's next, all in one view." },
  { icon: "nav-payments", tint: brand.gold, wash: brand.goldAlpha15, eyebrow: "Fees",
    title: "Pay fees without the queue",
    body: "Use the methods your school accepts: card, bank transfer or mobile money. Every receipt is kept for you." },
  { icon: "nav-chat", tint: brand.purple, wash: brand.purpleAlpha15, eyebrow: "Together",
    title: "Everyone in the loop",
    body: "Parents, teachers and learners stay connected with safe messages, notices and approvals that move." },
];

export default function Onboarding() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const x = useSharedValue(0);
  const [page, setPage] = useState(0);
  const listRef = useRef<Animated.ScrollView>(null);

  const onScroll = useAnimatedScrollHandler((e) => { x.value = e.contentOffset.x; });
  const last = page === PAGES.length - 1;
  const finish = () => router.replace("/find-school");
  const next = () => {
    if (last) return finish();
    listRef.current?.scrollTo({ x: (page + 1) * width, animated: true });
  };

  return (
    <SafeAreaView style={[layout.fill, { backgroundColor: colors.bg.primary }]} edges={["top", "bottom"]}>
      <View style={[layout.rowBetween, s.header]}>
        <Image source={isDark ? LOGO_DARK : LOGO_LIGHT} style={s.logo} resizeMode="contain" accessibilityLabel="GMIS" />
        {!last ? (
          <Pressable onPress={finish} hitSlop={12} accessibilityRole="button" accessibilityLabel="Skip introduction">
            <Text variant="label" color="muted">Skip</Text>
          </Pressable>
        ) : <View />}
      </View>

      <Animated.ScrollView ref={listRef} horizontal pagingEnabled showsHorizontalScrollIndicator={false} bounces={false}
        onScroll={onScroll} scrollEventThrottle={16}
        onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}>
        {PAGES.map((p, i) => <Slide key={p.title} page={p} index={i} x={x} width={width} reduced={reduced} />)}
      </Animated.ScrollView>

      <View style={s.footer}>
        <View style={[layout.row, { gap: spacing[2], justifyContent: "center" }]} accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: PAGES.length, now: page + 1 }}>
          {PAGES.map((p, i) => <Dot key={p.title} index={i} x={x} width={width} tint={p.tint} idle={colors.border.DEFAULT} />)}
        </View>
        <View style={{ alignSelf: "stretch" }}><Button label={last ? "Find my school" : "Continue"} variant="primary" size="lg" onPress={next} /></View>
        <Text variant="micro" color="muted" align="center">Your school gives you your sign-in details.</Text>
      </View>
    </SafeAreaView>
  );
}

function Slide({ page, index, x, width, reduced }: { page: Page; index: number; x: SharedValue<number>; width: number; reduced: boolean }) {
  const float = useSharedValue(0);
  const spin = useSharedValue(0);
  useEffect(() => {
    if (reduced) { float.value = 0; spin.value = 0; return; }
    float.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
    spin.value = withRepeat(withTiming(1, { duration: 24000, easing: Easing.linear }), -1, false);
  }, [reduced]);

  const range = [(index - 1) * width, index * width, (index + 1) * width];
  const orbStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(x.value, range, [width * 0.35, 0, -width * 0.35], Extrapolation.CLAMP) },
      { translateY: -8 * float.value },
      { scale: interpolate(x.value, range, [0.8, 1, 0.8], Extrapolation.CLAMP) },
    ] as const as any,
    opacity: interpolate(x.value, range, [0, 1, 0], Extrapolation.CLAMP),
  }));
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const copyStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.value, range, [0, 1, 0], Extrapolation.CLAMP),
    transform: [{ translateY: interpolate(x.value, range, [16, 0, 16], Extrapolation.CLAMP) }],
  }));

  return (
    <View style={[{ width }, s.slide]}>
      <Animated.View style={[s.orbWrap, orbStyle]}>
        <Animated.View style={[s.ring, { borderColor: page.tint }, ringStyle]}>
          <View style={[s.ringDot, { backgroundColor: page.tint }]} />
        </Animated.View>
        <View style={[s.orb, { backgroundColor: page.wash }]}>
          <View style={[s.orbCore, { backgroundColor: page.tint }]}>
            <Icon name={page.icon} size="2xl" color={marketing.onBrand} />
          </View>
        </View>
      </Animated.View>
      <Animated.View style={[s.copy, copyStyle]}>
        <Text variant="micro" weight="semibold" style={{ color: page.tint, letterSpacing: 1, textTransform: "uppercase" }}>{page.eyebrow}</Text>
        <Text variant="title" weight="bold" color="primary" align="center" style={{ marginTop: spacing[2] }}>{page.title}</Text>
        <Text variant="body" color="secondary" align="center" style={{ marginTop: spacing[3], maxWidth: 360 }}>{page.body}</Text>
      </Animated.View>
    </View>
  );
}

function Dot({ index, x, width, tint, idle }: { index: number; x: SharedValue<number>; width: number; tint: string; idle: string }) {
  const style = useAnimatedStyle(() => {
    const d = Math.abs(x.value / Math.max(1, width) - index);
    const t = Math.max(0, 1 - d);
    return { width: 8 + 18 * t, opacity: 0.35 + 0.65 * t };
  });
  return (
    <Animated.View style={[s.dot, { backgroundColor: idle }, style]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: tint, borderRadius: radius.full }]} />
    </Animated.View>
  );
}

const ORB = 200;
const s = StyleSheet.create({
  header:  { paddingHorizontal: spacing[6], paddingVertical: spacing[3] },
  logo:    { width: 92, height: 30 },
  slide:   { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing[8] },
  orbWrap: { width: ORB + 48, height: ORB + 48, alignItems: "center", justifyContent: "center", marginBottom: spacing[8] },
  ring:    { position: "absolute", width: ORB + 44, height: ORB + 44, borderRadius: radius.full, borderWidth: 1, borderStyle: "dashed", opacity: 0.45 },
  ringDot: { position: "absolute", top: -5, left: (ORB + 44) / 2 - 5, width: 10, height: 10, borderRadius: radius.full },
  orb:     { width: ORB, height: ORB, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  orbCore: { width: 96, height: 96, borderRadius: radius["2xl"], alignItems: "center", justifyContent: "center" },
  copy:    { alignItems: "center" },
  footer:  { paddingHorizontal: spacing[6], paddingBottom: spacing[4], gap: spacing[4] },
  dot:     { height: 8, borderRadius: radius.full, overflow: "hidden" },
});
