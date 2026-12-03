/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Bundles three.js + the two addons used by the landing hero into
// public/vendor/three-hero.js. The hero injects it with a <script>
// tag at runtime, keeping three.js out of every portal's JS.
// Re-run after upgrading three:  node scripts/build-three-vendor.mjs
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [resolve(root, "scripts/three-hero.entry.js")],
  outfile: resolve(root, "public/vendor/three-hero.js"),
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2020",
  legalComments: "eof",
  logLevel: "info",
});
