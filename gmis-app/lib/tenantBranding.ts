/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Last-resolved school branding (name, logo, resolved-at) cached per school so
// the very first paint of a repeat visit can show the school instead of GMIS.
// Display only: never used for access decisions. Everything read back from
// storage is re-validated, and logo URLs must be https.

import { Platform } from "react-native";
import { getTenantSlug } from "@/lib/helpers";

export interface TenantBranding { name: string; logoUrl: string | null; at: number }

const KEY = (slug: string) => `gmis:branding:${slug}`;
const MAX_AGE = 1000 * 60 * 60 * 24 * 90; // 90 days
const SLUG_RE = /^[a-z0-9-]{1,63}$/;

/** https only; no javascript:/data:/blob:/http. Returns null when unsafe. */
export function sanitiseLogoUrl(u: unknown): string | null {
  if (typeof u !== "string" || u.length > 2048) return null;
  try {
    const p = new URL(u.trim());
    return p.protocol === "https:" ? p.toString() : null;
  } catch { return null; }
}

function sanitiseName(n: unknown): string | null {
  if (typeof n !== "string") return null;
  const t = n.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);
  return t || null;
}

function parse(raw: string | null): TenantBranding | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    const name = sanitiseName(v?.name);
    const at = typeof v?.at === "number" ? v.at : 0;
    if (!name || !at || Date.now() - at > MAX_AGE) return null;
    return { name, logoUrl: sanitiseLogoUrl(v?.logoUrl), at };
  } catch { return null; }
}

/** Synchronous (web only) so it can drive the first paint. */
export function readCachedBranding(slug?: string | null): TenantBranding | null {
  if (Platform.OS !== "web") return null;
  const s = (slug ?? getTenantSlug() ?? "").toLowerCase();
  if (!SLUG_RE.test(s)) return null;
  try { return parse(window.localStorage.getItem(KEY(s))); } catch { return null; }
}

export function writeCachedBranding(slug: string, name: unknown, logoUrl: unknown): TenantBranding | null {
  const n = sanitiseName(name);
  const s = slug.toLowerCase();
  if (!n || !SLUG_RE.test(s)) return null;
  const b: TenantBranding = { name: n, logoUrl: sanitiseLogoUrl(logoUrl), at: Date.now() };
  if (Platform.OS === "web") { try { window.localStorage.setItem(KEY(s), JSON.stringify(b)); } catch { /* quota/private mode */ } }
  return b;
}
