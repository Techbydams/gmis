/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// school-connection — "Test connection" for a school's own Supabase project.
//
//   POST { application_id }  →  { ok, checks: [{ name, ok, message }] }
//
// Caller: an active platform admin at aal2 (JWT verified with auth.getUser).
// Reads the server-only school_connections row with the service role, probes
// the project URL, both keys and the database, and stores only the pass/fail
// summary (record_school_connection_test). Responses, logs and errors carry
// fixed messages only: never a URL, key, host or password.
// Deploy with --no-verify-jwt (OPTIONS preflight); the JWT is checked here.
// Secrets: PLATFORM_SERVICE_ROLE_KEY / PLATFORM_SUPABASE_URL (or SUPABASE_*).
// ============================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import postgres from "npm:postgres@3.4.4";
import { testSchoolConnection, type DbProbeOutcome, type SchoolSecrets } from "./probe.ts";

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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function masterClient(): SupabaseClient | null {
  const url = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

function claims(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
  } catch { return {}; }
}

/** Connects with TLS, runs SELECT 1, and classifies the failure without keeping its text. */
async function dbProbe(dbUrl: string): Promise<DbProbeOutcome> {
  const sql = postgres(dbUrl, { ssl: "require", max: 1, connect_timeout: 12, idle_timeout: 2, prepare: false });
  try {
    await sql`select 1`;
    return "ok";
  } catch (err) {
    const e = err as { code?: string; message?: string };
    const text = `${e.code ?? ""} ${e.message ?? ""}`;
    if (/28P01|28000|password|authentication|tenant or user not found/i.test(text)) return "auth";
    if (/CONNECT_TIMEOUT|ETIMEDOUT|timeout/i.test(text)) return "timeout";
    if (/ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH/i.test(text)) return "unreachable";
    return "other";
  } finally {
    await sql.end({ timeout: 1 }).catch(() => undefined);
  }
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
  const { data: admin } = await master.from("platform_admins").select("id").eq("supabase_uid", uid).eq("is_active", true).maybeSingle();
  if (!admin) return respond(403, { error: "Platform administrator privileges required" });
  if (claims(token).aal !== "aal2") return respond(403, { error: "Two-step verification is required" });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return respond(400, { error: "Invalid JSON" }); }
  const applicationId = String(body.application_id ?? "");
  if (!UUID_RE.test(applicationId)) return respond(400, { error: "Invalid application" });

  try {
    const { data: row } = await master
      .from("school_connections")
      .select("supabase_url, project_ref, anon_key, service_role_key, db_url")
      .eq("application_id", applicationId)
      .maybeSingle();
    if (!row) return respond(404, { error: "Save the connection details first." });

    const result = await testSchoolConnection(row as SchoolSecrets, { fetchImpl: fetch, dbProbe });
    await master.rpc("record_school_connection_test", {
      p_application_id: applicationId,
      p_ok: result.ok,
      p_summary: { checks: result.checks },
    });
    await master.from("audit_logs").insert({
      admin_id: (admin as { id: string }).id,
      action: result.ok ? "SCHOOL_CONNECTION_TEST_PASSED" : "SCHOOL_CONNECTION_TEST_FAILED",
      details: { application_id: applicationId, failed: result.checks.filter((c) => !c.ok).map((c) => c.name) },
    });
    return respond(200, result);
  } catch {
    // No details: errors could carry the school's URL, keys or password.
    return respond(500, { error: "The test could not be completed. Try again." });
  }
});
