/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import test from "node:test";
import assert from "node:assert/strict";
import { MIGRATIONS } from "./bundle.generated.ts";
import { redact, resendInvite, runSetup, type App, type Connection, type Job, type Platform, type RunDeps, type Tenant } from "./run.ts";

const SVC = "SERVICE-ROLE-KEY-NEVER-LEAK";
const PW = "Db-Pass-NEVER-LEAK";
const conn: Connection = {
  supabase_url: "https://abcdefghij1234567890.supabase.co",
  project_ref: "abcdefghij1234567890",
  anon_key: "anon-public-key-value-0001",
  service_role_key: SVC,
  db_url: `postgresql://postgres.abcdefghij1234567890:${PW}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`,
};

function harness(opts: { migrationsPerCall?: number; emailOk?: boolean } = {}) {
  const app: App = {
    id: "app-1", name: "Test Academy", proposed_slug: "test-academy", admin_email: "Ada@Academy.test", admin_name: "Ada",
    status: "approved", country_code: "NG", currency_code: "NGN", currency_minor_units: 2, timezone: "Africa/Lagos",
    locale: "en-NG", default_language: "en", date_format: "DD/MM/YYYY", selected_stages: ["primary"], template_id: null,
    country: "Nigeria", category_id: "cat",
  };
  let job: Job | null = null;
  const logs: string[] = [];
  const audits: string[] = [];
  const orgs = new Map<string, Record<string, unknown>>();
  const vault: string[] = [];
  const state = { migrated: 0, seeded: 0, adminRows: 0, emails: [] as Array<{ to: string[]; html: string; text: string }>, claimOk: true, links: 0, emailOk: opts.emailOk ?? true };
  const jobPatches: Array<Record<string, unknown>> = [];

  const platform: Platform = {
    getApplication: async () => app,
    getTemplate: async () => null,
    getConnection: async () => conn,
    getJob: async () => job,
    createJob: async () => (job = { id: "job-1", status: "queued", completed_steps: [], org_id: null }),
    updateJob: async (_id, patch) => {
      jobPatches.push(patch);
      job = { ...job!, ...(patch as Partial<Job>) };
    },
    claim: async () => state.claimOk,
    release: async () => undefined,
    log: async (_j, step, level, m) => void logs.push(`${level} ${step} ${m}`),
    audit: async (_a, _o, action) => void audits.push(action),
    getOrg: async (slug) => {
      const o = orgs.get(slug);
      return o ? { id: String(o.id), vault_db_pass_id: (o.vault_db_pass_id as string) ?? null, vault_service_key_id: (o.vault_service_key_id as string) ?? null } : null;
    },
    upsertOrg: async (p) => {
      const slug = String(p.slug);
      const m = { id: "org-1", ...(orgs.get(slug) ?? {}), ...p };
      orgs.set(slug, m);
      return { id: "org-1" };
    },
    createVault: async (name) => {
      if (vault.includes(name)) throw new Error("duplicate vault name");
      vault.push(name);
      return `vault-${vault.length}`;
    },
    syncFeatures: async () => undefined,
    recordHealth: async () => undefined,
    updateApplication: async (_id, patch) => void Object.assign(app, patch),
    logoUrl: async () => "https://cdn.example/logo.png",
  };

  const per = opts.migrationsPerCall ?? 999;
  const tenant: Tenant = {
    migrate: async () => {
      const todo = MIGRATIONS.length - state.migrated;
      const n = Math.min(todo, per);
      state.migrated += n;
      return { applied: MIGRATIONS.slice(state.migrated - n, state.migrated).map((m) => m.version), remaining: MIGRATIONS.length - state.migrated };
    },
    seed: async () => void state.seeded++,
    upsertAdminRow: async () => void state.adminRows++,
  };

  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const u = String(input);
    if (u.includes("/auth/v1/generate_link") || u.includes("/auth/v1/admin/generate_link")) {
      state.links++;
      return new Response(JSON.stringify({ action_link: `https://abcdefghij1234567890.supabase.co/auth/v1/verify?token=LINK-SECRET-${state.links}` }), { status: 200 });
    }
    if (u.includes("/auth/v1/admin/users") && init?.method === "POST") return new Response(JSON.stringify({ id: "uid-1" }), { status: 200 });
    if (u.includes("/auth/v1/admin/users")) return new Response(JSON.stringify({ users: [] }), { status: 200 });
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;

  const deps: RunDeps = {
    platform, tenant, fetchImpl, now: Date.now, budgetMs: 100000, portalDomain: "gmis.app", owner: "t",
    sendEmail: async (m) => {
      if (!state.emailOk) return { ok: false, error: "resend_403" };
      state.emails.push(m);
      return { ok: true };
    },
  };
  return { app, deps, logs, audits, orgs, state, getJob: () => job, jobPatches };
}

test("full setup runs all 8 steps once, activates the school and e-mails the invite (no secrets stored)", async () => {
  const h = harness();
  const r = await runSetup("app-1", null, h.deps);
  assert.equal(r.done, true);
  assert.equal(h.getJob()!.status, "completed");
  assert.equal(h.getJob()!.completed_steps.length, 8);
  assert.equal(h.app.status, "active");
  assert.equal(h.state.migrated, MIGRATIONS.length);
  assert.equal(h.state.seeded, 1);
  assert.equal(h.state.adminRows, 1);
  assert.equal(h.state.emails.length, 1);
  assert.deepEqual(h.state.emails[0].to, ["Ada@Academy.test"]);
  assert.ok(h.state.emails[0].html.includes("Test Academy") && h.state.emails[0].html.includes("cdn.example/logo.png"));
  assert.ok(h.state.emails[0].text.includes("LINK-SECRET-"));
  const stored = JSON.stringify([h.logs, h.audits, h.jobPatches, [...h.orgs.values()]]);
  for (const s of [SVC, PW, "LINK-SECRET"]) assert.ok(!stored.includes(s), `leaked ${s}`);
  assert.equal(h.orgs.get("test-academy")!.supabase_service_key, null);
});

test("a slow school database continues across calls, never repeating finished steps", async () => {
  const h = harness({ migrationsPerCall: 5 });
  let r = await runSetup("app-1", null, h.deps);
  assert.equal(r.status, "continue");
  assert.equal(r.done, false);
  assert.equal(h.state.seeded, 0);
  r = await runSetup("app-1", null, h.deps);
  assert.equal(r.status, "continue");
  r = await runSetup("app-1", null, h.deps);
  assert.equal(r.status, "completed");
  assert.equal(h.state.seeded, 1);
  assert.equal(h.state.emails.length, 1);
});

test("re-running a finished setup is a no-op", async () => {
  const h = harness();
  await runSetup("app-1", null, h.deps);
  const r = await runSetup("app-1", null, h.deps);
  assert.equal(r.done, true);
  assert.equal(h.state.emails.length, 1);
  assert.equal(h.state.seeded, 1);
});

test("a second caller while the lease is held does nothing", async () => {
  const h = harness();
  h.state.claimOk = false;
  const r = await runSetup("app-1", null, h.deps);
  assert.equal(r.status, "busy");
  assert.equal(h.state.migrated, 0);
});

test("a failing step marks the job failed with a redacted message, and a retry resumes", async () => {
  const h = harness();
  const real = h.deps.tenant.seed;
  let fail = true;
  h.deps.tenant.seed = async (c, q) => {
    if (fail) throw new Error(`connection to ${PW} refused`);
    return real(c, q);
  };
  await assert.rejects(runSetup("app-1", null, h.deps), (e: Error) => !e.message.includes(PW));
  assert.equal(h.getJob()!.status, "failed");
  assert.equal(h.app.status, "provision_failed");
  assert.ok(!JSON.stringify(h.jobPatches).includes(PW));
  fail = false;
  const r = await runSetup("app-1", null, h.deps);
  assert.equal(r.done, true);
  assert.equal(h.state.migrated, MIGRATIONS.length);
});

test("invite e-mail failure leaves the school set up; Resend invite link then sends a new link", async () => {
  const h = harness({ emailOk: false });
  const r = await runSetup("app-1", null, h.deps);
  assert.equal(r.done, true);
  assert.equal(h.app.status, "active");
  assert.equal(h.getJob()!.credentials_sent_at, undefined);
  assert.ok(h.jobPatches.some((p) => p.credentials_status === "failed"));
  h.state.emailOk = true;
  await resendInvite("app-1", "admin-1", h.deps);
  assert.equal(h.state.emails.length, 1);
  assert.ok(h.audits.includes("ADMIN_INVITE_REISSUED"));
  assert.ok(h.state.links >= 2);
  await assert.rejects(resendInvite("app-1", null, h.deps), /moment ago/);
});

test("resend is refused for a school that is not set up", async () => {
  const h = harness();
  await assert.rejects(resendInvite("app-1", null, h.deps), /set up/);
});

test("setup refuses wrong statuses and a missing connection", async () => {
  const h = harness();
  h.app.status = "submitted";
  await assert.rejects(runSetup("app-1", null, h.deps), /cannot run/);
  h.app.status = "approved";
  h.deps.platform.getConnection = async () => null;
  await assert.rejects(runSetup("app-1", null, h.deps), /Connect database/);
});

test("redact removes secrets and truncates", () => {
  assert.equal(redact("x SECRETVALUE y", ["SECRETVALUE"]), "x [REDACTED] y");
  assert.ok(redact("a".repeat(1000), []).length <= 400);
});
