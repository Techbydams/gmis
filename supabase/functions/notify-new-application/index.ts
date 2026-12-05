// ============================================================
// GMIS — notify-new-application
// POST /notify-new-application  { application_id }
// Called by the registration form right after submit_institution_application.
// E-mails the platform owners (PLATFORM_ADMIN_NOTIFY_EMAILS) the applicant's
// details. Safe to call with the anon key: it only sends for an application
// created in the last 30 minutes that has not been announced yet, and marks
// it (notified_at) before sending, so each application is announced once.
// ============================================================

import { corsHeaders, json } from "../_shared/payments.ts";
import { masterClient } from "../_shared/platformBilling.ts";
import { detailEmail, platformNotifyRecipients, sendEmail } from "../_shared/email.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, req.headers.get("origin") ?? undefined);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(req.headers.get("origin") ?? undefined) });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });

  const master = masterClient();
  if (!master) return respond(500, { error: "Missing platform configuration" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return respond(400, { error: "Invalid JSON" }); }
  const id = String(body.application_id ?? "");
  if (!UUID.test(id)) return respond(400, { error: "Invalid application" });

  const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  // Claim the notification atomically: only the first call for a fresh application wins.
  const { data: app } = await master.from("institution_applications")
    .update({ notified_at: new Date().toISOString() })
    .eq("id", id).is("notified_at", null).gte("created_at", cutoff)
    .select("id, name, proposed_slug, country, region_state, selected_stages, hosting_mode, admin_name, admin_email, admin_phone, phone, website, currency_code, created_at, category_id")
    .maybeSingle();
  if (!app) return respond(200, { ok: true, sent: false });

  const [{ data: cat }, { count: docs }] = await Promise.all([
    app.category_id ? master.from("institution_categories").select("label").eq("id", app.category_id).maybeSingle() : Promise.resolve({ data: null }),
    master.from("organization_documents").select("id", { count: "exact", head: true }).eq("application_id", id),
  ]);

  const mail = detailEmail(
    "New institution application",
    "A school has applied to join GMIS and is waiting for review.",
    [
      ["Institution", app.name],
      ["Requested portal", `${app.proposed_slug}.gmis.app`],
      ["Type", (cat as { label?: string } | null)?.label ?? ""],
      ["Levels", Array.isArray(app.selected_stages) ? app.selected_stages.join(", ") : ""],
      ["Location", [app.region_state, app.country].filter(Boolean).join(", ")],
      ["Currency", app.currency_code],
      ["Hosting", app.hosting_mode],
      ["Administrator", app.admin_name],
      ["Admin e-mail", app.admin_email],
      ["Admin phone", app.admin_phone ?? app.phone ?? ""],
      ["Website", app.website ?? ""],
      ["Documents uploaded", docs ?? 0],
      ["Submitted", new Date(app.created_at).toUTCString()],
    ],
    { label: "Review in the platform console", url: "https://gmis.app/console/dashboard" },
  );

  const res = await sendEmail({ to: platformNotifyRecipients(), subject: `New GMIS application: ${app.name}`, ...mail });
  if (!res.ok) {
    // Let a later call retry if mail is misconfigured.
    await master.from("institution_applications").update({ notified_at: null }).eq("id", id);
    return respond(200, { ok: true, sent: false });
  }
  return respond(200, { ok: true, sent: true });
});
