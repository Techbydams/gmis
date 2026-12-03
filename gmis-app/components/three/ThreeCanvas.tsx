/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * ThreeCanvas (web) — the single entry point for Three.js scenes in GMIS.
 * Metro picks ThreeCanvas.native.tsx on iOS/Android (expo-gl backed).
 *
 * Usage:
 *   <ThreeCanvas camera={{ position: [0, 0, 5] }}>
 *     <ambientLight />
 *     <mesh><boxGeometry /><meshStandardMaterial /></mesh>
 *   </ThreeCanvas>
 *
 * Load scenes lazily (React.lazy / dynamic import) from the screen that
 * needs them so three.js stays out of the portal bundles.
 */

import { Canvas, type CanvasProps } from "@react-three/fiber";
import { useReducedMotion } from "@/lib/three/useReducedMotion";

export interface ThreeCanvasProps extends CanvasProps {
  /** Pause the render loop entirely (e.g. off-screen). */
  paused?: boolean;
}

export function ThreeCanvas({ paused, frameloop, dpr, gl, ...rest }: ThreeCanvasProps) {
  const reducedMotion = useReducedMotion();
  return (
    <Canvas
      // Respect OS reduced-motion: render on demand instead of every frame.
      frameloop={paused ? "never" : reducedMotion ? "demand" : frameloop ?? "always"}
      dpr={dpr ?? [1, 2]}
      gl={{ antialias: true, powerPreference: "high-performance", alpha: true, ...(gl as object) }}
      {...rest}
    />
  );
}

export default ThreeCanvas;
