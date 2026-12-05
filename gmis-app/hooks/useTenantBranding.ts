/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Which brand a loading screen should show. Order of truth:
// resolved tenant (live) → cached branding for this host (web, sync) → none (GMIS).
// Safe to call anywhere under TenantProvider; on gmis.app / console / group
// there is no school slug, so it stays null and callers keep the GMIS logo.

import { useEffect, useMemo, useState } from "react";
import { useTenant } from "@/context/TenantContext";
import { supabase } from "@/lib/supabase";
import { getTenantSlug } from "@/lib/helpers";
import { readCachedBranding, sanitiseLogoUrl, writeCachedBranding } from "@/lib/tenantBranding";

export interface ActiveBranding { name: string | null; logoUrl: string | null; resolved: boolean }

const refreshed = new Set<string>(); // one background refresh per slug per session

export function useTenantBranding(): ActiveBranding {
  const { tenant } = useTenant();
  const [cached] = useState(() => readCachedBranding());
  const [fresh, setFresh] = useState<{ name: string; logoUrl: string | null } | null>(null);

  const slug = tenant?.slug ?? null;
  const liveName = tenant?.name ?? null;
  const liveLogo = tenant?.logo_url ?? null;

  // Persist for the next visit, then refresh quietly from org_public.
  useEffect(() => {
    if (!slug || !liveName) return;
    writeCachedBranding(slug, liveName, liveLogo);
    if (refreshed.has(slug)) return;
    refreshed.add(slug);
    let live = true;
    Promise.resolve(supabase.from("org_public").select("name, logo_url").eq("slug", slug).maybeSingle())
      .then(({ data }) => {
        if (!live || !data) return;
        const b = writeCachedBranding(slug, (data as any).name, (data as any).logo_url);
        if (b) setFresh({ name: b.name, logoUrl: b.logoUrl });
      }, () => {});
    return () => { live = false; };
  }, [slug, liveName, liveLogo]);

  return useMemo<ActiveBranding>(() => {
    if (liveName) {
      const src = fresh ?? { name: liveName, logoUrl: sanitiseLogoUrl(liveLogo) };
      return { name: src.name, logoUrl: src.logoUrl, resolved: true };
    }
    // Only trust the cache while we are actually on a school host.
    if (cached && getTenantSlug()) return { name: cached.name, logoUrl: cached.logoUrl, resolved: false };
    return { name: null, logoUrl: null, resolved: false };
  }, [liveName, liveLogo, fresh, cached]);
}
