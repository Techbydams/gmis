// ============================================================
// GMIS — transactional e-mail for platform Edge Functions (Resend)
// Secrets: PLATFORM_EMAIL_API_KEY (falls back to PROVISIONING_EMAIL_API_KEY),
//          PLATFORM_EMAIL_FROM (default "GMIS <noreply@gmis.app>"),
//          PLATFORM_ADMIN_NOTIFY_EMAILS (comma-separated platform owners).
// Every value placed in HTML goes through escapeHtml().
// ============================================================

export function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function platformNotifyRecipients(): string[] {
  return (Deno.env.get("PLATFORM_ADMIN_NOTIFY_EMAILS") ?? "")
    .split(",").map((s) => s.trim().toLowerCase())
    .filter((s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s));
}

export async function sendEmail(p: { to: string[]; subject: string; html: string; text: string }): Promise<{ ok: boolean; error?: string }> {
  const key  = Deno.env.get("PLATFORM_EMAIL_API_KEY") || Deno.env.get("PROVISIONING_EMAIL_API_KEY");
  const from = Deno.env.get("PLATFORM_EMAIL_FROM") || "GMIS <noreply@gmis.app>";
  if (!key) return { ok: false, error: "email_not_configured" };
  if (p.to.length === 0) return { ok: false, error: "no_recipients" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: p.to, subject: p.subject, html: p.html, text: p.text }),
    });
    if (!res.ok) return { ok: false, error: `resend_${res.status}` };
    return { ok: true };
  } catch {
    return { ok: false, error: "resend_unreachable" };
  }
}

/** Simple branded table e-mail: a heading, an intro line and label/value rows. */
export function detailEmail(title: string, intro: string, rows: [string, unknown][], cta?: { label: string; url: string }) {
  const tr = rows.map(([k, v]) =>
    `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td>` +
    `<td style="padding:6px 0;color:#0f172a;font-weight:600">${escapeHtml(v || "—")}</td></tr>`).join("");
  const button = cta
    ? `<p style="margin:24px 0 0"><a href="${escapeHtml(cta.url)}" style="background:#2d6cff;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(cta.label)}</a></p>`
    : "";
  const html =
    `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0f172a">` +
    `<p style="margin:0 0 4px;color:#2d6cff;font-weight:700;letter-spacing:1px;font-size:12px">GMIS PLATFORM</p>` +
    `<h1 style="margin:0 0 8px;font-size:20px">${escapeHtml(title)}</h1>` +
    `<p style="margin:0 0 16px;color:#475569">${escapeHtml(intro)}</p>` +
    `<table style="border-collapse:collapse;font-size:14px">${tr}</table>${button}` +
    `<p style="margin:24px 0 0;color:#94a3b8;font-size:12px">DAMS Technologies · gmis.app</p></div>`;
  const text = `${title}\n\n${intro}\n\n` + rows.map(([k, v]) => `${k}: ${v ?? "—"}`).join("\n") + (cta ? `\n\n${cta.label}: ${cta.url}` : "");
  return { html, text };
}
