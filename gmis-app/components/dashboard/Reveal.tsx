/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Staggered fade-up on mount; skipped when the device asks for reduced motion.
// Own file so components/premium/Kit and components/dashboard/Kit can both use
// it without importing each other.

import { type ReactNode } from "react";
import { View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { useReducedMotion } from "@/lib/three/useReducedMotion";

export function Reveal({ index = 0, children }: { index?: number; children: ReactNode }) {
  const reduced = useReducedMotion();
  if (reduced) return <View>{children}</View>;
  return <Animated.View entering={FadeInDown.duration(360).delay(Math.min(index, 8) * 55)}>{children}</Animated.View>;
}
