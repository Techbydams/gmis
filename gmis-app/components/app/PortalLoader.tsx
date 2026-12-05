/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Full-screen loader shown while a school portal resolves and while the
// signed-in user is restored. Light, calm, branded: the school's logo (or the
// GMIS mark before the school is known) in a white tile with a soft breathing
// halo, the school name, and a thin indeterminate bar. Replaces the old
// spinner on a dark screen.

import { useEffect, useRef } from "react";
import { View, Animated, Easing, Image, Platform, StyleSheet } from "react-native";
import { Text } from "@/components/ui";
import { SchoolLogo } from "@/components/ui/SchoolLogo";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { brand, light, radius, spacing } from "@/theme/tokens";
import { layout } from "@/styles/shared";

const GMIS_MARK = require("@/assets/gmis_logo_light.png");

export function PortalLoader({ name, logoUrl, label = "Loading your portal" }: { name?: string | null; logoUrl?: string | null; label?: string }) {
  const reduced = useReducedMotion();
  const breathe = useRef(new Animated.Value(0)).current;
  const slide   = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (reduced) return;
    const a = Animated.loop(Animated.sequence([
      Animated.timing(breathe, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      Animated.timing(breathe, { toValue: 0, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    ]));
    const b = Animated.loop(Animated.timing(slide, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }));
    a.start(); b.start();
    return () => { a.stop(); b.stop(); };
  }, [reduced]);

  const haloScale   = breathe.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] });
  const haloOpacity = breathe.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0.15] });
  const barX        = slide.interpolate({ inputRange: [0, 1], outputRange: [-80, 160] });

  return (
    <View style={[layout.fill, layout.centred, styles.root, Platform.OS === "web" && (styles.webBg as any)]} accessibilityRole="progressbar" accessibilityLabel={label}>
      <View style={styles.mark}>
        <Animated.View style={[styles.halo, { opacity: haloOpacity, transform: [{ scale: haloScale }] }]} />
        <View style={styles.tile}>
          {name ? <SchoolLogo name={name} logoUrl={logoUrl ?? undefined} size={56} rounded="lg" />
                : <Image source={GMIS_MARK} style={styles.gmis} resizeMode="contain" />}
        </View>
      </View>
      {name ? <Text variant="subtitle" color="primary" align="center" style={{ marginTop: spacing[6] }} numberOfLines={2}>{name}</Text> : null}
      <Text variant="caption" color="muted" align="center" style={{ marginTop: spacing[2] }}>{label}</Text>
      <View style={styles.track}>
        <Animated.View style={[styles.bar, { transform: [{ translateX: reduced ? 40 : barX }] }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root:  { backgroundColor: light.bg.primary, paddingHorizontal: spacing[6] },
  webBg: { backgroundImage: `radial-gradient(60% 50% at 50% 30%, ${brand.blueAlpha15}, transparent 70%), linear-gradient(180deg, ${light.bg.card}, ${light.bg.primary})` },
  mark:  { width: 112, height: 112, alignItems: "center", justifyContent: "center" },
  halo:  { position: "absolute", width: 112, height: 112, borderRadius: radius.full, backgroundColor: brand.blueAlpha20 },
  tile:  { width: 84, height: 84, borderRadius: radius["2xl"], backgroundColor: light.bg.card, alignItems: "center", justifyContent: "center",
           shadowColor: brand.blue, shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  gmis:  { width: 56, height: 56 },
  track: { width: 160, height: 4, borderRadius: radius.full, backgroundColor: brand.blueAlpha10, overflow: "hidden", marginTop: spacing[6] },
  bar:   { width: 80, height: 4, borderRadius: radius.full, backgroundColor: brand.blue },
});
