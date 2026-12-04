// ============================================================
// GMIS — Platform console motion helpers
// FadeIn: rise-and-fade entrance, staggered by `delay`. Re-runs
// whenever `motionKey` changes (e.g. a tab switch), so content
// transitions instead of snapping. Respects reduced motion.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, type StyleProp, type ViewStyle } from "react-native";
import { useReducedMotion } from "@/lib/three/useReducedMotion";
import { duration, spacing } from "@/theme/tokens";

interface FadeInProps {
  children:   ReactNode;
  delay?:     number;
  motionKey?: string | number;
  style?:     StyleProp<ViewStyle>;
}

export function FadeIn({ children, delay = 0, motionKey, style }: FadeInProps) {
  const reduced = useReducedMotion();
  const t = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) { t.setValue(1); return; }
    t.setValue(0);
    const anim = Animated.timing(t, {
      toValue: 1,
      duration: duration.slower,
      delay,
      easing: Easing.bezier(0.22, 1, 0.36, 1),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [motionKey, reduced, delay, t]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: t,
          transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [spacing[3], 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}
