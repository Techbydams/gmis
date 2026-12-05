/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */
// ============================================================
// GMIS — Auth backdrop (web only)
// A slow, looping scene behind the sign-in and find-school
// screens: drifting brand-colour light, a glossy sweep and a
// faint grid. If a video is dropped at public/media/auth-loop.mp4
// it fades in over the
// gradient; until then the animated gradient is the scene.
// Honours prefers-reduced-motion. Renders nothing on native.
// ============================================================
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { brand, marketing } from "@/theme/tokens";

const VIDEO_SRC = "/media/auth-loop.mp4";

// Static CSS only (no user or database values).
const CSS = `
.gab{position:fixed;inset:0;z-index:0;overflow:hidden;background:radial-gradient(120% 90% at 15% 10%,${marketing.sceneMid} 0%,${marketing.sceneDeep} 62%);pointer-events:none;z-index:0}
.gab-o{position:absolute;border-radius:50%;filter:blur(70px);opacity:.75;will-change:transform}
.gab-o.a{width:58vmax;height:58vmax;left:-18vmax;top:-20vmax;background:${brand.blue};animation:gab-a 22s ease-in-out infinite}
.gab-o.b{width:46vmax;height:46vmax;right:-16vmax;top:18%;background:${brand.indigo};animation:gab-b 26s ease-in-out infinite}
.gab-o.c{width:30vmax;height:30vmax;left:30%;bottom:-16vmax;background:${brand.gold};opacity:.38;animation:gab-c 30s ease-in-out infinite}
.gab-grid{position:absolute;inset:0;background-image:linear-gradient(${marketing.onBrandFaint} 1px,transparent 1px),linear-gradient(90deg,${marketing.onBrandFaint} 1px,transparent 1px);background-size:56px 56px;opacity:.35;-webkit-mask-image:radial-gradient(80% 70% at 50% 40%,#000 20%,transparent 80%);mask-image:radial-gradient(80% 70% at 50% 40%,#000 20%,transparent 80%)}
.gab-sheen{position:absolute;inset:-50%;background:linear-gradient(115deg,transparent 42%,${marketing.onBrandFaint} 48%,${marketing.onBrandLine} 50%,${marketing.onBrandFaint} 52%,transparent 58%);animation:gab-sweep 9s ease-in-out infinite}
.gab-v{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 1.2s ease}
.gab-v.on{opacity:.85}
.gab-veil{position:absolute;inset:0;background:linear-gradient(180deg,transparent 40%,${marketing.sceneDeep} 130%)}
@keyframes gab-a{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(12vmax,8vmax) scale(1.12)}}
@keyframes gab-b{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(-10vmax,10vmax) scale(.9)}}
@keyframes gab-c{0%,100%{transform:translate(0,0)}50%{transform:translate(-14vmax,-10vmax)}}
@keyframes gab-sweep{0%{transform:translateX(-60%)}55%,100%{transform:translateX(60%)}}
.gab.typing .gab-o,.gab.typing .gab-sheen{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.gab-o,.gab-sheen{animation:none}.gab-sheen{display:none}}
`;

export function AuthBackdrop() {
  const ref = useRef<HTMLVideoElement>(null);
  const [video, setVideo] = useState(false);

  // The video is optional: show it only once it can actually play.
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const ok = () => setVideo(true);
    if (v.readyState >= 3) ok();
    v.addEventListener("canplay", ok);
    return () => v.removeEventListener("canplay", ok);
  }, []);

  // While a field is focused (keyboard up), pause the video and drifting light.
  // Heavy blur over moving video made the card and keyboard move out of step on iPhones.
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "web" || typeof document === "undefined") return;
    const isField = (e: Event) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? "");
    const on  = (e: Event) => { if (isField(e)) setTyping(true); };
    const off = (e: Event) => { if (isField(e)) setTyping(false); };
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    return () => { document.removeEventListener("focusin", on); document.removeEventListener("focusout", off); };
  }, []);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (typing) v.pause(); else v.play().catch(() => {});
  }, [typing]);

  if (Platform.OS !== "web") return null;
  return (
    <div className={`gab ${typing ? "typing" : ""}`} aria-hidden>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <b className="gab-o a" />
      <b className="gab-o b" />
      <b className="gab-o c" />
      <video
        ref={ref}
        className={`gab-v ${video ? "on" : ""}`}
        src={VIDEO_SRC}
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
      />
      <div className="gab-grid" />
      <div className="gab-sheen" />
      <div className="gab-veil" />
    </div>
  );
}
