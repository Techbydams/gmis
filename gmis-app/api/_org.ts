/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Shared by the /api functions: public org lookup (anon key only, no secrets).
import { schoolSlugFromHost } from "../lib/pwa/schoolIdentity";

export interface OrgPublic { name: string; slug: string; logo_url: string | null }

const URL_  = process.env.EXPO_PUBLIC_SUPABASE_URL || "https://arbgvtpjcvfcckepdhef.supabase.co";
const ANON  = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || "";

export function hostOf(req: any): string {
  const h = req.headers?.["x-forwarded-host"] ?? req.headers?.host ?? "";
  return String(Array.isArray(h) ? h[0] : h).split(",")[0].trim();
}

export async function loadOrg(req: any): Promise<OrgPublic | null> {
  const slug = schoolSlugFromHost(hostOf(req));
  if (!slug || !ANON) return null;
  try {
    const r = await fetch(`${URL_}/rest/v1/org_public?select=name,slug,logo_url&slug=eq.${encodeURIComponent(slug)}&limit=1`, {
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
      signal: AbortSignal.timeout(4000),
    });
    if (!r.ok) return null;
    const rows = await r.json();
    return rows?.[0]?.slug === slug ? rows[0] : null;
  } catch { return null; }
}
