/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Per-school web manifest. Routed here only for <slug>.gmis.app (see vercel.json).
// Unknown schools / lookup failures return the stock GMIS manifest.
import { deriveShortName } from "../lib/pwa/schoolIdentity";
import { loadOrg } from "./_org";

const BG = "#f0f4ff"; // light.bg.primary (theme/tokens.ts)

export default async function handler(req: any, res: any) {
  const org = await loadOrg(req);
  const hasLogo = Boolean(org?.logo_url);
  const icon = (size: number, purpose?: string) => hasLogo
    ? { src: `/school-icon?size=${size}${purpose ? "&maskable=1" : ""}`, sizes: `${size}x${size}`, type: "image/png", ...(purpose ? { purpose } : {}) }
    : { src: purpose ? "/icons/maskable-512.png" : `/icons/icon-${size}.png`, sizes: `${size}x${size}`, type: "image/png", ...(purpose ? { purpose } : {}) };

  const body = {
    name: org?.name ?? "GMIS",
    short_name: org ? deriveShortName(org.name) : "GMIS",
    description: "Your school portal: results, timetable, fees, attendance and more.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: BG,
    theme_color: BG,
    icons: [icon(192), icon(512), icon(512, "maskable")],
  };
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
  res.setHeader("Vary", "Host");
  res.status(200).send(JSON.stringify(body));
}
