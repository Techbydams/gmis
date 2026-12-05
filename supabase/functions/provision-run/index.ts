/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// provision-run — sets a school up from inside Supabase (no worker host).
//
//   POST { application_id, action?: "run" | "resend_invite" }
//
// Caller: an active platform admin at aal2 (JWT checked here with auth.getUser).
// Deploy with --no-verify-jwt (OPTIONS preflight). Secrets: PLATFORM_SUPABASE_URL,
// PLATFORM_SERVICE_ROLE_KEY (or SUPABASE_*), PLATFORM_EMAIL_API_KEY (or
// PROVISIONING_EMAIL_API_KEY), optional PLATFORM_EMAIL_FROM, GMIS_DB_CA_PEM.
// Responses carry fixed or redacted messages only: never a key, URL or password.
// ============================================================

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import postgres from "npm:postgres@3.4.4";
import { sendEmail } from "../_shared/email.ts";
import { MIGRATIONS, type ParameterizedQuery } from "./bundle.generated.ts";
import { resendInvite, runSetup, type Connection, type Job, type Platform, type RunDeps, type Tenant } from "./run.ts";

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
const LOCK_KEY = 740119201;

function claims(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
  } catch { return {}; }
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function open(dbUrl: string) {
  const ca = Deno.env.get("GMIS_DB_CA_PEM")?.split("\\n").join("\n").trim();
  return postgres(dbUrl, {
    ssl: ca ? { ca, rejectUnauthorized: true } : "require",
    max: 1, connect_timeout: 15, idle_timeout: 5, prepare: false,
  });
}

/** Arrays go in as Postgres array literals (the seed SQL casts them: $n::text[]). */
function pgValue(v: unknown): unknown {
  if (Array.isArray(v)) return "{" + v.map((x) => '"' + String(x).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"').join(",") + "}";
  return v;
}

const strip = (sql: string) => sql.replace(/^\s*BEGIN\s*;\s*$/gim, "").replace(/^\s*COMMIT\s*;\s*$/gim, "");

const tenant: Tenant = {
  async migrate(conn: Connection, deadlineMs: number) {
    const sql = open(conn.db_url);
    const applied: string[] = [];
    let remaining = 0;
    try {
      await sql`SELECT pg_advisory_lock(${LOCK_KEY})`;
      await sql.unsafe(`CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version VARCHAR(128) PRIMARY KEY, description TEXT NOT NULL,
        checksum VARCHAR(128) NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      for (const mig of MIGRATIONS) {
        const checksum = await sha256Hex(mig.sql);
        const rows = await sql`SELECT checksum FROM public.schema_migrations WHERE version = ${mig.version}`;
        if (rows.length > 0) {
          const stored = String(rows[0].checksum);
          if (stored === checksum) continue;
          if (/^[0-9a-f]{64}$/i.test(stored)) {
            throw new Error(`Migration checksum drift detected for '${mig.version}'`);
          }
        }
        if (Date.now() > deadlineMs) { remaining++; continue; }
        await sql.begin(async (tx) => {
          await tx.unsafe(strip(mig.sql));
          await tx`INSERT INTO public.schema_migrations (version, description, checksum)
                   VALUES (${mig.version}, ${mig.description}, ${checksum})
                   ON CONFLICT (version) DO UPDATE SET description = EXCLUDED.description,
                     checksum = EXCLUDED.checksum, applied_at = NOW()`;
        });
        applied.push(mig.version);
      }
      return { applied, remaining };
    } finally {
      await sql`SELECT pg_advisory_unlock(${LOCK_KEY})`.catch(() => undefined);
      await sql.end({ timeout: 2 }).catch(() => undefined);
    }
  },

  async seed(conn: Connection, queries: ParameterizedQuery[]) {
    const sql = open(conn.db_url);
    try {
      await sql.begin(async (tx) => {
        for (const q of queries) await tx.unsafe(q.text, (q.values ?? []).map(pgValue) as never[]);
      });
    } finally {
      await sql.end({ timeout: 2 }).catch(() => undefined);
    }
  },

  async upsertAdminRow(conn: Connection, row: { uid: string; email: string; name: string }) {
    const sql = open(conn.db_url);
    try {
      await sql`INSERT INTO public.admin_users (supabase_uid, email, full_name, role, is_active)
                VALUES (${row.uid}, ${row.email}, ${row.name}, 'super_admin', TRUE)
                ON CONFLICT (email) DO UPDATE SET supabase_uid = EXCLUDED.supabase_uid,
                  full_name = EXCLUDED.full_name, role = 'super_admin', is_active = TRUE`;
    } finally {
      await sql.end({ timeout: 2 }).catch(() => undefined);
    }
  },
};

function platformFor(db: SupabaseClient): Platform {
  const must = <T>(r: { data: T | null; error: { message: string } | null }, what: string): T => {
    if (r.error || r.data === null) throw new Error(`${what} failed`);
    return r.data;
  };
  const JOB = "id, status, completed_steps, org_id, credentials_sent_at";
  return {
    async getApplication(id) {
      const { data } = await db.from("institution_applications").select("*").eq("id", id).maybeSingle();
      return data as never;
    },
    async getTemplate(id) {
      if (!id) return null;
      const { data } = await db.from("academic_structure_templates").select("*").eq("id", id).maybeSingle();
      return data;
    },
    async getConnection(applicationId) {
      const { data } = await db.from("school_connections")
        .select("supabase_url, project_ref, anon_key, service_role_key, db_url").eq("application_id", applicationId).maybeSingle();
      return data as Connection | null;
    },
    async getJob(applicationId) {
      const { data } = await db.from("provisioning_jobs").select(JOB).eq("application_id", applicationId).maybeSingle();
      return data as Job | null;
    },
    async createJob(applicationId, adminId) {
      const now = new Date().toISOString();
      const r = await db.from("provisioning_jobs").insert({
        application_id: applicationId, idempotency_key: `prov:${applicationId}`, hosting_mode: "byo_verified",
        status: "queued", current_step: "STEP_0_DISPATCH", completed_steps: [], attempt_count: 1,
        heartbeat_at: now, started_at: now, triggered_by: UUID_RE.test(adminId) ? adminId : null,
      }).select(JOB).single();
      return must(r as never, "Creating the setup job") as Job;
    },
    async updateJob(jobId, patch) {
      await db.from("provisioning_jobs").update(patch).eq("id", jobId);
    },
    async claim(jobId, owner) {
      const { data } = await db.rpc("claim_provisioning_job", { p_job_id: jobId, p_worker: owner, p_lease_seconds: 170 });
      return data === true;
    },
    async release(jobId) {
      await db.rpc("release_provisioning_job", { p_job_id: jobId });
    },
    async log(jobId, step, level, message) {
      await db.from("provisioning_logs").insert({ job_id: jobId, step_name: step, level, message, metadata: {} });
    },
    async audit(adminId, orgId, action, details) {
      await db.from("audit_logs").insert({ admin_id: adminId, org_id: orgId, action, details });
    },
    async getOrg(slug) {
      const { data } = await db.from("organizations").select("id, vault_db_pass_id, vault_service_key_id").eq("slug", slug).maybeSingle();
      return data as never;
    },
    async upsertOrg(payload) {
      const r = await db.from("organizations").upsert(payload, { onConflict: "slug" }).select("id").single();
      return must(r as never, "Saving the school record") as { id: string };
    },
    async createVault(name, secret, description) {
      const { data, error } = await db.rpc("create_vault_secret", { p_name: name, p_secret: secret, p_description: description });
      if (error || !data) throw new Error("Storing a key in the Vault failed");
      return data as string;
    },
    async syncFeatures(orgId, keys) {
      if (!keys.length) {
        await db.rpc("provision_org_features", { p_org_id: orgId });
        return;
      }
      const { data: features } = await db.from("features").select("id, key");
      const wanted = new Set(keys.map((k) => k.toLowerCase()));
      const rows = ((features ?? []) as Array<{ id: string; key: string }>).map((f) => ({
        org_id: orgId, feature_id: f.id, is_enabled: wanted.has(f.key.toLowerCase()),
      }));
      if (rows.length) await db.from("org_feature_toggles").upsert(rows, { onConflict: "org_id,feature_id" });
    },
    async recordHealth(orgId, schemaVersion) {
      await db.from("tenant_health_checks").insert({ org_id: orgId, status: "healthy", latency_ms: null, schema_version: schemaVersion, error: null });
      await db.from("organizations").update({ last_health_check_at: new Date().toISOString(), last_health_status: "healthy", schema_version: schemaVersion }).eq("id", orgId);
    },
    async updateApplication(id, patch) {
      const { error } = await db.from("institution_applications").update(patch).eq("id", id);
      if (error) throw new Error("Updating the application status failed");
    },
    async logoUrl(slug) {
      try {
        const { data } = await db.from("organizations").select("logo_url").eq("slug", slug).maybeSingle();
        const url = (data as { logo_url?: string | null } | null)?.logo_url ?? null;
        return url && /^https:\/\//i.test(url) ? url : null;
      } catch { return null; }
    },
  };
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? undefined;
  const respond = (status: number, body: Record<string, unknown>) => json(status, body, origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return respond(405, { error: "Method not allowed" });

  const url = Deno.env.get("PLATFORM_SUPABASE_URL") || Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return respond(500, { error: "Missing platform configuration" });
  const db = createClient(url, key, { auth: { persistSession: false } });

  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return respond(401, { error: "Sign in again" });
  const { data: auth } = await db.auth.getUser(token);
  const uid = auth?.user?.id;
  if (!uid) return respond(401, { error: "Sign in again" });
  const { data: admin } = await db.from("platform_admins").select("id").eq("supabase_uid", uid).eq("is_active", true).maybeSingle();
  if (!admin) return respond(403, { error: "Platform administrator privileges required" });
  if (claims(token).aal !== "aal2") return respond(403, { error: "Two-step verification is required" });
  const adminId = (admin as { id: string }).id;

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return respond(400, { error: "Invalid JSON" }); }
  const applicationId = String(body.application_id ?? "");
  if (!UUID_RE.test(applicationId)) return respond(400, { error: "Invalid application" });

  const deps: RunDeps = {
    platform: platformFor(db),
    tenant,
    sendEmail,
    fetchImpl: fetch,
    now: Date.now,
    budgetMs: 100_000,
    portalDomain: Deno.env.get("GMIS_PORTAL_DOMAIN") || "gmis.app",
    owner: `edge-${crypto.randomUUID().slice(0, 8)}`,
  };

  try {
    if (body.action === "resend_invite") {
      await resendInvite(applicationId, adminId, deps);
      return respond(200, { ok: true, message: "A new invite link was sent." });
    }
    const result = await runSetup(applicationId, adminId, deps);
    return respond(200, { ...result });
  } catch (e) {
    // Messages are already redacted by run.ts.
    return respond(400, { error: e instanceof Error ? e.message.slice(0, 300) : "Setup failed" });
  }
});
