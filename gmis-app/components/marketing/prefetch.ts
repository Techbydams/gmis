/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Background warm-up for the public site. The page being opened always loads
// first; once the preloader has handed over and the browser is idle, the other
// pages are prepared one small step at a time (their HTML, then their photos,
// then the 3D engine), so moving between pages is instant with nothing to wait
// for. Skipped on data-saver and slow (2G) connections. Runs once per visit.

import { useEffect } from "react";
import { FEATURE_MEDIA, ROLE_MEDIA, SOLUTION_MEDIA, type Media } from "./media";

const PAGES = ["/product", "/features", "/solutions", "/pricing", "/security", "/resources", "/contact", "/register"];
const PHOTO_SIZES = "(max-width: 760px) 100vw, (max-width: 1100px) 50vw, 560px";

let started = false;

type Idle = (cb: () => void) => void;
const onIdle: Idle = (cb) => {
  const w = window as any;
  if (w.requestIdleCallback) w.requestIdleCallback(cb, { timeout: 1500 });
  else setTimeout(cb, 120);
};

function warmPhoto(media: Media) {
  // Same srcset + sizes as <Photo>, so the browser caches exactly the file the page will ask for.
  const base = media.src.replace(/\.jpg$/, "");
  const img = new Image();
  img.decoding = "async";
  img.sizes = PHOTO_SIZES;
  img.srcset = `${base}-640.webp 640w, ${base}-1280.webp 1200w`;
  img.src = media.src;
}

export function usePrefetchSite(enabled: boolean) {
  useEffect(() => {
    if (!enabled || started || typeof window === "undefined") return;
    const conn = (navigator as any).connection;
    if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
    started = true;

    const steps: (() => void)[] = [
      // Page code is already in the app bundle; warming each page's HTML makes even a
      // full reload (or a tap before scripts finish) come from cache.
      ...PAGES.map((href) => () => { fetch(href, { credentials: "same-origin", priority: "low" } as RequestInit).catch(() => {}); }),
      ...[...Object.values(SOLUTION_MEDIA), ...Object.values(FEATURE_MEDIA), ...Object.values(ROLE_MEDIA)]
        .map((media) => () => warmPhoto(media)),
      // 3D engine for the home hero, if this visit started on another page.
      () => {
        if (document.querySelector('link[href="/vendor/three-hero.js"],script[src="/vendor/three-hero.js"]')) return;
        const l = document.createElement("link");
        l.rel = "modulepreload";
        l.href = "/vendor/three-hero.js";
        document.head.appendChild(l);
      },
    ];
    // Module-level queue: it keeps going when the visitor moves to another page.
    let i = 0;
    const next = () => {
      if (i >= steps.length) return;
      steps[i++]();
      onIdle(next);
    };
    setTimeout(() => onIdle(next), 600);
  }, [enabled]);
}
