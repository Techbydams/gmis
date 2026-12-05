/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Install-prompt logic (web only). Pure helpers + an early `beforeinstallprompt`
// capture. Nothing here touches `window` at import time except a guarded
// listener, so SSR / static export and native bundles stay safe.

export const SHOW_DELAY_MS = 15_000;
const DAY = 24 * 60 * 60 * 1000;
/** Wait after the 1st, 2nd dismissal. The 3rd dismissal stops the prompt for good. */
export const SNOOZE_MS = [7 * DAY, 30 * DAY] as const;
export const MAX_DISMISSALS = 3;

export interface InstallState {
  dismissals: number;
  lastDismissedAt: number;
  installed: boolean;
}
export const EMPTY_STATE: InstallState = { dismissals: 0, lastDismissedAt: 0, installed: false };

const key = (slug: string) => `gmis:install_prompt:${slug}`;

export function readState(slug: string, store?: Pick<Storage, "getItem">): InstallState {
  try {
    const s = store ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    const raw = s?.getItem(key(slug));
    if (!raw) return { ...EMPTY_STATE };
    const p = JSON.parse(raw);
    return {
      dismissals: Number.isFinite(p.dismissals) ? p.dismissals : 0,
      lastDismissedAt: Number.isFinite(p.lastDismissedAt) ? p.lastDismissedAt : 0,
      installed: p.installed === true,
    };
  } catch { return { ...EMPTY_STATE }; }
}

export function writeState(slug: string, state: InstallState, store?: Pick<Storage, "setItem">): void {
  try {
    const s = store ?? (typeof localStorage !== "undefined" ? localStorage : undefined);
    s?.setItem(key(slug), JSON.stringify(state));
  } catch { /* private mode: just don't persist */ }
}

export function recordDismissal(state: InstallState, now: number): InstallState {
  return { ...state, dismissals: state.dismissals + 1, lastDismissedAt: now };
}
export function recordInstalled(state: InstallState): InstallState {
  return { ...state, installed: true };
}

/** May the prompt be offered at `now`, given what the user did before? */
export function isDue(state: InstallState, now: number): boolean {
  if (state.installed) return false;
  if (state.dismissals >= MAX_DISMISSALS) return false;
  if (state.dismissals === 0) return true;
  const gap = SNOOZE_MS[Math.min(state.dismissals, SNOOZE_MS.length) - 1];
  return now - state.lastDismissedAt >= gap;
}

// ── Environment detection ──────────────────────────────────
export function isStandalone(): boolean {
  try {
    if (typeof window === "undefined") return false;
    if ((navigator as any).standalone === true) return true;
    return ["standalone", "fullscreen", "minimal-ui"].some((m) => window.matchMedia?.(`(display-mode: ${m})`).matches);
  } catch { return false; }
}

const IN_APP = /FBAN|FBAV|Instagram|Line\/|MicroMessenger|Snapchat|TikTok|musical_ly|Twitter|LinkedInApp|; wv\)/i;

/** iOS Safari proper (not Chrome/Firefox/Edge for iOS, not in-app browsers). */
export function isIosSafari(ua: string = typeof navigator !== "undefined" ? navigator.userAgent : "",
                            maxTouch: number = typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0): boolean {
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouch > 1); // iPadOS reports as Mac
  return ios && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) && !IN_APP.test(ua);
}

// ── Early beforeinstallprompt capture ──────────────────────
type DeferredPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
let deferred: DeferredPrompt | null = null;
let installedFlag = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();           // keep it for our own one-tap button
    deferred = e as DeferredPrompt;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installedFlag = true;
    deferred = null;
    notify();
  });
}

export const hasNativePrompt = () => deferred !== null;
export const wasInstalledThisSession = () => installedFlag;
export function subscribeInstall(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** One-tap install. Resolves true when the user accepted the browser's dialog. */
export async function triggerNativeInstall(): Promise<boolean> {
  const d = deferred;
  if (!d) return false;
  deferred = null;               // a prompt event can only be used once
  try {
    await d.prompt();
    const { outcome } = await d.userChoice;
    return outcome === "accepted";
  } catch { return false; }
}
