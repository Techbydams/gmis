/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// Registration documents must live in the platform project's org-documents bucket.
const PLATFORM_STORAGE_HOST = (() => {
  try { return new URL(process.env.EXPO_PUBLIC_SUPABASE_URL ?? "").host; } catch { return ""; }
})();

/** Only open document links that point at our own org-documents bucket over https. */
export function isTrustedDocumentUrl(url: string | null | undefined): boolean {
  if (!url || !PLATFORM_STORAGE_HOST) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.host === PLATFORM_STORAGE_HOST && u.pathname.includes("/org-documents/");
  } catch {
    return false;
  }
}
