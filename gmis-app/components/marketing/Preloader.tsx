/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// First-visit preloader for the public site: the GMIS mark on a glass tile turning
// in 3D, two orbit rings and a progress line. Pure CSS transforms (GPU-composited),
// so it is drawn from the static HTML before any JavaScript arrives and never lags;
// a WebGL scene here would itself have to wait for a 750 KB download.
//
// It stays up until fonts and the page's first images are ready (at least ~1.2 s,
// at most ~3 s after navigation), then fades and hands over: text animations
// restart, scroll effects and the 3D hero start (whenSiteReady). Shown once per
// page load; moving between pages afterwards is instant. If scripts never run,
// CSS hides it after 8 s.

import { useEffect, useState } from "react";

const MIN_MS = 1200;
const MAX_MS = 3000;

let ready = false;
let waiting: (() => void)[] = [];
let shownOnce = false;

/** Resolves when the preloader has finished (immediately on later pages). */
export function whenSiteReady(): Promise<void> {
  return ready ? Promise.resolve() : new Promise((r) => waiting.push(r));
}
function markReady() {
  if (ready) return;
  ready = true;
  waiting.forEach((r) => r());
  waiting = [];
}

export function usePreloader() {
  // Server render and first hydration both start "on" (no mismatch); pages mounted
  // later in the same visit start "gone".
  const [phase, setPhase] = useState<"on" | "out" | "gone">(shownOnce ? "gone" : "on");

  useEffect(() => {
    if (shownOnce) { markReady(); return; }
    shownOnce = true;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (!window.location.hash) window.scrollTo(0, 0);
      setPhase("out");
      markReady();
      setTimeout(() => setPhase("gone"), 700);
    };
    const since = () => performance.now(); // ms since navigation start
    const fonts = (document as any).fonts?.ready ?? Promise.resolve();
    const images = Array.from(document.querySelectorAll<HTMLImageElement>("main img[loading='eager']"))
      .map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()));
    Promise.all([fonts, ...images]).then(() => setTimeout(finish, Math.max(0, MIN_MS - since())));
    const cap = setTimeout(finish, Math.max(0, MAX_MS - since()));
    return () => clearTimeout(cap);
  }, []);

  return phase;
}

export function Preloader({ phase }: { phase: "on" | "out" | "gone" }) {
  if (phase === "gone") return null;
  return (
    <div className={`gm-boot ${phase === "out" ? "out" : ""}`} role="progressbar" aria-label="Loading GMIS" aria-busy={phase === "on"}>
      <link rel="preload" as="image" href="/brand/gmis-mark-192.webp" />
      <div className="gm-boot-stage">
        <span className="gm-boot-ring r1" aria-hidden><i /></span>
        <span className="gm-boot-ring r2" aria-hidden><i /></span>
        <div className="gm-boot-tile">
          <img src="/brand/gmis-mark-192.webp" alt="" width={72} height={72} />
          <span className="gm-boot-shine" aria-hidden />
        </div>
      </div>
      <div className="gm-boot-bar" aria-hidden><b /></div>
    </div>
  );
}

export const BOOT_CSS = `
.gm-boot{position:fixed;inset:0;z-index:200;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;
  background:radial-gradient(60% 50% at 50% 42%,var(--c-blueSoft),var(--c-white) 70%);
  transition:opacity .6s var(--ease-out),visibility .6s,transform .7s var(--ease-out);animation:gm-boot-fail .4s 8s forwards}
.gm-boot.out{opacity:0;visibility:hidden;transform:scale(1.04);pointer-events:none}
.gm-boot-stage{position:relative;width:200px;height:200px;perspective:700px;transform-style:preserve-3d}
.gm-boot-tile{position:absolute;inset:44px;border-radius:30px;display:grid;place-items:center;overflow:hidden;
  background:linear-gradient(145deg,var(--c-white),var(--c-blueSoft));border:1px solid var(--c-blueAlpha16);
  box-shadow:0 18px 40px var(--c-blueAlpha16),inset 0 1px 0 var(--c-white);
  transform-style:preserve-3d;will-change:transform;animation:gm-boot-turn 2.6s cubic-bezier(.65,0,.35,1) infinite}
.gm-boot-tile img{width:76px;height:76px;object-fit:contain;transform:translateZ(18px)}
.gm-boot-shine{position:absolute;inset:-40%;background:linear-gradient(115deg,transparent 42%,rgba(255,255,255,.85) 50%,transparent 58%);
  animation:gm-boot-shine 2.6s cubic-bezier(.65,0,.35,1) infinite}
.gm-boot-ring{position:absolute;inset:0;border-radius:50%;border:2px solid var(--c-blue);opacity:.35;transform-style:preserve-3d;will-change:transform}
.gm-boot-ring.r1{animation:gm-boot-orbit1 3.2s linear infinite}
.gm-boot-ring.r2{inset:12px;border-color:var(--c-indigo);animation:gm-boot-orbit2 4.4s linear infinite}
.gm-boot-ring i{position:absolute;top:-5px;left:calc(50% - 5px);width:10px;height:10px;border-radius:50%;background:var(--c-blue);box-shadow:0 0 12px var(--c-blue)}
.gm-boot-ring.r2 i{background:var(--c-gold);box-shadow:0 0 12px var(--c-gold)}
.gm-boot-bar{width:132px;height:3px;border-radius:3px;background:var(--c-blueAlpha16);overflow:hidden}
.gm-boot-bar b{display:block;height:100%;width:100%;border-radius:inherit;background:linear-gradient(90deg,var(--c-blue),var(--c-indigo));
  transform-origin:left;animation:gm-boot-fill 2.8s cubic-bezier(.16,1,.3,1) forwards}
@keyframes gm-boot-turn{0%{transform:rotateX(12deg) rotateY(-32deg) translateY(0)}50%{transform:rotateX(-8deg) rotateY(32deg) translateY(-8px)}100%{transform:rotateX(12deg) rotateY(-32deg) translateY(0)}}
@keyframes gm-boot-shine{0%,30%{transform:translateX(-60%)}70%,100%{transform:translateX(60%)}}
@keyframes gm-boot-orbit1{from{transform:rotateX(68deg) rotateY(-12deg) rotateZ(0)}to{transform:rotateX(68deg) rotateY(-12deg) rotateZ(360deg)}}
@keyframes gm-boot-orbit2{from{transform:rotateX(64deg) rotateY(24deg) rotateZ(360deg)}to{transform:rotateX(64deg) rotateY(24deg) rotateZ(0)}}
@keyframes gm-boot-fill{from{transform:scaleX(.04)}to{transform:scaleX(.92)}}
@keyframes gm-boot-fail{to{opacity:0;visibility:hidden;pointer-events:none}}
.gm-js.gm-booting{height:100vh;overflow:hidden}
@media (prefers-reduced-motion:reduce){.gm-boot-tile,.gm-boot-shine,.gm-boot-ring{animation:none}.gm-boot-ring.r1{transform:rotateX(68deg)}.gm-boot-ring.r2{transform:rotateX(64deg) rotateY(24deg)}}
`;
