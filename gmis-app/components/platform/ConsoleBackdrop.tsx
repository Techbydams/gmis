// ============================================================
// GMIS â€” Platform console backdrop (web only)
// Light, slow-looping ambient scene behind the console: soft
// brand-tinted light drifting over a faint dot grid. It is the
// daytime sibling of the sign-in AuthBackdrop. Static CSS only
// (no user or database values). Honours prefers-reduced-motion.
// Renders nothing on native.
// ============================================================

/* Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â·
   GMIS Â· A product of DAMS Technologies Â· gmis.app
   Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· Â· */

import { Platform } from "react-native";
import { brand, marketing } from "@/theme/tokens";
import { useTheme } from "@/context/ThemeContext";

function css(isDark: boolean) {
  const a = isDark ? brand.blueAlpha20   : marketing.blueSoft;
  const b = isDark ? brand.indigoAlpha15 : marketing.indigoSoft;
  const c = isDark ? brand.goldAlpha10   : marketing.goldSoft;
  const dot = isDark ? marketing.onBrandFaint : marketing.lineStrong;
  return `
.gcb{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:0}
.gcb-o{position:absolute;border-radius:50%;filter:blur(80px);will-change:transform}
.gcb-o.a{width:48vmax;height:48vmax;left:-12vmax;top:-18vmax;background:${a};animation:gcb-a 28s ease-in-out infinite}
.gcb-o.b{width:40vmax;height:40vmax;right:-14vmax;top:30%;background:${b};animation:gcb-b 34s ease-in-out infinite}
.gcb-o.c{width:26vmax;height:26vmax;left:38%;bottom:-14vmax;background:${c};animation:gcb-c 38s ease-in-out infinite}
.gcb-dots{position:absolute;inset:0;background-image:radial-gradient(${dot} 1px,transparent 1px);background-size:28px 28px;opacity:.45;-webkit-mask-image:linear-gradient(180deg,#000,transparent 70%);mask-image:linear-gradient(180deg,#000,transparent 70%)}
@keyframes gcb-a{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(10vmax,6vmax) scale(1.1)}}
@keyframes gcb-b{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(-8vmax,-6vmax) scale(.92)}}
@keyframes gcb-c{0%,100%{transform:translate(0,0)}50%{transform:translate(-10vmax,-8vmax)}}
@media (prefers-reduced-motion:reduce){.gcb-o{animation:none}}
`;
}

export function ConsoleBackdrop() {
  const { isDark } = useTheme();
  if (Platform.OS !== "web") return null;
  return (
    <div className="gcb" aria-hidden>
      <style>{css(isDark)}</style>
      <b className="gcb-o a" />
      <b className="gcb-o b" />
      <b className="gcb-o c" />
      <div className="gcb-dots" />
    </div>
  );
}
