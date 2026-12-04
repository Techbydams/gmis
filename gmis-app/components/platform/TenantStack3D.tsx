// ============================================================
// GMIS — Tenant stack (CSS 3D, web only)
// An isometric stack of glass slabs, one per tenant layer
// (platform → schools → portals), slowly turning, with a pulse
// travelling up the stack. Pure CSS transforms, so no three.js
// lands in the shared web bundle (see lib/three/README.md).
// Static CSS only. Honours prefers-reduced-motion.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Platform } from "react-native";
import { brand, marketing } from "@/theme/tokens";

const CSS = `
.gts{position:relative;width:220px;height:200px;perspective:900px;pointer-events:none}
.gts-r{position:absolute;inset:0;transform-style:preserve-3d;transform:rotateX(58deg) rotateZ(-38deg);animation:gts-turn 18s ease-in-out infinite}
.gts-s{position:absolute;left:40px;top:30px;width:140px;height:140px;border-radius:22px;border:1px solid ${marketing.glassBorder};backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 18px 40px ${marketing.shadowBlue};transform-style:preserve-3d}
.gts-s.l0{background:linear-gradient(135deg,${brand.blueAlpha30},${brand.indigoAlpha20});transform:translateZ(0);animation:gts-float 6s ease-in-out infinite}
.gts-s.l1{background:linear-gradient(135deg,${marketing.glassStrong},${marketing.blueAlpha16});transform:translateZ(34px);animation:gts-float 6s ease-in-out .4s infinite}
.gts-s.l2{background:linear-gradient(135deg,${marketing.glass},${marketing.indigoAlpha12});transform:translateZ(68px);animation:gts-float 6s ease-in-out .8s infinite}
.gts-g{position:absolute;inset:16px;border-radius:14px;background-image:linear-gradient(${marketing.blueAlpha16} 1px,transparent 1px),linear-gradient(90deg,${marketing.blueAlpha16} 1px,transparent 1px);background-size:20px 20px}
.gts-d{position:absolute;width:10px;height:10px;border-radius:50%;background:${brand.blue};box-shadow:0 0 14px ${brand.blue}}
.gts-d.g{background:${brand.gold};box-shadow:0 0 14px ${brand.gold}}
.gts-d.e{background:${brand.emerald};box-shadow:0 0 14px ${brand.emerald}}
.gts-p{position:absolute;left:105px;top:95px;width:10px;height:10px;border-radius:50%;background:${brand.cyan};box-shadow:0 0 18px ${brand.cyan};animation:gts-pulse 3.2s ease-in-out infinite}
@keyframes gts-turn{0%,100%{transform:rotateX(58deg) rotateZ(-38deg)}50%{transform:rotateX(54deg) rotateZ(-22deg)}}
@keyframes gts-float{0%,100%{margin-top:0}50%{margin-top:-6px}}
@keyframes gts-pulse{0%{transform:translateZ(0);opacity:0}15%{opacity:1}85%{opacity:1}100%{transform:translateZ(90px);opacity:0}}
@media (prefers-reduced-motion:reduce){.gts-r,.gts-s,.gts-p{animation:none!important}}
`;

export function TenantStack3D() {
  if (Platform.OS !== "web") return null;
  return (
    <div className="gts" aria-hidden>
      <style>{CSS}</style>
      <div className="gts-r">
        <div className="gts-s l0"><div className="gts-g" /></div>
        <div className="gts-s l1">
          <div className="gts-d" style={{ left: 28, top: 30 }} />
          <div className="gts-d g" style={{ left: 92, top: 52 }} />
          <div className="gts-d e" style={{ left: 50, top: 96 }} />
        </div>
        <div className="gts-s l2">
          <div className="gts-d" style={{ left: 100, top: 26 }} />
          <div className="gts-d e" style={{ left: 30, top: 70 }} />
        </div>
        <div className="gts-p" />
      </div>
    </div>
  );
}
