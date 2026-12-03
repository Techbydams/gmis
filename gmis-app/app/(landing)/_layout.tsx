// ============================================================
// GMIS — Landing Layout (web only)
// gmis.app with no subdomain → public marketing site.
// Wraps every public page in the shared SiteShell (nav, footer,
// motion engine). Native apps and tenant subdomains never see it.
// ============================================================

/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { Platform } from "react-native";
import { Redirect, Slot } from "expo-router";
import { SiteShell } from "@/components/marketing/Site";
import { getTenantSlug } from "@/lib/helpers";

export default function LandingLayout() {
  if (Platform.OS !== "web") return <Redirect href="/" />;
  // A school subdomain (estam.gmis.app/pricing) belongs to that school's portal.
  // Only on the real domain, so preview hosts (e.g. *.vercel.app) still show the site.
  if (typeof window !== "undefined" && window.location.hostname.endsWith(".gmis.app")
      && !window.location.hostname.startsWith("www.") && getTenantSlug()) {
    return <Redirect href="/(tenant)/login" />;
  }
  return (
    <SiteShell>
      <Slot />
    </SiteShell>
  );
}
