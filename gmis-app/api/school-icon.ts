/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Square PNG of the school's logo for home-screen icons (192 / 180 / 512, optional maskable).
// Not an open proxy: it only ever fetches the logo_url stored in org_public for the
// slug in the Host header. No logo / any failure → redirect to the stock GMIS icon.
import { loadOrg } from "./_org";

const SIZES = [180, 192, 512];
const MAX_BYTES = 5 * 1024 * 1024;

function fallback(res: any, size: number, maskable: boolean) {
  const to = maskable ? "/icons/maskable-512.png" : size === 180 ? "/icons/icon-180.png" : `/icons/icon-${size === 192 ? 192 : 512}.png`;
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("Vary", "Host");
  res.redirect(302, to);
}

function safeHttps(u: string): URL | null {
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const h = url.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":")) return null;
    return url;
  } catch { return null; }
}

// The content-type header comes from the logo's host, so never trust it: decode only files whose
// bytes really are PNG, JPEG, WebP or GIF (no SVG/HEIF/TIFF loaders), and cap the pixel count.
const MAX_PIXELS = 16_000_000;
function isRasterImage(b: Buffer): boolean {
  if (b.length < 12) return false;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const jpeg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const gif = b.toString("ascii", 0, 3) === "GIF";
  const webp = b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP";
  return png || jpeg || gif || webp;
}

export default async function handler(req: any, res: any) {
  const q = req.query ?? {};
  const size = SIZES.includes(Number(q.size)) ? Number(q.size) : 192;
  const maskable = q.maskable === "1";
  const org = await loadOrg(req);
  const logo = org?.logo_url ? safeHttps(org.logo_url) : null;
  if (!logo) return fallback(res, size, maskable);

  try {
    const r = await fetch(logo, { redirect: "error", signal: AbortSignal.timeout(5000) });
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !/^image\/(png|jpe?g|webp|gif)/.test(type)) return fallback(res, size, maskable);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES || !isRasterImage(buf)) return fallback(res, size, maskable);

    const sharp = (await import("sharp")).default;
    // Maskable icons keep the logo inside the central ~60% safe zone on a solid field.
    const inner = Math.round(size * (maskable ? 0.6 : 0.84));
    const pad = Math.floor((size - inner) / 2);
    const logoPng = await sharp(buf, { limitInputPixels: MAX_PIXELS, failOn: "error" }).resize(inner, inner, { fit: "contain", background: { r: 255, g: 255, b: 255, alpha: 0 } }).png().toBuffer();
    const out = await sharp({ create: { width: size, height: size, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } })
      .composite([{ input: logoPng, top: pad, left: pad }]).png().toBuffer();

    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.setHeader("Vary", "Host");
    res.status(200).send(out);
  } catch { return fallback(res, size, maskable); }
}
