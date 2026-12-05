// ============================================================
// GMIS — group-portal (Phase 7 multi-school groups)
// POST /group-portal   Authorization: Bearer <PLATFORM user JWT>
//
//   { action: "summary", groupId, refresh? }
//     Caller: an active group admin of that group (or a platform admin),
//     session at aal2 (authenticator step done). Returns each member
//     school's latest aggregate. Stale or missing snapshots (> 15 min) are
//     refreshed by calling the school's service-only get_tenant_summary()
//     (tenant migration 0016). "refresh" forces it, at most once a minute.
//
//   { action: "add_admin", groupId, email, fullName?, role? }
//     Caller: a platform admin at aal2. Links an existing platform Auth
//     account, or creates one with a one-time temporary password that is
//     returned ONCE to the console (never stored, never logged). The new
//     admin must change it at first sign-in.
//
// Deploy with --no-verify-jwt: OPTIONS preflight must pass; the JWT is
// verified here with auth.getUser() before anything else happens.
// Secrets: PLATFORM_SERVICE_ROLE_KEY / PLATFORM_SUPABASE_URL (or SUPABASE_*).
// ============================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

// Self-contained (no ../_shared imports) so the deployed bundle is exactly this file.
const CORS_BASE = {
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const corsHeaders = (origin?: string) => {
  const value = origin?.trim() ?? "";
  const allowed = /^https:\/\/(?:gmis\.app|[a-z0-9-]+\.gmis\.app)$/i.test(value);
  return { ...CORS_BASE, "Access-Control-Allow-Origin": allowed ? value : "https://gmis.app" };
};
const json = (status: number, body: Record<string, unknown>, origin?: string) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(origin), "Content-Type": "application/json" } });

function masterClient(): SupabaseClient | null {
  const url = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

const STALE_MS        = 15 * 60 * 1000;
const MIN_REFRESH_MS  = 60 * 1000;
const SCHOOL_TIMEOUT  = 10_000;
const CONCURRENCY     = 4;
const UUID_RE         = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE        = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface Org {
  id: string; name: string; slug: string; status: string; country_code: string | null;
  currency_code: string | null; logo_url: string | null;
  supabase_url: string | null; supabase_service_key: string | null; vault_service_key_id: string | null;
}
interface Snapshot { org_id: string; status: string; metrics: Record<string, unknown>; captured_at: string }

/** JWT claims of a token that auth.getUser() has already accepted. */
function claims(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
  } catch { return {}; }
}

async function platformAdminId(master: SupabaseClient, uid: string): Promise<string | null> {
  const { data } = await master.from("platform_admins").select("id").eq("supabase_uid", uid).eq("is_active", true).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

async function isGroupAdmin(master: SupabaseClient, uid: string, groupId: string): Promise<boolean> {
  const { data } = await master.from("group_admins")
    .select("id, institution_groups!inner(is_active)")
    .eq("group_id", groupId).eq("supabase_uid", uid).eq("is_active", true)
    .eq("institution_groups.is_active", true).maybeSingle();
  return !!data;
}

async function serviceKey(master: SupabaseClient, org: Org): Promise<string | null> {
  if (org.supabase_service_key) return org.supabase_service_key;
  if (!org.vault_service_key_id) return null;
  const { data } = await master.rpc("read_vault_secret", { p_secret_id: org.vault_service_key_id });
  return typeof data === "string" ? data : null;
}

async function fetchSchool(master: SupabaseClient, org: Org): Promise<Record<string, unknown> | null> {
  if (org.status !== "approved" || !org.supabase_url) return null;
  const key = await serviceKey(master, org);
  if (!key) return null;
  const tenant = createClient(org.supabase_url, key, { auth: { persistSession: false } });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SCHOOL_TIMEOUT);
  try {
    const { data, error } = await tenant.rpc("get_tenant_summary").abortSignal(ctrl.signal);
    if (error || !data || typeof data !== "object") return null;
    return data as Record<string, unknown>;
  } catch { return null; }
  finally { clearTimeout(timer); }
}

async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}

async function summary(master: SupabaseClient, groupId: string, refresh: boolean, origin?: string) {
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, origin);
  const { data: group } = await master.from("institution_groups")
    .select("id, name, slug, country_code, default_language, is_active").eq("id", groupId).maybeSingle();
  if (!group) return respond(404, { error: "Group not found" });

  const { data: memberRows } = await master.from("institution_group_members")
    .select("org_id, role, joined_at, organizations!inner(id, name, slug, status, country_code, currency_code, logo_url, supabase_url, supabase_service_key, vault_service_key_id)")
    .eq("group_id", groupId);
  const members = (memberRows ?? []) as unknown as { org_id: string; role: string; joined_at: string; organizations: Org }[];

  const { data: snapRows } = await master.from("group_summary_snapshots")
    .select("org_id, status, metrics, captured_at").eq("group_id", groupId);
  const snaps = new Map(((snapRows ?? []) as Snapshot[]).map((s) => [s.org_id, s]));

  const now = Date.now();
  const newest = Math.max(0, ...[...snaps.values()].map((s) => Date.parse(s.captured_at) || 0));
  const forced = refresh && now - newest > MIN_REFRESH_MS;
  const due = members.filter((m) => {
    const s = snaps.get(m.org_id);
    return forced || !s || now - (Date.parse(s.captured_at) || 0) > STALE_MS;
  });

  await inBatches(due, CONCURRENCY, async (m) => {
    const metrics = await fetchSchool(master, m.organizations);
    const prev = snaps.get(m.org_id);
    const row: Snapshot = metrics
      ? { org_id: m.org_id, status: "ok", metrics, captured_at: new Date().toISOString() }
      // Keep the last good numbers (and their time) when a school does not answer.
      : { org_id: m.org_id, status: "unavailable", metrics: prev?.metrics ?? {}, captured_at: prev?.captured_at ?? new Date().toISOString() };
    await master.from("group_summary_snapshots").upsert({ group_id: groupId, ...row }, { onConflict: "group_id,org_id" });
    snaps.set(m.org_id, row);
  });

  return respond(200, {
    group,
    schools: members
      .map((m) => {
        const o = m.organizations; const s = snaps.get(m.org_id);
        return {
          org_id: o.id, name: o.name, slug: o.slug, role: m.role, country_code: o.country_code,
          currency_code: o.currency_code, logo_url: o.logo_url, joined_at: m.joined_at,
          status: o.status !== "approved" ? "unavailable" : (s?.status ?? "unavailable"),
          captured_at: s?.captured_at ?? null, metrics: s?.metrics ?? {},
        };
      })
      .sort((a, b) => (a.role === "flagship" ? -1 : 0) - (b.role === "flagship" ? -1 : 0) || a.name.localeCompare(b.name)),
  });
}

function tempPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  // Guarantee the app's rule (a letter and a number).
  return out.slice(0, 14) + "a" + String(bytes[17] % 10) + "Q" + String(bytes[16] % 10);
}

async function addAdmin(master: SupabaseClient, adminId: string, body: Record<string, unknown>, origin?: string) {
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, origin);
  const groupId  = String(body.groupId ?? "");
  const email    = String(body.email ?? "").trim().toLowerCase();
  const fullName = String(body.fullName ?? "").trim().slice(0, 160) || null;
  const role     = String(body.role ?? "analyst");
  if (!UUID_RE.test(groupId)) return respond(400, { error: "Invalid group" });
  if (!EMAIL_RE.test(email) || email.length > 254) return respond(400, { error: "Enter a valid email address" });
  if (!["owner", "analyst", "academic_lead"].includes(role)) return respond(400, { error: "Invalid role" });

  const { data: group } = await master.from("institution_groups").select("id").eq("id", groupId).maybeSingle();
  if (!group) return respond(404, { error: "Group not found" });

  let uid: string | null = null;
  let password: string | null = null;
  const { data: existing } = await master.rpc("auth_user_id_by_email", { p_email: email });
  if (typeof existing === "string") {
    uid = existing;
  } else {
    password = tempPassword();
    const { data: created, error } = await master.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name: fullName, must_change_password: true, gmis_role: "group_admin" },
    });
    if (error || !created?.user) return respond(400, { error: "Could not create the account. Check the email address." });
    uid = created.user.id;
  }

  const { data: row, error: insErr } = await master.from("group_admins")
    .upsert({ group_id: groupId, supabase_uid: uid, email, full_name: fullName, role, is_active: true, created_by: adminId },
            { onConflict: "group_id,supabase_uid" })
    .select("id").maybeSingle();
  if (insErr || !row) return respond(500, { error: "Could not add the group admin" });

  await master.from("audit_logs").insert({
    admin_id: adminId, action: "GROUP_ADMIN_ADDED",
    details: { group_id: groupId, group_admin_id: (row as { id: string }).id, role, new_account: !!password },
  });

  return respond(200, { id: (row as { id: string }).id, newAccount: !!password, temporaryPassword: password });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? undefined;
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });

  const master = masterClient();
  if (!master) return respond(500, { error: "Missing platform configuration" });

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return respond(401, { error: "Sign in again" });
  const { data: auth } = await master.auth.getUser(token);
  const uid = auth?.user?.id;
  if (!uid) return respond(401, { error: "Sign in again" });
  if (claims(token).aal !== "aal2") return respond(403, { error: "Two-step verification is required" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return respond(400, { error: "Invalid JSON" }); }
  const action = String(body.action ?? "");

  try {
    if (action === "summary") {
      const groupId = String(body.groupId ?? "");
      if (!UUID_RE.test(groupId)) return respond(400, { error: "Invalid group" });
      const allowed = (await isGroupAdmin(master, uid, groupId)) || !!(await platformAdminId(master, uid));
      if (!allowed) return respond(403, { error: "You don't have access to this group" });
      return await summary(master, groupId, body.refresh === true, origin);
    }
    if (action === "add_admin") {
      const adminId = await platformAdminId(master, uid);
      if (!adminId) return respond(403, { error: "Only platform admins can add group admins" });
      return await addAdmin(master, adminId, body, origin);
    }
    return respond(400, { error: "Unknown action" });
  } catch {
    // No details: errors could carry tenant URLs or keys.
    return respond(500, { error: "Something went wrong. Try again." });
  }
});
