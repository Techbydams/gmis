// ============================================================
// GMIS — Marketing site stylesheet (web only)
// Every colour / spacing / radius below is derived from
// theme/tokens.ts and exposed as CSS custom properties scoped
// to .gm-root, so nothing leaks into the app portals.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { marketing as m, spacing, radius, zIndex } from "@/theme/tokens";

const spaceVars = Object.entries(spacing).map(([k, v]) => `--s-${k}:${v}px;`).join("");
const radiusVars = Object.entries(radius).map(([k, v]) => `--r-${k}:${v}px;`).join("");
const colorVars = Object.entries(m).map(([k, v]) => `--c-${k}:${v};`).join("");

export const FONT_HREF =
  "https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600;9..40,700&family=Space+Grotesk:wght@500;600;700&display=swap";

export const SITE_CSS = `
.gm-root{${colorVars}${spaceVars}${radiusVars}
  --font-display:"Space Grotesk",ui-sans-serif,system-ui,sans-serif;
  --font-body:"DM Sans",ui-sans-serif,system-ui,sans-serif;
  --ease-out:cubic-bezier(.16,1,.3,1);
  --ease-spring:cubic-bezier(.34,1.56,.64,1);
  --shadow-sm:0 1px 2px var(--c-shadowInk),0 4px 12px var(--c-shadowInk);
  --shadow-md:0 2px 4px var(--c-shadowInk),0 12px 32px var(--c-shadowInk);
  --shadow-lg:0 8px 16px var(--c-shadowInk),0 32px 80px rgba(15,23,42,.12);
  --shadow-blue:0 12px 32px var(--c-shadowBlue);
  --wrap:1200px;
  position:relative;min-height:100vh;overflow-x:clip;
  background:var(--c-white);color:var(--c-body);
  font-family:var(--font-body);font-size:16px;line-height:1.6;
  -webkit-font-smoothing:antialiased;scroll-behavior:smooth;
}
.gm-root *,.gm-root *::before,.gm-root *::after{box-sizing:border-box}
.gm-root a{color:inherit;text-decoration:none}
.gm-root h1,.gm-root h2,.gm-root h3,.gm-root h4{font-family:var(--font-display);color:var(--c-ink);margin:0;letter-spacing:-.02em;line-height:1.08}
.gm-root p{margin:0}
.gm-root ul{margin:0;padding:0;list-style:none}
.gm-root button{font-family:inherit;cursor:pointer}
.gm-root ::selection{background:var(--c-blueSoft);color:var(--c-ink)}

/* ── Layout ─────────────────────────────────────────── */
.gm-wrap{width:100%;max-width:var(--wrap);margin:0 auto;padding:0 var(--s-6)}
.gm-section{position:relative;padding:var(--s-24) 0}
.gm-section.tight{padding:var(--s-16) 0}
.gm-section.canvas{background:var(--c-canvas)}
.gm-grid{display:grid;gap:var(--s-6)}
.gm-g2{grid-template-columns:repeat(2,minmax(0,1fr))}
.gm-g3{grid-template-columns:repeat(3,minmax(0,1fr))}
.gm-g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.gm-split{display:grid;grid-template-columns:1.05fr 1fr;gap:var(--s-16);align-items:center}
.gm-split.rev>:first-child{order:2}
.gm-center{text-align:center;margin-left:auto;margin-right:auto}
.gm-stack>*+*{margin-top:var(--s-4)}
@media (max-width:1024px){.gm-g4{grid-template-columns:repeat(2,minmax(0,1fr))}.gm-split{grid-template-columns:1fr;gap:var(--s-12)}.gm-split.rev>:first-child{order:0}}
@media (max-width:760px){.gm-g2,.gm-g3,.gm-g4{grid-template-columns:1fr}.gm-section{padding:var(--s-16) 0}.gm-wrap{padding:0 var(--s-5)}}

/* ── Type ───────────────────────────────────────────── */
.gm-eyebrow{display:inline-flex;align-items:center;gap:var(--s-2);font:600 12px/1 var(--font-body);letter-spacing:.14em;text-transform:uppercase;color:var(--c-blue);padding:var(--s-2) var(--s-3);border-radius:var(--r-full);background:var(--c-blueAlpha8);border:1px solid var(--c-blueAlpha16)}
.gm-eyebrow i{width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 0 4px var(--c-blueAlpha16)}
.gm-display{font-size:clamp(40px,6.2vw,78px);font-weight:700;letter-spacing:-.035em;line-height:1.02}
.gm-h2{font-size:clamp(30px,4vw,50px);font-weight:700;letter-spacing:-.03em}
.gm-h3{font-size:clamp(20px,2vw,24px);font-weight:600}
.gm-lead{font-size:clamp(17px,1.5vw,20px);line-height:1.6;color:var(--c-body);max-width:640px}
.gm-muted{color:var(--c-muted)}
.gm-small{font-size:14px}
.gm-grad{background:linear-gradient(100deg,var(--c-blue) 0%,var(--c-indigo) 55%,var(--c-blue) 100%);background-size:200% auto;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent;animation:gm-shine 6s linear infinite}
.gm-underline{position:relative;white-space:nowrap}
.gm-underline::after{content:"";position:absolute;left:0;right:0;bottom:.04em;height:.18em;border-radius:var(--r-full);background:var(--c-goldAlpha20);z-index:-1;transform-origin:left;animation:gm-draw 1.2s .9s var(--ease-out) both}
.gm-head{max-width:760px;margin-bottom:var(--s-12)}
.gm-head.gm-center .gm-lead{margin:var(--s-4) auto 0}
.gm-head .gm-h2{margin-top:var(--s-4)}
.gm-head .gm-lead{margin-top:var(--s-4)}

/* Split word reveal */
.gm-words .w{display:inline-block;overflow:hidden;vertical-align:top;padding-bottom:.08em}
.gm-grad .w>span{background:linear-gradient(100deg,var(--c-blue) 0%,var(--c-indigo) 55%,var(--c-blue) 100%);background-size:200% auto;-webkit-background-clip:text;background-clip:text;-webkit-text-fill-color:transparent}
.gm-words .w>span{display:inline-block;transform:translateY(105%) rotateX(-40deg);transform-origin:bottom;opacity:0;animation:gm-word .9s var(--ease-out) forwards;animation-delay:calc(var(--i) * 60ms + 120ms)}

/* ── Buttons ────────────────────────────────────────── */
.gm-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:var(--s-2);height:48px;padding:0 var(--s-6);border-radius:var(--r-full);font:600 15px/1 var(--font-body);border:1px solid transparent;transition:transform .35s var(--ease-spring),box-shadow .35s var(--ease-out),background .25s;white-space:nowrap;overflow:hidden}
.gm-btn:active{transform:scale(.97)}
.gm-btn.primary{background:linear-gradient(135deg,var(--c-blue),var(--c-indigo));color:var(--c-white);box-shadow:var(--shadow-blue)}
.gm-btn.primary::before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.35) 50%,transparent 70%);transform:translateX(-120%);transition:transform .8s var(--ease-out)}
.gm-btn.primary:hover::before{transform:translateX(120%)}
.gm-btn.primary:hover{transform:translateY(-2px);box-shadow:0 18px 40px var(--c-shadowBlue)}
.gm-btn.ghost{background:var(--c-glassStrong);color:var(--c-ink);border-color:var(--c-lineStrong);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
.gm-btn.ghost:hover{border-color:var(--c-blue);color:var(--c-blue);transform:translateY(-2px)}
.gm-btn.sm{height:40px;padding:0 var(--s-5);font-size:14px}
.gm-btn.lg{height:56px;padding:0 var(--s-8);font-size:16px}
.gm-btn .arr{transition:transform .3s var(--ease-out);display:inline-flex}
.gm-btn:hover .arr{transform:translateX(4px)}
.gm-link{display:inline-flex;align-items:center;gap:var(--s-1);font-weight:600;color:var(--c-blue)}
.gm-link:hover{gap:var(--s-2)}
.gm-link{transition:gap .25s var(--ease-out)}

/* ── Glass + cards ──────────────────────────────────── */
.gm-glass{background:var(--c-glass);backdrop-filter:blur(18px) saturate(160%);-webkit-backdrop-filter:blur(18px) saturate(160%);border:1px solid var(--c-glassBorder);box-shadow:var(--shadow-md),inset 0 1px 0 rgba(255,255,255,.9)}
.gm-card{position:relative;background:var(--c-white);border:1px solid var(--c-line);border-radius:var(--r-2xl);padding:var(--s-8);box-shadow:var(--shadow-sm);transition:box-shadow .4s var(--ease-out),border-color .3s,transform .5s var(--ease-out)}
.gm-card:hover{box-shadow:var(--shadow-lg);border-color:var(--c-blueAlpha16)}
.gm-card.glass{background:var(--c-glass);backdrop-filter:blur(18px) saturate(160%);-webkit-backdrop-filter:blur(18px) saturate(160%);border-color:var(--c-glassBorder)}
.gm-card h3{margin:var(--s-5) 0 var(--s-2)}
.gm-ico{width:48px;height:48px;border-radius:var(--r-md);display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
.gm-ico.blue{background:var(--c-blueSoft)}.gm-ico.indigo{background:var(--c-indigoSoft)}.gm-ico.gold{background:var(--c-goldSoft)}.gm-ico.emerald{background:var(--c-emeraldSoft)}.gm-ico.coral{background:var(--c-coralSoft)}
.gm-chip{display:inline-flex;align-items:center;gap:var(--s-1);height:28px;padding:0 var(--s-3);border-radius:var(--r-full);font:600 12px/1 var(--font-body);background:var(--c-canvas);border:1px solid var(--c-line);color:var(--c-body)}
.gm-chip.blue{background:var(--c-blueSoft);color:var(--c-blueDeep);border-color:transparent}
.gm-chip.gold{background:var(--c-goldSoft);color:var(--c-goldInk);border-color:transparent}
.gm-chip.emerald{background:var(--c-emeraldSoft);color:var(--c-emeraldInk);border-color:transparent}
.gm-chip.indigo{background:var(--c-indigoSoft);color:var(--c-indigo);border-color:transparent}
.gm-chip.coral{background:var(--c-coralSoft);color:var(--c-coralInk);border-color:transparent}

/* 3D tilt (pointer) */
.gm-tilt{transform-style:preserve-3d;transform:perspective(1000px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg)) translateZ(0);transition:transform .6s var(--ease-out)}
.gm-tilt.live{transition:transform .08s linear}
.gm-tilt::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:radial-gradient(500px circle at var(--gx,50%) var(--gy,50%),rgba(255,255,255,.55),transparent 40%);opacity:0;transition:opacity .4s}
.gm-tilt.live::after{opacity:1}
.gm-tilt .pop{transform:translateZ(40px)}

/* ── Background atmosphere ──────────────────────────── */
.gm-aurora{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:0}
.gm-aurora b{position:absolute;border-radius:50%;filter:blur(80px);opacity:.55;animation:gm-float 18s ease-in-out infinite}
.gm-aurora b:nth-child(1){width:520px;height:520px;background:var(--c-blueSoft);top:-160px;right:-80px}
.gm-aurora b:nth-child(2){width:420px;height:420px;background:var(--c-indigoSoft);top:30%;left:-140px;animation-delay:-6s}
.gm-aurora b:nth-child(3){width:340px;height:340px;background:var(--c-goldSoft);bottom:-120px;right:20%;animation-delay:-11s}
.gm-gridbg{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(var(--c-inkAlpha4) 1px,transparent 1px),linear-gradient(90deg,var(--c-inkAlpha4) 1px,transparent 1px);background-size:56px 56px;mask-image:radial-gradient(ellipse 70% 60% at 50% 30%,#000 30%,transparent 75%);-webkit-mask-image:radial-gradient(ellipse 70% 60% at 50% 30%,#000 30%,transparent 75%)}
.gm-rel{position:relative;z-index:1}

/* ── Nav ────────────────────────────────────────────── */
.gm-progress{position:sticky;top:0;height:3px;z-index:${zIndex.toast};background:linear-gradient(90deg,var(--c-blue),var(--c-indigo),var(--c-gold));transform-origin:left;transform:scaleX(0)}
.gm-nav{position:sticky;top:3px;z-index:${zIndex.modal};margin-top:-3px;padding:var(--s-3) 0;transition:padding .3s}
.gm-navring{position:relative;border-radius:var(--r-full);padding:1.5px}
.gm-navring-line,.gm-navring-glow{position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:conic-gradient(from var(--gm-a),transparent 0deg,var(--c-blue) 40deg,var(--c-indigo) 95deg,var(--c-gold) 140deg,transparent 190deg,transparent 360deg);animation:gm-orbit 7s linear infinite}
.gm-navring-line{padding:1.5px;-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0)}
.gm-navring-glow{inset:-2px;filter:blur(14px);opacity:.5;transition:opacity .4s}
.gm-nav.stuck .gm-navring-glow{opacity:.7}
.gm-nav-in{position:relative;display:flex;align-items:center;gap:var(--s-6);height:64px;padding:0 var(--s-3) 0 var(--s-5);border-radius:var(--r-full);background:var(--c-glassStrong);backdrop-filter:blur(20px) saturate(180%);-webkit-backdrop-filter:blur(20px) saturate(180%);transition:box-shadow .3s}
.gm-nav.stuck .gm-nav-in{box-shadow:var(--shadow-md)}
@property --gm-a{syntax:"<angle>";inherits:false;initial-value:0deg}
@keyframes gm-orbit{to{--gm-a:360deg}}
@media (prefers-reduced-motion:reduce){.gm-navring-line,.gm-navring-glow{animation:none}}
.gm-logo{display:flex;align-items:center;gap:var(--s-2);font:700 20px/1 var(--font-display);color:var(--c-ink);letter-spacing:-.02em}
.gm-logo img{height:32px;width:auto}
.gm-menu{display:flex;align-items:center;gap:var(--s-1);margin-left:var(--s-4);flex:1}
.gm-menu>li{position:relative}
.gm-menu>li>a,.gm-menu>li>button{display:inline-flex;align-items:center;gap:var(--s-1);height:40px;padding:0 var(--s-3);border-radius:var(--r-full);font:500 15px/1 var(--font-body);color:var(--c-body);background:none;border:0;transition:color .2s,background .2s}
.gm-menu>li>a:hover,.gm-menu>li>button:hover,.gm-menu>li.on>a,.gm-menu>li.on>button{color:var(--c-ink);background:var(--c-inkAlpha4)}
.gm-menu .caret{transition:transform .3s var(--ease-out);display:inline-flex}
.gm-menu>li:hover .caret{transform:rotate(180deg)}
.gm-mega{position:absolute;top:100%;left:50%;padding-top:var(--s-3);transform:translateX(-50%) translateY(8px) rotateX(-8deg);transform-origin:top center;opacity:0;visibility:hidden;transition:opacity .25s,transform .35s var(--ease-out),visibility .25s}
.gm-menu>li:hover .gm-mega,.gm-menu>li:focus-within .gm-mega{opacity:1;visibility:visible;transform:translateX(-50%) translateY(0) rotateX(0)}
.gm-mega-in{width:min(680px,90vw);padding:var(--s-3);border-radius:var(--r-2xl);display:grid;grid-template-columns:1fr 1fr;gap:var(--s-1)}
.gm-mega-in.narrow{width:360px;grid-template-columns:1fr}
.gm-mega a{display:flex;gap:var(--s-3);padding:var(--s-3);border-radius:var(--r-lg);transition:background .2s}
.gm-mega a:hover{background:var(--c-white)}
.gm-mega a strong{display:block;font:600 14px/1.3 var(--font-body);color:var(--c-ink)}
.gm-mega a span{display:block;font-size:13px;line-height:1.4;color:var(--c-muted);margin-top:2px}
.gm-mega .gm-ico{width:36px;height:36px;border-radius:var(--r-sm)}
.gm-nav-cta{display:flex;align-items:center;gap:var(--s-2)}
.gm-burger{display:none;position:relative;width:44px;height:44px;border-radius:50%;border:1px solid var(--c-line);background:var(--c-white);align-items:center;justify-content:center}
.gm-burger i{position:absolute;left:13px;right:13px;height:2px;border-radius:2px;background:var(--c-ink);transition:transform .4s var(--ease-spring),top .3s}
.gm-burger i:first-child{top:17px}.gm-burger i:last-child{top:24px}
.gm-burger.x i:first-child{top:21px;transform:rotate(45deg)}.gm-burger.x i:last-child{top:21px;transform:rotate(-45deg)}
@media (max-width:1080px){.gm-menu,.gm-nav-cta .hide-m{display:none}.gm-burger{display:inline-flex}.gm-nav-cta{margin-left:auto}}
.gm-mnav-bg{position:fixed;inset:0;z-index:${zIndex.modal - 1};background:rgba(11,18,32,.28);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);opacity:0;visibility:hidden;transition:opacity .35s,visibility .35s}
.gm-mnav-bg.open{opacity:1;visibility:visible}
.gm-mnav{position:fixed;z-index:${zIndex.modal + 1};top:calc(84px + env(safe-area-inset-top));left:12px;right:12px;max-width:520px;margin:0 auto;max-height:calc(100dvh - 100px - env(safe-area-inset-top));overflow-y:auto;overscroll-behavior:contain;border-radius:28px;padding:var(--s-2);background:var(--c-glassStrong);transform-origin:top center;transform:translateY(-10px) scale(.97);opacity:0;visibility:hidden;transition:transform .45s var(--ease-out),opacity .3s,visibility .3s}
.gm-mnav.open{transform:none;opacity:1;visibility:visible}
.gm-mnav>*{opacity:0;transform:translateY(8px);transition:opacity .4s var(--d,0ms),transform .5s var(--ease-out) var(--d,0ms)}
.gm-mnav>*{--d:calc(var(--i,0) * 35ms)}
.gm-mnav.open>*{opacity:1;transform:none}
.gm-mnav .gm-mnav-row{display:flex;width:100%;align-items:center;justify-content:space-between;gap:var(--s-3);min-height:52px;padding:0 var(--s-4);border:0;border-radius:18px;background:none;font:600 16px/1.2 var(--font-display);color:var(--c-ink);text-align:left}
.gm-mnav-row:hover,.gm-mnav-row.on,.gm-mnav-group.on>.gm-mnav-row{background:var(--c-inkAlpha4)}
.gm-mnav-row .caret{display:inline-flex;transition:transform .35s var(--ease-out)}
.gm-mnav-group.on .caret{transform:rotate(180deg)}
.gm-mnav-sub{display:grid;grid-template-rows:0fr;transition:grid-template-rows .4s var(--ease-out)}
.gm-mnav-group.on .gm-mnav-sub{grid-template-rows:1fr}
.gm-mnav-sub>div{min-height:0;overflow:hidden;display:grid;grid-template-columns:1fr 1fr;gap:2px;padding:0 var(--s-2)}
.gm-mnav-group.on .gm-mnav-sub>div{padding:var(--s-1) var(--s-2) var(--s-2)}
.gm-mnav .gm-mnav-sub a{display:flex;align-items:center;gap:var(--s-2);padding:var(--s-2);border-radius:14px;font-size:14px;line-height:1.25;color:var(--c-body)}
.gm-mnav-sub a:hover{background:var(--c-inkAlpha4);color:var(--c-ink)}
.gm-mnav-sub .gm-ico{width:30px;height:30px;border-radius:10px;flex-shrink:0}
.gm-mnav .gm-mnav-sub a.all{grid-column:1/-1;color:var(--c-blue);font-weight:600}
.gm-mnav-cta{display:grid;grid-template-columns:1fr 1fr;gap:var(--s-2);padding:var(--s-2) var(--s-2) var(--s-1);margin-top:var(--s-1);border-top:1px solid var(--c-line)}
.gm-mnav-cta .gm-btn{justify-content:center}
@media (min-width:1081px){.gm-mnav,.gm-mnav-bg{display:none}}

/* ── Hero ───────────────────────────────────────────── */
.gm-hero{position:relative;padding:var(--s-12) 0 var(--s-20);overflow:hidden}
.gm-hero-grid{display:grid;grid-template-columns:1.05fr .95fr;gap:var(--s-8);align-items:center;min-height:640px}
.gm-hero-copy{position:relative;z-index:2}
.gm-hero-copy .gm-lead{margin-top:var(--s-6)}
.gm-hero-ctas{display:flex;flex-wrap:wrap;gap:var(--s-3);margin-top:var(--s-8)}
.gm-hero-meta{display:flex;flex-wrap:wrap;gap:var(--s-5);margin-top:var(--s-8);font-size:14px;color:var(--c-muted)}
.gm-hero-meta span{display:inline-flex;align-items:center;gap:var(--s-2)}
.gm-hero-stage{position:relative;height:620px}
.gm-hero-canvas{position:absolute;inset:-60px -120px -60px -60px}
.gm-hero-canvas canvas{width:100%!important;height:100%!important;display:block}
.gm-float{position:absolute;z-index:3;padding:var(--s-3) var(--s-4);border-radius:var(--r-lg);display:flex;align-items:center;gap:var(--s-3);font-size:13px;animation:gm-bob 6s ease-in-out infinite}
.gm-float strong{display:block;color:var(--c-ink);font-size:14px}
.gm-float small{color:var(--c-muted);font-size:12px}
.gm-fallback-orb{position:absolute;inset:12%;border-radius:50%;background:radial-gradient(circle at 35% 30%,var(--c-white),var(--c-blueSoft) 40%,var(--c-indigoSoft) 70%);box-shadow:inset -30px -40px 80px var(--c-blueAlpha16),var(--shadow-lg)}
@media (max-width:1024px){.gm-hero-grid{grid-template-columns:1fr;min-height:0}.gm-hero-stage{height:440px}.gm-hero-canvas{inset:-20px}}
@media (max-width:560px){.gm-hero-stage{height:360px}.gm-float{display:none}.gm-float.keep{display:flex}}

/* Page hero (inner pages) */
.gm-phero{position:relative;padding:var(--s-16) 0 var(--s-20);overflow:hidden}
.gm-phero .gm-lead{margin-top:var(--s-6)}
.gm-phero-grid{display:grid;grid-template-columns:1.1fr .9fr;gap:var(--s-12);align-items:center}
.gm-phero.has-media .gm-display{font-size:clamp(36px,4.6vw,60px)}
.gm-photo{position:relative;margin:0;border-radius:var(--r-2xl);overflow:hidden;background:linear-gradient(140deg,var(--c-blueSoft),var(--c-indigoSoft));box-shadow:var(--shadow-lg);border:1px solid var(--c-line)}
.gm-photo.gold{background:linear-gradient(140deg,var(--c-goldSoft),var(--c-coralSoft))}
.gm-photo.emerald{background:linear-gradient(140deg,var(--c-emeraldSoft),var(--c-blueSoft))}
.gm-photo.coral{background:linear-gradient(140deg,var(--c-coralSoft),var(--c-goldSoft))}
.gm-photo.indigo{background:linear-gradient(140deg,var(--c-indigoSoft),var(--c-blueSoft))}
.gm-photo-ph{position:absolute;inset:0;display:grid;place-items:center;background-image:radial-gradient(var(--c-inkAlpha4) 1.2px,transparent 1.2px);background-size:18px 18px}
.gm-photo-ph b{position:absolute;border-radius:50%;background:var(--c-white);opacity:.55}
.gm-photo-ph b:first-child{width:46%;aspect-ratio:1;left:-8%;bottom:-14%}
.gm-photo-ph b:nth-child(2){width:30%;aspect-ratio:1;right:-6%;top:-8%;opacity:.4}
.gm-photo-ico{position:relative;width:88px;height:88px;border-radius:50%;display:grid;place-items:center;background:var(--c-glassStrong);box-shadow:var(--shadow-md);animation:gm-bob 6s ease-in-out infinite}
.gm-photo img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .6s}
.gm-photo.ok img{opacity:1}
.gm-card .gm-photo{border-radius:var(--r-xl);box-shadow:none;margin:calc(var(--s-2) * -1) calc(var(--s-2) * -1) var(--s-5)}
.gm-card .gm-photo-ico{width:64px;height:64px}
@media (max-width:900px){.gm-phero-grid{grid-template-columns:1fr;gap:var(--s-8)}}
.gm-crumbs{display:flex;gap:var(--s-2);font-size:13px;color:var(--c-muted);margin-bottom:var(--s-6)}
.gm-crumbs a:hover{color:var(--c-blue)}

/* ── Marquee ────────────────────────────────────────── */
.gm-marquee{position:relative;overflow:hidden;mask-image:linear-gradient(90deg,transparent,#000 10%,#000 90%,transparent);-webkit-mask-image:linear-gradient(90deg,transparent,#000 10%,#000 90%,transparent)}
.gm-marquee-track{display:flex;gap:var(--s-3);width:max-content;animation:gm-marq 40s linear infinite}
.gm-marquee:hover .gm-marquee-track{animation-play-state:paused}
.gm-pill{display:inline-flex;align-items:center;gap:var(--s-2);height:48px;padding:0 var(--s-5);border-radius:var(--r-full);background:var(--c-white);border:1px solid var(--c-line);font:600 15px/1 var(--font-body);color:var(--c-ink);white-space:nowrap;box-shadow:var(--shadow-sm)}

/* ── Product stage (scroll 3D) ──────────────────────── */
.gm-stage{perspective:1400px;perspective-origin:50% 0%}
.gm-screen{transform-origin:50% 0%;transform:rotateX(24deg) scale(.92);will-change:transform;border-radius:var(--r-3xl);padding:var(--s-3);background:linear-gradient(180deg,rgba(255,255,255,.9),rgba(255,255,255,.55));border:1px solid var(--c-glassBorder);box-shadow:0 60px 120px -20px rgba(45,108,255,.25),var(--shadow-lg);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px)}

/* ── App mockups ────────────────────────────────────── */
.gm-app{display:grid;grid-template-columns:200px 1fr;border-radius:var(--r-2xl);overflow:hidden;background:var(--c-canvas);border:1px solid var(--c-line);font-size:13px;color:var(--c-body);text-align:left}
.gm-app-side{background:var(--c-white);border-right:1px solid var(--c-line);padding:var(--s-4) var(--s-3)}
.gm-app-side .brand{display:flex;align-items:center;gap:var(--s-2);font:700 14px/1 var(--font-display);color:var(--c-ink);padding:var(--s-2) var(--s-2) var(--s-4)}
.gm-app-side .brand i{width:26px;height:26px;border-radius:var(--r-xs);background:linear-gradient(135deg,var(--c-blue),var(--c-indigo))}
.gm-app-side li{display:flex;align-items:center;gap:var(--s-2);padding:var(--s-2);border-radius:var(--r-sm);color:var(--c-muted);font-weight:500}
.gm-app-side li.on{background:var(--c-blueSoft);color:var(--c-blueDeep)}
.gm-app-main{padding:var(--s-5);display:grid;gap:var(--s-4);min-width:0}
.gm-app-top{display:flex;align-items:center;justify-content:space-between;gap:var(--s-3)}
.gm-app-top h5{margin:0;font:700 18px/1.2 var(--font-display);color:var(--c-ink)}
.gm-app-search{flex:1;max-width:260px;height:34px;border-radius:var(--r-full);background:var(--c-white);border:1px solid var(--c-line);display:flex;align-items:center;gap:var(--s-2);padding:0 var(--s-3);color:var(--c-muted)}
.gm-tile{background:var(--c-white);border:1px solid var(--c-line);border-radius:var(--r-lg);padding:var(--s-4);min-width:0}
.gm-tile .k{font-size:12px;color:var(--c-muted)}
.gm-tile .v{font:700 22px/1.2 var(--font-display);color:var(--c-ink);margin-top:var(--s-1)}
.gm-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--s-3)}
.gm-row2{display:grid;grid-template-columns:1.4fr 1fr;gap:var(--s-3)}
.gm-table{width:100%;border-collapse:collapse;font-size:12.5px}
.gm-table th{text-align:left;font-weight:600;color:var(--c-muted);padding:var(--s-2);border-bottom:1px solid var(--c-line);white-space:nowrap}
.gm-table td{padding:var(--s-2);border-bottom:1px solid var(--c-line);color:var(--c-ink);white-space:nowrap}
.gm-table tr:last-child td{border-bottom:0}
.gm-bar{height:8px;border-radius:var(--r-full);background:var(--c-canvasDeep);overflow:hidden}
.gm-bar>i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--c-blue),var(--c-indigo));transform-origin:left;animation:gm-grow 1.6s var(--ease-out) both}
.gm-spark{display:flex;align-items:flex-end;gap:6px;height:90px}
.gm-spark i{flex:1;border-radius:6px 6px 2px 2px;background:linear-gradient(180deg,var(--c-blue),var(--c-blueSoft));transform-origin:bottom;animation:gm-rise 1.2s var(--ease-out) both}
.gm-now{display:flex;align-items:center;gap:var(--s-3);padding:var(--s-3);border-radius:var(--r-md);background:var(--c-canvas);margin-top:var(--s-2)}
.gm-now b{font-size:10px;letter-spacing:.1em;padding:3px 6px;border-radius:var(--r-xs);background:var(--c-emeraldSoft);color:var(--c-emeraldInk)}
.gm-now b.next{background:var(--c-blueSoft);color:var(--c-blueDeep)}
.gm-sample{position:absolute;top:var(--s-4);right:var(--s-4);z-index:4}
@media (max-width:860px){.gm-app{grid-template-columns:1fr}.gm-app-side{display:none}.gm-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.gm-row2{grid-template-columns:1fr}}

/* Phone */
.gm-phone{width:280px;border-radius:44px;padding:10px;background:linear-gradient(145deg,var(--c-phoneEdge),var(--c-white));box-shadow:var(--shadow-lg),inset 0 0 0 1px var(--c-line);margin:0 auto}
.gm-phone-in{border-radius:36px;overflow:hidden;background:var(--c-canvas);height:560px;position:relative;font-size:12px}
.gm-phone-notch{position:absolute;top:10px;left:50%;transform:translateX(-50%);width:90px;height:26px;border-radius:var(--r-full);background:var(--c-ink);z-index:2}
.gm-phone-body{padding:var(--s-12) var(--s-4) var(--s-4);display:grid;gap:var(--s-3)}

/* ── Role prism (3D rotating) ───────────────────────── */
.gm-roles{display:grid;grid-template-columns:320px 1fr;gap:var(--s-12);align-items:center}
.gm-role-tabs{display:grid;gap:var(--s-2)}
.gm-role-tab{display:flex;gap:var(--s-4);align-items:flex-start;text-align:left;padding:var(--s-4);border-radius:var(--r-xl);border:1px solid transparent;background:transparent;transition:background .3s,border-color .3s,box-shadow .3s}
.gm-role-tab:hover{background:var(--c-canvas)}
.gm-role-tab.on{background:var(--c-white);border-color:var(--c-line);box-shadow:var(--shadow-md)}
.gm-role-tab strong{display:block;font:600 16px/1.3 var(--font-display);color:var(--c-ink)}
.gm-role-tab span{display:block;font-size:14px;color:var(--c-muted);margin-top:2px}
.gm-role-tab:not(.on) span span{display:none}
.gm-prism-wrap{perspective:1600px;height:500px;position:relative}
.gm-prism{position:absolute;inset:0;transform-style:preserve-3d;transition:transform 1.1s var(--ease-out)}
.gm-face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:var(--r-3xl);padding:var(--s-6);overflow:hidden}
@media (max-width:1024px){.gm-roles{grid-template-columns:1fr}.gm-role-tabs{grid-template-columns:repeat(2,1fr)}}
@media (max-width:760px){.gm-prism-phone{display:none}.gm-face>div{grid-template-columns:1fr!important}}
@media (max-width:560px){.gm-role-tabs{grid-template-columns:1fr}.gm-prism-wrap{height:460px}.gm-steps[style]{grid-template-columns:1fr!important}}

/* ── Exploded architecture ──────────────────────────── */
.gm-iso-wrap{perspective:2000px;display:flex;justify-content:center;gap:var(--s-10);flex-wrap:wrap;padding:var(--s-8) 0}
.gm-iso{position:relative;width:200px;height:260px;transform-style:preserve-3d;transform:rotateX(58deg) rotateZ(-40deg)}
.gm-layer{position:absolute;left:0;top:30px;width:200px;height:200px;border-radius:var(--r-2xl);display:flex;align-items:flex-end;padding:var(--s-4);font:600 13px/1.2 var(--font-body);color:var(--c-ink);border:1px solid var(--c-glassBorder);background:var(--c-glass);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 30px 60px -20px rgba(15,23,42,.25);transform:translateZ(calc(var(--z) * 1px))}
.gm-layer.db{background:linear-gradient(135deg,var(--c-blue),var(--c-indigo));color:var(--c-white);border-color:transparent}
.gm-iso-label{text-align:center;margin-top:var(--s-4);font:600 15px/1.3 var(--font-display);color:var(--c-ink)}
.gm-iso-label small{display:block;font:500 13px/1.4 var(--font-body);color:var(--c-muted)}

/* ── Steps / timeline ───────────────────────────────── */
.gm-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:var(--s-6);position:relative}
.gm-steps::before{content:"";position:absolute;top:28px;left:28px;right:28px;height:2px;background:linear-gradient(90deg,var(--c-blue),var(--c-indigo),var(--c-gold),var(--c-emerald));transform-origin:left;transform:scaleX(var(--p,1))}
.gm-step-n{position:relative;width:56px;height:56px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:700 16px/1 var(--font-display);color:var(--c-blue);background:var(--c-white);border:2px solid var(--c-blueAlpha16);box-shadow:var(--shadow-md)}
.gm-step h3{margin:var(--s-5) 0 var(--s-2);font-size:19px}
@media (max-width:900px){.gm-steps{grid-template-columns:1fr 1fr}.gm-steps::before{display:none}}
@media (max-width:560px){.gm-steps{grid-template-columns:1fr}}
.gm-vsteps{display:grid;gap:var(--s-4);counter-reset:st}
.gm-vstep{display:flex;gap:var(--s-4);align-items:flex-start}
.gm-vstep::before{counter-increment:st;content:counter(st);flex-shrink:0;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:700 14px/1 var(--font-display);color:var(--c-white);background:linear-gradient(135deg,var(--c-blue),var(--c-indigo));box-shadow:var(--shadow-blue)}
.gm-vstep strong{display:block;color:var(--c-ink);font-weight:600}

/* Check list */
.gm-checks{display:grid;gap:var(--s-3)}
.gm-checks li{display:flex;gap:var(--s-3);align-items:flex-start}
.gm-checks li>span:first-child{flex-shrink:0;width:22px;height:22px;border-radius:50%;background:var(--c-emeraldSoft);display:inline-flex;align-items:center;justify-content:center;margin-top:2px}

/* ── Stats ──────────────────────────────────────────── */
.gm-stat .n{font:700 clamp(40px,5vw,60px)/1 var(--font-display);color:var(--c-ink);letter-spacing:-.03em}
.gm-stat .l{margin-top:var(--s-2);color:var(--c-muted);font-size:15px}

/* ── Pricing ────────────────────────────────────────── */
.gm-toggle{display:inline-flex;padding:var(--s-1);border-radius:var(--r-full);background:var(--c-canvas);border:1px solid var(--c-line);position:relative;flex-wrap:wrap;justify-content:center}
.gm-toggle button{position:relative;z-index:1;height:40px;padding:0 var(--s-5);border:0;background:none;border-radius:var(--r-full);font:600 14px/1 var(--font-body);color:var(--c-muted);transition:color .25s}
.gm-toggle button.on{color:var(--c-ink);background:var(--c-white);box-shadow:var(--shadow-sm)}
.gm-price{display:flex;flex-direction:column;border-radius:var(--r-3xl);padding:var(--s-8)}
.gm-price.pop{background:linear-gradient(160deg,var(--c-ink),var(--c-inkDeep));color:var(--c-footerText);border:0;box-shadow:0 40px 80px -30px rgba(45,108,255,.5)}
.gm-price.pop h3,.gm-price.pop .amt{color:var(--c-white)}
.gm-price .amt{font:700 44px/1 var(--font-display);color:var(--c-ink);letter-spacing:-.03em;margin-top:var(--s-6)}
.gm-price .per{font-size:14px;color:var(--c-muted)}
.gm-price.pop .per{color:var(--c-footerText)}
.gm-price .gm-checks{margin:var(--s-6) 0 var(--s-8);flex:1}
.gm-range{width:100%;accent-color:var(--c-blue);height:6px}
.gm-compare{width:100%;border-collapse:separate;border-spacing:0;font-size:15px;background:var(--c-white);border:1px solid var(--c-line);border-radius:var(--r-2xl);overflow:hidden}
.gm-compare th,.gm-compare td{padding:var(--s-4) var(--s-5);text-align:left;border-bottom:1px solid var(--c-line)}
.gm-compare thead th{background:var(--c-canvas);font-family:var(--font-display);color:var(--c-ink)}
.gm-compare tr:last-child td{border-bottom:0}
.gm-compare td:first-child{color:var(--c-ink);font-weight:500}
.gm-scroll-x{overflow-x:auto}

/* ── FAQ ────────────────────────────────────────────── */
.gm-faq{display:grid;gap:var(--s-3)}
.gm-faq details{border-radius:var(--r-xl);background:var(--c-white);border:1px solid var(--c-line);transition:box-shadow .3s,border-color .3s}
.gm-faq details[open]{box-shadow:var(--shadow-md);border-color:var(--c-blueAlpha16)}
.gm-faq summary{list-style:none;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:var(--s-4);padding:var(--s-5) var(--s-6);font:600 17px/1.4 var(--font-display);color:var(--c-ink)}
.gm-faq summary::-webkit-details-marker{display:none}
.gm-faq summary .pl{flex-shrink:0;width:32px;height:32px;border-radius:50%;background:var(--c-canvas);display:inline-flex;align-items:center;justify-content:center;transition:transform .4s var(--ease-spring),background .3s}
.gm-faq details[open] summary .pl{transform:rotate(45deg);background:var(--c-blueSoft)}
.gm-faq .ans{padding:0 var(--s-6) var(--s-6);color:var(--c-body);animation:gm-fade .4s var(--ease-out)}

/* ── CTA band ───────────────────────────────────────── */
.gm-cta{position:relative;overflow:hidden;border-radius:var(--r-3xl);padding:var(--s-20) var(--s-10);text-align:center;background:radial-gradient(120% 140% at 0% 0%,var(--c-blueSoft),transparent 50%),radial-gradient(120% 140% at 100% 100%,var(--c-indigoSoft),transparent 50%),var(--c-white);border:1px solid var(--c-line);box-shadow:var(--shadow-md)}
.gm-cta .gm-hero-ctas{justify-content:center}
.gm-cta .ring{position:absolute;border-radius:50%;border:1px solid var(--c-blueAlpha16);left:50%;top:50%;transform:translate(-50%,-50%);animation:gm-ring 8s linear infinite;pointer-events:none}
@media (max-width:560px){.gm-cta{padding:var(--s-12) var(--s-5)}}

/* ── Footer ─────────────────────────────────────────── */
.gm-foot{background:var(--c-footer);color:var(--c-footerText);padding:var(--s-20) 0 var(--s-10);margin-top:var(--s-24)}
.gm-foot-grid{display:grid;grid-template-columns:1.4fr repeat(4,1fr);gap:var(--s-10)}
.gm-foot h4{font:600 13px/1 var(--font-body);letter-spacing:.12em;text-transform:uppercase;color:var(--c-white);margin-bottom:var(--s-5)}
.gm-foot li{margin-bottom:var(--s-3)}
.gm-foot a:hover{color:var(--c-white)}
.gm-foot-bottom{display:flex;justify-content:space-between;flex-wrap:wrap;gap:var(--s-4);margin-top:var(--s-16);padding-top:var(--s-8);border-top:1px solid rgba(255,255,255,.1);font-size:14px}
@media (max-width:900px){.gm-foot-grid{grid-template-columns:1fr 1fr}}

/* ── Feature detail page ────────────────────────────── */
.gm-sticky-nav{position:sticky;top:96px;display:grid;gap:var(--s-1)}
.gm-sticky-nav a{display:flex;align-items:center;gap:var(--s-3);padding:var(--s-3) var(--s-4);border-radius:var(--r-md);font-weight:500;color:var(--c-muted);transition:background .2s,color .2s}
.gm-sticky-nav a:hover,.gm-sticky-nav a.on{background:var(--c-canvas);color:var(--c-ink)}
.gm-example{position:relative;border-radius:var(--r-2xl);padding:var(--s-8);background:linear-gradient(135deg,var(--c-goldSoft),var(--c-white) 60%);border:1px solid var(--c-goldAlpha20)}
.gm-quote-mark{font:700 64px/0.6 var(--font-display);color:var(--c-gold)}
.gm-form{display:grid;gap:var(--s-4)}
.gm-form label{display:grid;gap:var(--s-2);font:600 14px/1.2 var(--font-body);color:var(--c-ink)}
.gm-form input,.gm-form select,.gm-form textarea{font:400 15px/1.4 var(--font-body);color:var(--c-ink);padding:var(--s-3) var(--s-4);border-radius:var(--r-md);border:1px solid var(--c-lineStrong);background:var(--c-white);outline:none;transition:border-color .2s,box-shadow .2s;width:100%}
.gm-form input:focus,.gm-form select:focus,.gm-form textarea:focus{border-color:var(--c-blue);box-shadow:0 0 0 4px var(--c-blueAlpha16)}
.gm-badge-soon{font:700 10px/1 var(--font-body);letter-spacing:.08em;text-transform:uppercase;padding:4px 8px;border-radius:var(--r-full);background:var(--c-goldSoft);color:var(--c-goldInk)}

/* ── Reveal system (motion.ts adds .gm-in) ──────────── */
.gm-js [data-reveal]{opacity:0;transform:translateY(32px);transition:opacity .9s var(--ease-out) var(--rv-d,0ms),transform 1.1s var(--ease-out) var(--rv-d,0ms)}
.gm-js [data-reveal="zoom"]{transform:scale(.94)}
.gm-js [data-reveal="left"]{transform:translateX(-40px)}
.gm-js [data-reveal="right"]{transform:translateX(40px)}
.gm-js [data-reveal="flip"]{transform:perspective(900px) rotateX(18deg) translateY(40px)}
.gm-js [data-reveal].gm-in{opacity:1;transform:none}
.gm-js .gm-tilt[data-reveal].gm-in{transform:perspective(1000px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg)) translateZ(0)}
.gm-js .gm-tilt[data-reveal].gm-done{transition:transform .6s var(--ease-out)}
.gm-js .gm-tilt[data-reveal].gm-done.live{transition:transform .08s linear}
@media (max-width:760px){.gm-js [data-reveal],.gm-js [data-reveal="left"],.gm-js [data-reveal="right"],.gm-js [data-reveal="flip"]{transform:translateY(22px)}}
.gm-page{animation:gm-page .7s var(--ease-out) backwards}
/* Touch screens (iOS Safari above all): no hover tilt to drive, and many large GPU
   layers (3D tilt cards, background blur on glass, animated blurred blobs) exceed
   Safari's layer memory and it paints blank white areas mid-scroll. Flatten them. */
@media (hover:none),(pointer:coarse){
  .gm-tilt,.gm-js .gm-tilt[data-reveal].gm-in{transform-style:flat;transform:none}
  .gm-tilt .pop{transform:none}
  .gm-tilt::after{display:none}
  .gm-card.glass,.gm-glass,.gm-btn.ghost{backdrop-filter:none;-webkit-backdrop-filter:none;background:var(--c-white)}
  .gm-aurora b{animation:none;filter:blur(48px)}
}
/* When the preloader hands over, the headline and page entrance replay from the start (renamed keyframes restart a CSS animation). */
.gm-ready .gm-words .w>span{animation-name:gm-word-in}
.gm-ready .gm-page{animation-name:gm-page-in}

/* ── Keyframes ──────────────────────────────────────── */
@keyframes gm-shine{to{background-position:-200% center}}
@keyframes gm-word{to{transform:none;opacity:1}}
@keyframes gm-word-in{to{transform:none;opacity:1}}
@keyframes gm-draw{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes gm-float{0%,100%{transform:translate(0,0) scale(1)}33%{transform:translate(40px,-30px) scale(1.06)}66%{transform:translate(-30px,20px) scale(.96)}}
@keyframes gm-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}
@keyframes gm-marq{to{transform:translateX(-50%)}}
@keyframes gm-grow{from{transform:scaleX(0)}}
@keyframes gm-rise{from{transform:scaleY(0)}}
@keyframes gm-fade{from{opacity:0;transform:translateY(-6px)}}
@keyframes gm-ring{from{transform:translate(-50%,-50%) scale(.6);opacity:.9}to{transform:translate(-50%,-50%) scale(1.6);opacity:0}}
@keyframes gm-page{from{opacity:0;transform:translateY(16px)}}
@keyframes gm-page-in{from{opacity:0;transform:translateY(16px)}}
@keyframes gm-pulse{0%,100%{box-shadow:0 0 0 0 var(--c-emeraldAlpha14)}50%{box-shadow:0 0 0 8px transparent}}
@keyframes gm-scan{0%,100%{top:8%}50%{top:86%}}

@media (prefers-reduced-motion:reduce){
  .gm-root *,.gm-root *::before,.gm-root *::after{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important}
  .gm-js [data-reveal]{opacity:1;transform:none}
  .gm-screen{transform:none}
}
`;
