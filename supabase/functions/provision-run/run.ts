/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

// ============================================================
// Resumable school setup that runs INSIDE a Supabase Edge Function (no worker host).
// Same steps and job rows as the provisioning worker. Each call does as much as
// fits in the time budget and saves progress in provisioning_jobs.completed_steps;
// calling it again continues from the first unfinished step. Pure logic with
// injected IO so it is unit-tested under Node (run.test.ts).
// Secrets (service key, DB string, invite link) never reach logs, errors or rows.
// ============================================================

import { buildInviteMessage, buildTenantSeedQueries, MIGRATIONS, SCHEMA_VERSION, type ParameterizedQuery } from "./bundle.generated.ts";

export interface Connection {
  supabase_url: string;
  project_ref: string;
  anon_key: string;
  service_role_key: string;
  db_url: string;
}

// deno-lint-ignore no-explicit-any
export type App = Record<string, any> & { id: string; name: string; proposed_slug: string; admin_email: string; admin_name: string; status: string };

export interface Job {
  id: string;
  status: string;
  completed_steps: string[];
  org_id: string | null;
  credentials_sent_at?: string | null;
}

export interface Platform {
  getApplication(id: string): Promise<App | null>;
  getTemplate(id: string | null): Promise<unknown | null>;
  getConnection(applicationId: string): Promise<Connection | null>;
  getJob(applicationId: string): Promise<Job | null>;
  createJob(applicationId: string, adminId: string): Promise<Job>;
  updateJob(jobId: string, patch: Record<string, unknown>): Promise<void>;
  claim(jobId: string, owner: string): Promise<boolean>;
  release(jobId: string): Promise<void>;
  log(jobId: string, step: string, level: "info" | "warn" | "error", message: string): Promise<void>;
  audit(adminId: string | null, orgId: string | null, action: string, details: Record<string, unknown>): Promise<void>;
  getOrg(slug: string): Promise<{ id: string; vault_db_pass_id: string | null; vault_service_key_id: string | null } | null>;
  upsertOrg(payload: Record<string, unknown>): Promise<{ id: string }>;
  createVault(name: string, secret: string, description: string): Promise<string>;
  syncFeatures(orgId: string, keys: string[]): Promise<void>;
  recordHealth(orgId: string, schemaVersion: string): Promise<void>;
  updateApplication(id: string, patch: Record<string, unknown>): Promise<void>;
  logoUrl(slug: string): Promise<string | null>;
}

export interface Tenant {
  /** Applies pending migrations in order; stops before starting one after `deadlineMs`. */
  migrate(conn: Connection, deadlineMs: number): Promise<{ applied: string[]; remaining: number }>;
  seed(conn: Connection, queries: ParameterizedQuery[]): Promise<void>;
  upsertAdminRow(conn: Connection, row: { uid: string; email: string; name: string }): Promise<void>;
}

export interface RunDeps {
  platform: Platform;
  tenant: Tenant;
  sendEmail: (m: { to: string[]; subject: string; html: string; text: string }) => Promise<{ ok: boolean; error?: string }>;
  fetchImpl: typeof fetch;
  now: () => number;
  /** Do not start another migration after this many ms from the start of the call. */
  budgetMs: number;
  portalDomain: string;
  owner: string;
}

export interface RunResult {
  done: boolean;
  jobId: string;
  status: "completed" | "continue" | "busy";
  completedSteps: string[];
  message: string;
}

const STEPS = [
  "STEP_1_PROJECT_CREATE",
  "STEP_2_WAIT_PROJECT_READY",
  "STEP_3_FETCH_KEYS_AND_VAULT",
  "STEP_4_TLS_MIGRATE",
  "STEP_5_SEED_TENANT",
  "STEP_6_CREATE_ADMIN",
  "STEP_7_ACTIVATE_PORTAL",
  "STEP_8_SEND_INVITE",
] as const;

export function redact(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join("[REDACTED]");
  return out.slice(0, 400);
}

function authHeaders(key: string) {
  return { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
}

async function ensureAdminUser(c: Connection, app: App, f: typeof fetch): Promise<string> {
  const base = c.supabase_url.replace(/\/$/, "");
  const list = await f(`${base}/auth/v1/admin/users?page=1&per_page=200`, { headers: authHeaders(c.service_role_key) });
  if (list.ok) {
    const json = (await list.json()) as { users?: Array<{ id: string; email?: string }> };
    const hit = (json.users ?? []).find((u) => (u.email || "").toLowerCase() === app.admin_email.toLowerCase());
    if (hit) return hit.id;
  }
  const res = await f(`${base}/auth/v1/admin/users`, {
    method: "POST",
    headers: authHeaders(c.service_role_key),
    body: JSON.stringify({
      email: app.admin_email,
      email_confirm: true,
      user_metadata: { full_name: app.admin_name, role: "super_admin" },
    }),
  });
  if (!res.ok) throw new Error(`Could not create the school administrator account (${res.status})`);
  return ((await res.json()) as { id: string }).id;
}

async function inviteLink(c: Connection, email: string, redirectTo: string, f: typeof fetch): Promise<string> {
  const res = await f(`${c.supabase_url.replace(/\/$/, "")}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: authHeaders(c.service_role_key),
    body: JSON.stringify({ type: "recovery", email, options: { redirectTo } }),
  });
  if (!res.ok) throw new Error(`Could not create the set-password link (${res.status}). Check the school's Auth Redirect URLs.`);
  const json = (await res.json()) as { properties?: { action_link?: string }; action_link?: string };
  const link = json.properties?.action_link ?? json.action_link;
  if (!link) throw new Error("The school's Auth did not return a set-password link");
  return link;
}

async function sendInvite(app: App, c: Connection, d: RunDeps, secrets: string[]): Promise<void> {
  const portalUrl = `https://${app.proposed_slug}.${d.portalDomain}`;
  await ensureAdminUser(c, app, d.fetchImpl);
  const link = await inviteLink(c, app.admin_email, `${portalUrl}/set-password`, d.fetchImpl);
  secrets.push(link);
  const msg = buildInviteMessage({
    toEmail: app.admin_email,
    adminName: app.admin_name,
    institutionName: app.name,
    portalUrl,
    inviteLink: link,
    logoUrl: await d.platform.logoUrl(app.proposed_slug),
  });
  const r = await d.sendEmail({ to: [app.admin_email], subject: msg.subject, html: msg.html, text: msg.text });
  if (!r.ok) throw new Error(`The invite e-mail was not accepted (${r.error ?? "unknown"})`);
}

/** Runs (or continues) the setup of one approved school. */
export async function runSetup(applicationId: string, adminId: string | null, d: RunDeps): Promise<RunResult> {
  const p = d.platform;
  const started = d.now();
  const app = await p.getApplication(applicationId);
  if (!app) throw new Error("Application not found");
  const existing = await p.getJob(applicationId);
  if (existing?.status === "completed") {
    return { done: true, jobId: existing.id, status: "completed", completedSteps: existing.completed_steps, message: "Setup already completed." };
  }
  if (!["approved", "provision_failed", "provisioning"].includes(app.status)) {
    throw new Error(`Setup cannot run for an application in status '${app.status}'`);
  }
  const conn = await p.getConnection(applicationId);
  if (!conn) throw new Error("Save the database connection first (Connect database).");

  let job = existing;
  if (!job) job = await p.createJob(applicationId, adminId ?? "");
  if (!(await p.claim(job.id, d.owner))) {
    return { done: false, jobId: job.id, status: "busy", completedSteps: job.completed_steps, message: "Setup is already running. Try again in a minute." };
  }

  const secrets = [conn.service_role_key, conn.db_url];
  try {
    secrets.push(decodeURIComponent(new URL(conn.db_url).password));
  } catch { /* shape is validated at save time */ }

  const done = new Set<string>(job.completed_steps ?? []);
  let step = STEPS[0] as string;
  const mark = async (s: string, extra: Record<string, unknown> = {}) => {
    done.add(s);
    await p.updateJob(job!.id, { current_step: s, completed_steps: [...done], heartbeat_at: new Date().toISOString(), ...extra });
  };

  try {
    await p.updateJob(job.id, { status: "running", hosting_mode: "byo_verified", heartbeat_at: new Date().toISOString(), error_message: null, supabase_project_ref: conn.project_ref });
    if (app.status !== "provisioning") await p.updateApplication(app.id, { status: "provisioning" });

    // 1: the school's project answers and the service key works
    step = STEPS[0];
    const health = await d.fetchImpl(`${conn.supabase_url.replace(/\/$/, "")}/auth/v1/admin/users?per_page=1`, { headers: authHeaders(conn.service_role_key) });
    if (!health.ok) throw new Error(`The school's project did not accept the service-role key (${health.status})`);
    if (!done.has(step)) {
      await p.log(job.id, step, "info", `Connected to the school's own Supabase project '${conn.project_ref}' (nothing is created)`);
      await mark(step);
    }
    // 2: skipped for a school-owned project
    if (!done.has(STEPS[1])) {
      await p.log(job.id, STEPS[1], "info", "Skipped: the school's own project is already running");
      await mark(STEPS[1]);
    }

    // 3: keep the keys in Vault for the rest of the platform; save ids on a draft organization at once
    step = STEPS[2];
    let org = await p.getOrg(app.proposed_slug);
    let serviceVault = org?.vault_service_key_id ?? null;
    let dbVault = org?.vault_db_pass_id ?? null;
    if (!serviceVault || !dbVault) {
      if (!serviceVault) serviceVault = await p.createVault(`tenant_${app.proposed_slug}_service_role`, conn.service_role_key, `Supabase service_role key for ${app.name}`);
      if (!dbVault) dbVault = await p.createVault(`tenant_${app.proposed_slug}_db_pass`, secrets[secrets.length - 1] || conn.db_url, `Postgres pooler password for ${app.name}`);
      org = await p.upsertOrg({
        name: app.name, slug: app.proposed_slug, email: app.admin_email, hosting_mode: "byo_verified",
        supabase_project_id: conn.project_ref, vault_service_key_id: serviceVault, vault_db_pass_id: dbVault,
        supabase_service_key: null, status: "pending",
      });
    }
    if (!done.has(step)) {
      await p.log(job.id, step, "info", "Keys secured in the platform Vault (nothing stored in plain text)");
      await mark(step);
    }

    // 4: migrations, resumable per migration
    step = STEPS[3];
    if (!done.has(step)) {
      const res = await d.tenant.migrate(conn, started + d.budgetMs);
      if (res.applied.length) await p.log(job.id, step, "info", `Applied ${res.applied.length} migration(s): ${res.applied.join(", ")}`);
      if (res.remaining > 0) {
        await p.updateJob(job.id, { status: "running", heartbeat_at: new Date().toISOString() });
        await p.log(job.id, step, "info", `${res.remaining} migration(s) left; press Continue setup`);
        await p.release(job.id);
        return { done: false, jobId: job.id, status: "continue", completedSteps: [...done], message: `${res.remaining} migration(s) left. Press Continue setup.` };
      }
      await mark(step);
    }

    // 5: seed from the institution type
    step = STEPS[4];
    if (!done.has(step)) {
      const template = await p.getTemplate(app.template_id ?? null);
      await d.tenant.seed(conn, buildTenantSeedQueries(app, template));
      await p.log(job.id, step, "info", `Seeded institutional configuration (${app.country_code}, ${app.currency_code}, ${app.timezone})`);
      await mark(step);
    }

    // 6: school administrator (no password: they set one from the invite link)
    step = STEPS[5];
    if (!done.has(step)) {
      const uid = await ensureAdminUser(conn, app, d.fetchImpl);
      await d.tenant.upsertAdminRow(conn, { uid, email: app.admin_email.toLowerCase(), name: app.admin_name });
      await p.log(job.id, step, "info", `School administrator account ready for ${app.admin_email}`);
      await mark(step);
    }

    // 7: activate
    step = STEPS[6];
    let orgId = org?.id ?? job.org_id ?? "";
    if (!done.has(step)) {
      const template = (await p.getTemplate(app.template_id ?? null)) as { default_features?: string[] } | null;
      const finalOrg = await p.upsertOrg({
        name: app.name, slug: app.proposed_slug, email: app.admin_email, phone: app.phone, country: app.country,
        country_code: app.country_code, state: app.region_state, currency_code: app.currency_code,
        currency_minor_units: app.currency_minor_units, locale: app.locale, timezone: app.timezone,
        default_language: app.default_language, date_format: app.date_format, category_id: app.category_id,
        enabled_stages: app.selected_stages, hosting_mode: "byo_verified", supabase_url: conn.supabase_url,
        supabase_anon_key: conn.anon_key, supabase_project_id: conn.project_ref, vault_service_key_id: serviceVault,
        vault_db_pass_id: dbVault, supabase_service_key: null, schema_version: SCHEMA_VERSION,
        admin_name: app.admin_name, admin_email: app.admin_email, status: "approved", approved_at: new Date().toISOString(),
      });
      orgId = finalOrg.id;
      await p.syncFeatures(orgId, template?.default_features ?? []);
      await p.updateApplication(app.id, { org_id: orgId, status: "provisioned" });
      await p.updateApplication(app.id, { status: "active" });
      await p.recordHealth(orgId, SCHEMA_VERSION);
      await mark(step, { org_id: orgId, status: "completed", completed_at: new Date().toISOString(), error_message: null });
      await p.log(job.id, step, "info", `Portal activated at https://${app.proposed_slug}.${d.portalDomain}`);
      await p.audit(adminId, orgId, "PORTAL_PROVISIONED_AND_ACTIVATED", { application_id: app.id, job_id: job.id, project_ref: conn.project_ref, schema_version: SCHEMA_VERSION });
    }

    // 8: invite e-mail. A failure does not undo the setup: "Resend invite link" recovers it.
    step = STEPS[7];
    if (!done.has(step)) {
      try {
        await sendInvite(app, conn, d, secrets);
        await mark(step, { credentials_status: "sent", credentials_sent_at: new Date().toISOString(), credentials_error: null });
        await p.log(job.id, step, "info", `Set-password invite e-mailed to ${app.admin_email}`);
      } catch (e) {
        const safe = redact(e instanceof Error ? e.message : String(e), secrets);
        await p.updateJob(job.id, { credentials_status: "failed", credentials_error: safe });
        await p.log(job.id, step, "error", `Invite e-mail failed (the school is set up; use Resend invite link): ${safe}`);
      }
    }
    await p.release(job.id);
    return { done: true, jobId: job.id, status: "completed", completedSteps: [...done], message: "Setup completed." };
  } catch (e) {
    const safe = redact(e instanceof Error ? e.message : String(e), secrets);
    await p.updateJob(job.id, { status: "failed", current_step: step, completed_steps: [...done], error_message: safe, heartbeat_at: new Date().toISOString() }).catch(() => undefined);
    await p.updateApplication(app.id, { status: "provision_failed" }).catch(() => undefined);
    await p.log(job.id, step, "error", `Setup stopped at ${step}: ${safe}`).catch(() => undefined);
    await p.release(job.id).catch(() => undefined);
    throw new Error(safe);
  }
}

const RESEND_COOLDOWN_MS = 60_000;

/** New single-use set-password link for an already set-up school (the previous link stops working). */
export async function resendInvite(applicationId: string, adminId: string | null, d: RunDeps): Promise<void> {
  const p = d.platform;
  const app = await p.getApplication(applicationId);
  if (!app || !["active", "provisioned"].includes(app.status)) throw new Error("An invite can only be resent for a school that is set up.");
  const job = await p.getJob(applicationId);
  if (!job || job.status !== "completed") throw new Error("Setup has not completed for this school yet.");
  const last = job.credentials_sent_at ? Date.parse(job.credentials_sent_at) : 0;
  if (Number.isFinite(last) && d.now() - last < RESEND_COOLDOWN_MS) throw new Error("An invite was sent a moment ago. Wait a minute before resending.");
  const conn = await p.getConnection(applicationId);
  if (!conn) throw new Error("No saved database connection for this school.");
  const secrets = [conn.service_role_key, conn.db_url];
  try {
    await sendInvite(app, conn, d, secrets);
    await p.updateJob(job.id, { credentials_status: "sent", credentials_sent_at: new Date().toISOString(), credentials_error: null });
    await p.log(job.id, STEPS[7], "info", `New invite link e-mailed to ${app.admin_email}`);
    await p.audit(adminId, job.org_id, "ADMIN_INVITE_REISSUED", { application_id: applicationId, job_id: job.id });
  } catch (e) {
    const safe = redact(e instanceof Error ? e.message : String(e), secrets);
    await p.updateJob(job.id, { credentials_status: "failed", credentials_error: safe }).catch(() => undefined);
    throw new Error(safe);
  }
}
