/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * ThreeCanvas (iOS / Android) — @react-three/fiber/native on expo-gl.
 * Same props as the web version so scenes are written once.
 */

import { Canvas, type CanvasProps } from "@react-three/fiber/native";
import { useReducedMotion } from "@/lib/three/useReducedMotion";

export interface ThreeCanvasProps extends CanvasProps {
  /** Pause the render loop entirely (e.g. off-screen). */
  paused?: boolean;
}

export function ThreeCanvas({ paused, frameloop, ...rest }: ThreeCanvasProps) {
  const reducedMotion = useReducedMotion();
  return (
    <Canvas
      frameloop={paused ? "never" : reducedMotion ? "demand" : frameloop ?? "always"}
      {...rest}
    />
  );
}

export default ThreeCanvas;
