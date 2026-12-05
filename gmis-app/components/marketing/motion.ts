// ============================================================
// GMIS — Marketing motion engine (web only)
// GSAP + ScrollTrigger, lazily imported so static rendering and
// native bundles never touch `window`. Declarative hooks:
//   data-reveal[="zoom|left|right|flip"]  fade/slide in on scroll (scroll check + CSS)
//   data-stagger                          reveal children in sequence
//   data-parallax="0.15"                  scroll-linked drift
//   data-count="30" data-suffix="+"       count-up when visible
//   .gm-screen inside .gm-stage           3D screen flattens on scroll
//   [data-explode] > .gm-layer            isometric layers separate
//   .gm-steps                             connector line draws
//   .gm-tilt                              pointer 3D tilt + glare
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

type GSAPMod = typeof import("gsap");

let cached: Promise<{ gsap: GSAPMod["default"]; ScrollTrigger: any }> | null = null;

export function loadGSAP() {
  if (!cached) {
    cached = Promise.all([import("gsap"), import("gsap/ScrollTrigger")]).then(([g, st]) => {
      g.default.registerPlugin(st.ScrollTrigger);
      return { gsap: g.default, ScrollTrigger: st.ScrollTrigger };
    });
  }
  return cached;
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Wire every declarative animation inside `root`. Returns a cleanup fn. */
export async function initMotion(root: HTMLElement, scroller: HTMLElement | Window = window): Promise<() => void> {
  const reduced = prefersReducedMotion();
  // Reveals run on a light scroll check + CSS, not GSAP: they never depend on
  // computed scroll positions, so late layout shifts (images, fonts) or a fast
  // fling can never leave a section invisible.
  const stopReveals = wireReveals(root, reduced);
  const { gsap, ScrollTrigger } = await loadGSAP();
  const ctx = gsap.context(() => {
    ScrollTrigger.defaults({ scroller });

    if (reduced) return;

    // Scroll progress bar
    const bar = document.querySelector(".gm-progress");
    if (bar) gsap.to(bar, { scaleX: 1, ease: "none", scrollTrigger: { trigger: root, start: "top top", end: "bottom bottom", scrub: 0.3 } });

    // Parallax
    root.querySelectorAll<HTMLElement>("[data-parallax]").forEach((el) => {
      const f = Number(el.dataset.parallax || 0.15);
      gsap.fromTo(el, { yPercent: -f * 50 }, { yPercent: f * 50, ease: "none", scrollTrigger: { trigger: el, start: "top bottom", end: "bottom top", scrub: true } });
    });

    // Counters
    root.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
      const target = Number(el.dataset.count || 0);
      const suffix = el.dataset.suffix || "";
      const o = { v: 0 };
      el.textContent = `0${suffix}`;
      gsap.to(o, {
        v: target, duration: 2, ease: "power2.out",
        onUpdate: () => { el.textContent = `${Math.round(o.v)}${suffix}`; },
        scrollTrigger: { trigger: el, start: "top 90%", once: true },
      });
    });

    // 3D product screen — tilted back, flattens as it scrolls in
    root.querySelectorAll<HTMLElement>(".gm-stage").forEach((stage) => {
      const screen = stage.querySelector(".gm-screen");
      if (!screen) return;
      gsap.fromTo(screen, { rotateX: 24, scale: 0.92, y: 40 }, {
        rotateX: 0, scale: 1, y: 0, ease: "none",
        scrollTrigger: { trigger: stage, start: "top 95%", end: "top 25%", scrub: 0.6 },
      });
    });

    // Exploded isometric layers
    root.querySelectorAll<HTMLElement>("[data-explode]").forEach((wrap) => {
      wrap.querySelectorAll<HTMLElement>(".gm-iso").forEach((iso) => {
        iso.querySelectorAll<HTMLElement>(".gm-layer").forEach((layer, i) => {
          gsap.fromTo(layer, { "--z": i * 8 }, {
            "--z": i * 46, ease: "none",
            scrollTrigger: { trigger: wrap, start: "top 85%", end: "center 45%", scrub: 0.8 },
          });
        });
      });
    });

    // Steps connector
    root.querySelectorAll<HTMLElement>(".gm-steps").forEach((el) => {
      gsap.fromTo(el, { "--p": 0 }, { "--p": 1, ease: "none", scrollTrigger: { trigger: el, start: "top 80%", end: "bottom 60%", scrub: 0.5 } });
    });
  }, root);

  // Pointer tilt (delegated)
  const onMove = (e: PointerEvent) => {
    const card = (e.target as HTMLElement)?.closest?.(".gm-tilt") as HTMLElement | null;
    if (!card || e.pointerType !== "mouse") return;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    const max = Number(card.dataset.tiltMax || 8);
    card.classList.add("live");
    card.style.setProperty("--ry", `${(px - 0.5) * max * 2}deg`);
    card.style.setProperty("--rx", `${(0.5 - py) * max * 2}deg`);
    card.style.setProperty("--gx", `${px * 100}%`);
    card.style.setProperty("--gy", `${py * 100}%`);
  };
  const onOut = (e: PointerEvent) => {
    const card = (e.target as HTMLElement)?.closest?.(".gm-tilt") as HTMLElement | null;
    if (!card || card.contains(e.relatedTarget as Node)) return;
    card.classList.remove("live");
    card.style.setProperty("--rx", "0deg");
    card.style.setProperty("--ry", "0deg");
  };
  if (!reduced) {
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerout", onOut);
  }

  // Scrubbed effects need fresh positions once images and fonts settle.
  const refresh = () => ScrollTrigger.refresh();
  requestAnimationFrame(refresh);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => refreshSoon()) : null;
  let t: ReturnType<typeof setTimeout> | undefined;
  const refreshSoon = () => { clearTimeout(t); t = setTimeout(refresh, 150); };
  ro?.observe(root);
  window.addEventListener("load", refreshSoon);

  return () => {
    stopReveals();
    ro?.disconnect();
    clearTimeout(t);
    window.removeEventListener("load", refreshSoon);
    root.removeEventListener("pointermove", onMove);
    root.removeEventListener("pointerout", onOut);
    ctx.revert();
  };
}

/** Adds `.gm-in` to [data-reveal] elements as they reach the viewport. Children of a
 *  [data-stagger] group cascade in order; elements already scrolled past show at once.
 *  Nothing is ever revealed off-screen, so every section still animates when reached. */
function wireReveals(root: HTMLElement, reduced: boolean): () => void {
  const els = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
  const show = (el: HTMLElement) => {
    el.classList.add("gm-in");
    // Once in, drop the cascade delay so hover tilt and later transitions respond instantly.
    const done = () => { el.removeEventListener("transitionend", onEnd); el.classList.add("gm-done"); el.style.removeProperty("--rv-d"); };
    const onEnd = (e: TransitionEvent) => { if (e.target === el && e.propertyName === "transform") done(); };
    el.addEventListener("transitionend", onEnd);
    setTimeout(done, 2000);
  };
  if (reduced) { els.forEach((el) => el.classList.add("gm-in", "gm-done")); return () => {}; }
  let pending = els;
  let frame = 0;
  const check = () => {
    frame = 0;
    const line = window.innerHeight * 0.9;
    const groups = new Map<Element, number>();
    let loose = 0;
    pending = pending.filter((el) => {
      if (el.getBoundingClientRect().top >= line) return true;
      const g = el.parentElement?.closest("[data-stagger]");
      const n = g ? (groups.get(g) ?? 0) : loose;
      if (g) groups.set(g, n + 1); else loose++;
      el.style.setProperty("--rv-d", `${Math.min(n, 8) * 80}ms`);
      show(el);
      return false;
    });
    if (!pending.length) stop();
  };
  const queue = () => { if (!frame) frame = requestAnimationFrame(check); };
  // Scroll events can be skipped (iOS momentum, anchor jumps, late layout), so a
  // cheap poll keeps checking until every element has been revealed.
  const poll = setInterval(queue, 500);
  const stop = () => {
    clearInterval(poll);
    window.removeEventListener("scroll", queue);
    window.removeEventListener("resize", queue);
    window.removeEventListener("load", queue);
    if (frame) cancelAnimationFrame(frame);
  };
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("resize", queue);
  window.addEventListener("load", queue);
  (document as any).fonts?.ready?.then(queue).catch(() => {});
  queue();
  return stop;
}
