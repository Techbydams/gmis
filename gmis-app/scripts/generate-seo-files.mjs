/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Writes public/sitemap.xml and public/robots.txt for https://gmis.app.
// Page slugs come from components/marketing/content.ts, so new features,
// solutions or audiences are picked up automatically.
//   node scripts/generate-seo-files.mjs        (also runs before every web export)

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://gmis.app";
const content = readFileSync(join(root, "components/marketing/content.ts"), "utf8");

// Slugs inside each exported array: MODULES → /features, SOLUTIONS → /solutions, ROLES → /for.
const slugsIn = (name) => {
  const start = content.indexOf(`export const ${name}`);
  const end = content.indexOf("\nexport ", start + 10);
  return [...content.slice(start, end).matchAll(/slug:\s*"([a-z0-9-]+)"/g)].map((m) => m[1]);
};

const today = new Date().toISOString().slice(0, 10);
const pages = [
  ["/", "1.0", "weekly"],
  ["/product", "0.9", "monthly"],
  ["/features", "0.9", "monthly"],
  ["/solutions", "0.9", "monthly"],
  ["/pricing", "0.9", "weekly"],
  ["/security", "0.7", "monthly"],
  ["/resources", "0.6", "monthly"],
  ["/contact", "0.6", "yearly"],
  ["/register", "0.8", "monthly"],
  ...slugsIn("MODULES").map((s) => [`/features/${s}`, "0.8", "monthly"]),
  ...slugsIn("SOLUTIONS").map((s) => [`/solutions/${s}`, "0.8", "monthly"]),
  ...slugsIn("ROLES").map((s) => [`/for/${s}`, "0.7", "monthly"]),
];

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${pages.map(([p, pr, cf]) => `  <url><loc>${SITE}${p === "/" ? "" : p}</loc><lastmod>${today}</lastmod><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`).join("\n")}
</urlset>
`;

// Private areas are never indexed (they also send noindex headers / meta).
const robots = `User-agent: *
Allow: /
Disallow: /console
Disallow: /group
Disallow: /dashboard
Disallow: /setup

Sitemap: ${SITE}/sitemap.xml
`;

writeFileSync(join(root, "public/sitemap.xml"), xml);
writeFileSync(join(root, "public/robots.txt"), robots);
console.log(`sitemap.xml: ${pages.length} URLs; robots.txt written`);
