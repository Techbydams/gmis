/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Pure helpers shared by the app and the Vercel functions in /api (no imports).

const TRAILING = /\b(university|college|school|polytechnic|institute|academy|schools|colleges|universities)\b/gi;

/** "ESTAM University" → "ESTAM". Upper-cased, ~12 chars, never empty. */
export function deriveShortName(name: string, override?: string | null): string {
  const clean = (v: string) => v.replace(/\s+/g, " ").trim();
  const trim = (v: string) => (v.length <= 12 ? v : (v.slice(0, 12).replace(/\s+\S*$/, "") || v.slice(0, 12)).trim());
  if (override && clean(override)) return trim(clean(override).toUpperCase());
  const full = clean(name || "");
  const rest = clean(full.replace(TRAILING, " ").replace(/\b(of|the|and|&)\b\s*$/i, ""));
  const base = rest || full || "GMIS";
  return trim(base.toUpperCase());
}

/** Slug from a Host header, or null for non-school hosts. */
export function schoolSlugFromHost(host: string | undefined | null, base = "gmis.app"): string | null {
  if (!host) return null;
  const h = host.split(":")[0].toLowerCase();
  if (!h.endsWith("." + base)) return null;
  const label = h.slice(0, -(base.length + 1));
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) return null;
  if (["www", "console", "group", "api", "app"].includes(label)) return null;
  return label;
}
