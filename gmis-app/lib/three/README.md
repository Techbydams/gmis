# Three.js in GMIS

Three.js is the 3D/animation engine for GMIS (web + iOS + Android).

## Packages (already installed)

| Package | Purpose |
|---------|---------|
| `three` / `@types/three` | Core engine |
| `@react-three/fiber` | React renderer for Three.js (web entry + `/native` entry) |
| `expo-gl` | WebGL context on iOS/Android (used by `@react-three/fiber/native`) |

Add helpers with `npx expo install @react-three/drei` when a scene needs them. Check that drei's native entry supports what you need first.

## How to build a scene

1. Use `components/three/ThreeCanvas` and never mount a raw `<Canvas>`. Metro serves `ThreeCanvas.native.tsx` on devices automatically.
2. Keep each scene in its own file under `components/three/scenes/`.
   **Bundle warning:** with `web.output: "static"` and no async routes, Metro does **not** split `import()` / `React.lazy` into separate web chunks. Anything reachable from a route ends up in the shared `__common` bundle, so every portal page downloads it (`three` alone is several hundred KB). Before shipping 3D on the web, either enable Expo Router async routes (`expo-router` plugin `asyncRoutes`) and re-verify the bundle split, or keep 3D confined to the landing route group and confirm with `npx expo export -p web` that `WebGLRenderer` appears only in that route's chunk.
3. Colors come from `theme/tokens.ts`. Pass token values into materials, never raw hex.
4. Motion must respect `useReducedMotion()`. `ThreeCanvas` already switches to `frameloop="demand"`; scenes should also skip autoplay animations when it is true.
5. Pause scenes that are off-screen (`paused` prop) and dispose of geometries and textures you create manually.
6. Load assets from the app bundle or our own storage. The web CSP (`vercel.json`) blocks third-party CDNs. If a scene truly needs an external origin, add it to the CSP deliberately.

## Status

The foundation is ready. Scenes will be added from the animation prompts.
