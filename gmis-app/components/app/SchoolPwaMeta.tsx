/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// On a school host, point the iOS home-screen icon/title at the school
// (iOS ignores the manifest for these). Android/desktop get the per-school
// manifest from the host-conditioned rewrite in vercel.json. Web only.

import { useEffect } from "react";
import { Platform } from "react-native";
import { useTenant } from "@/context/TenantContext";
import { getTenantSlug } from "@/lib/helpers";
import { deriveShortName } from "@/lib/pwa/schoolIdentity";

export function SchoolPwaMeta() {
  const { tenant } = useTenant();
  const name = tenant?.name;
  const hasLogo = Boolean(tenant?.logo_url);
  const slug = tenant?.slug;

  useEffect(() => {
    if (Platform.OS !== "web" || !name || !slug || getTenantSlug() !== slug) return;
    const head = document.head;
    // A real file named /manifest.webmanifest is served before any rewrite, so school hosts use their own URL.
    const manifest = head.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifest) manifest.href = "/school-manifest.webmanifest";
    const title = deriveShortName(name);
    let meta = head.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]');
    if (!meta) { meta = document.createElement("meta"); meta.name = "apple-mobile-web-app-title"; head.appendChild(meta); }
    meta.content = title;
    if (hasLogo) {
      let link = head.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
      if (!link) { link = document.createElement("link"); link.rel = "apple-touch-icon"; head.appendChild(link); }
      link.href = "/school-icon?size=180";
    }
  }, [name, slug, hasLogo]);

  return null;
}
