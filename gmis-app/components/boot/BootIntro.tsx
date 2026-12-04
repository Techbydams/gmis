/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// iOS/Android launch hand-off. The native splash (app.json expo-splash-screen:
// splash-logo.png on light.bg.primary, splash-logo-dark.png on dark.bg.primary,
// following the phone's appearance) stays up until `ready`; then this overlay —
// the same image, size and background — takes over without a jump, settles with
// a soft pulse ring and fades into the app. ~900 ms; a plain 180 ms fade when
// the device asks for reduced motion. Web never renders it.

import { useEffect, useState } from "react";
import { Platform, StyleSheet, useColorScheme, View } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withDelay, withSequence, withTiming } from "react-native-reanimated";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { brand, dark, light, radius } from "@/theme/tokens";

const SPLASH_LIGHT = require("@/assets/splash-logo.png");
const SPLASH_DARK = require("@/assets/splash-logo-dark.png");
const LOGO_W = 180; // matches app.json expo-splash-screen imageWidth

if (Platform.OS !== "web") SplashScreen.preventAutoHideAsync().catch(() => {});

export function BootIntro({ ready }: { ready: boolean }) {
  const reduced = useReducedMotion();
  const isDark = useColorScheme() === "dark";
  const [done, setDone] = useState(Platform.OS === "web");
  const logoScale = useSharedValue(1);
  const logoOpacity = useSharedValue(1);
  const ring = useSharedValue(0);
  const veil = useSharedValue(1);

  useEffect(() => {
    if (done || !ready) return;
    SplashScreen.hideAsync().catch(() => {});
    const finish = () => setDone(true);
    if (reduced) {
      veil.value = withTiming(0, { duration: 180 }, (f) => { if (f) runOnJS(finish)(); });
      return;
    }
    const out = Easing.bezier(0.22, 1, 0.36, 1);
    logoScale.value = withSequence(withTiming(0.94, { duration: 220, easing: out }), withTiming(1.06, { duration: 420, easing: out }));
    ring.value = withTiming(1, { duration: 700, easing: out });
    logoOpacity.value = withDelay(420, withTiming(0, { duration: 260 }));
    veil.value = withDelay(560, withTiming(0, { duration: 320, easing: out }, (f) => { if (f) runOnJS(finish)(); }));
  }, [ready, reduced, done]);

  // Never hold the app hostage: if loading stalls, reveal after 4 s.
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => { const t = setTimeout(() => setTimedOut(true), 4000); return () => clearTimeout(t); }, []);
  useEffect(() => { if (timedOut && !ready && !done) { SplashScreen.hideAsync().catch(() => {}); veil.value = withTiming(0, { duration: 200 }, (f) => { if (f) runOnJS(setDone)(true); }); } }, [timedOut]);

  const veilStyle = useAnimatedStyle(() => ({ opacity: veil.value }));
  const logoStyle = useAnimatedStyle(() => ({ opacity: logoOpacity.value, transform: [{ scale: logoScale.value }] }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: (1 - ring.value) * 0.5, transform: [{ scale: 0.6 + ring.value * 1.4 }] }));

  if (done) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.center, { backgroundColor: isDark ? dark.bg.primary : light.bg.primary, zIndex: 999 }, veilStyle]}>
      <Animated.View style={[s.ring, { borderColor: brand.blue }, ringStyle]} />
      <Animated.Image source={isDark ? SPLASH_DARK : SPLASH_LIGHT} resizeMode="contain" style={[{ width: LOGO_W, height: LOGO_W }, logoStyle]} />
      <View />
    </Animated.View>
  );
}

const s = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  ring:   { position: "absolute", width: LOGO_W * 1.15, height: LOGO_W * 1.15, borderRadius: radius.full, borderWidth: 2 },
});
