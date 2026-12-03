/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { signWorkerRequest, verifyWorkerSignature, HmacAuthError } from "../src/security/hmac.js";
import {
  buildSupavisorConfig,
  runTransactionalTenantMigrations,
} from "../src/adapters/postgresRunner.js";
import { loadCanonicalTenantMigrations, TENANT_MIGRATION_FILES, TENANT_SCHEMA_VERSION } from "../src/sql/tenantBaselineMigrations.js";
import { runProvisioningPipeline } from "../src/services/provisionPipeline.js";
import { createWorkerHttpHandler } from "../src/server.js";
import type {
  ApplicationDetail,
  AuthAdminAdapter,
  EmailSenderAdapter,
  ManagedProjectInfo,
  ManagementApiAdapter,
  PgClientAdapter,
  PlatformDataPlane,
  PostgresConnectConfig,
  ProvisioningJobDetail,
  TemplateSeedData,
  VaultAdapter,
} from "../src/types.js";

function createTestHarness() {
  const apps = new Map<string, ApplicationDetail>();
  const jobs = new Map<string, ProvisioningJobDetail>();
  const orgsBySlug = new Map<string, Record<string, unknown>>();
  const vaultSecrets = new Map<string, { name: string; value: string }>();
  const logs: Array<{ job_id: string; step_name: string; level: string; message: string }> = [];
  const audits: Array<{ action: string; details: string }> = [];
  const healthChecks: Array<{ org_id: string; status: string }> = [];
  const orgFeatures = new Map<string, string[]>();
  const emailsSent: Array<{ toEmail: string; inviteLink: string | null }> = [];

  // Mock Supabase Management cloud state + call counters
  const cloudProjects = new Map<string, ManagedProjectInfo>();
  let createProjectCalls = 0;

  // Mock Postgres databases per projectRef
  const pgStores = new Map<
    string,
    {
      schemaMigrations: Map<string, { version: string; description: string; checksum: string }>;
      orgSettings: Array<Record<string, unknown>>;
      adminUsers: Array<Record<string, unknown>>;
      gradingSystem: Array<Record<string, unknown>>;
      sessions: number;
      semesters: number;
      configsSeen: PostgresConnectConfig[];
      failNextMigration?: boolean;
      simulateDowngradedTls?: boolean;
    }
  >();

  function getOrInitPgStore(ref: string) {
    let st = pgStores.get(ref);
    if (!st) {
      st = {
        schemaMigrations: new Map(),
        orgSettings: [],
        adminUsers: [],
        gradingSystem: [],
        sessions: 0,
        semesters: 0,
        configsSeen: [],
      };
      pgStores.set(ref, st);
    }
    return st;
  }

  const pgClientFactory = (config: PostgresConnectConfig): PgClientAdapter => {
    const ref = config.user.startsWith("postgres.")
      ? config.user.slice("postgres.".length)
      : "byo";
    const store = getOrInitPgStore(ref);
    store.configsSeen.push(config);

    return {
      async connect() {},
      async query<Row = Record<string, unknown>>(sql: string, params: unknown[] = []) {
        const s = sql.trim();
        if (s.includes("ssl_is_used()")) {
          return { rows: [{ ssl_used: !store.simulateDowngradedTls } as unknown as Row] };
        }
        if (s.includes("SELECT version, checksum FROM public.schema_migrations")) {
          const v = String(params[0]);
          const row = store.schemaMigrations.get(v);
          return { rows: row ? ([row] as unknown as Row[]) : [] };
        }
        if (s.includes("INSERT INTO public.schema_migrations") && params.length >= 3) {
          if (store.failNextMigration) {
            store.failNextMigration = false;
            throw new Error("Simulated Postgres connection drop mid-migration");
          }
          const [version, description, checksum] = params as [string, string, string];
          store.schemaMigrations.set(version, { version, description, checksum });
          return { rows: [] };
        }
        if (s.includes("INSERT INTO public.org_settings")) {
          store.orgSettings.push({ school_name: params[0], school_email: params[3] });
          return { rows: [] };
        }
        if (s.includes("INSERT INTO public.academic_sessions")) {
          store.sessions++;
          return { rows: [] };
        }
        if (s.includes("INSERT INTO public.semesters")) {
          store.semesters++;
          return { rows: [] };
        }
        if (s.includes("INSERT INTO public.grading_system")) {
          store.gradingSystem.push({ grade: params[0], gp: params[3] });
          return { rows: [] };
        }
        if (s.includes("INSERT INTO public.admin_users")) {
          store.adminUsers.push({
            supabase_uid: params[0],
            email: params[1],
            full_name: params[2],
            role: "super_admin",
          });
          return { rows: [] };
        }
        return { rows: [] };
      },
      async end() {},
    };
  };

  const templates = new Map<string, TemplateSeedData>([
    [
      "tpl-ng-k12",
      {
        id: "tpl-ng-k12",
        key: "ng-k12-multilevel",
        name: "Combined K12",
        default_currency: "NGN",
        currency_minor_units: 2,
        default_locale: "en-NG",
        default_timezone: "Africa/Lagos",
        default_language: "en",
        date_format: "DD/MM/YYYY",
        grading_seed: [
          { grade: "A1", min: 75, max: 100, gp: 5.0, remark: "Excellent" },
          { grade: "F9", min: 0, max: 39, gp: 0.0, remark: "Fail" },
        ],
        periods_seed: [
          { name: "First Term", order: 1 },
          { name: "Second Term", order: 2 },
          { name: "Third Term", order: 3 },
        ],
        default_features: ["results", "essa_fee_payment", "semester_reg", "parent_portal"],
      },
    ],
  ]);

  const platform: PlatformDataPlane = {
    async getJob(id) {
      const j = jobs.get(id);
      return j ? { ...j, completed_steps: [...j.completed_steps] } : null;
    },
    async getApplication(id) {
      return apps.get(id) ?? null;
    },
    async getTemplate(id) {
      return id ? templates.get(id) ?? null : null;
    },
    async getOrganizationBySlug(slug) {
      const row = orgsBySlug.get(slug);
      if (!row) return null;
      return {
        id: String(row.id),
        vault_db_pass_id: (row.vault_db_pass_id as string | null) ?? null,
        vault_service_key_id: (row.vault_service_key_id as string | null) ?? null,
      };
    },
    async updateJob(id, patch) {
      const existing = jobs.get(id);
      if (existing) {
        jobs.set(id, { ...existing, ...patch });
      }
    },
    async updateApplication(id, patch) {
      const existing = apps.get(id);
      if (existing) {
        apps.set(id, { ...existing, ...patch } as ApplicationDetail);
      }
    },
    async upsertOrganization(payload) {
      const slug = String(payload.slug);
      const existing = orgsBySlug.get(slug) ?? { id: `org-${orgsBySlug.size + 1}` };
      const merged = { ...existing, ...payload };
      orgsBySlug.set(slug, merged);
      return { id: String(merged.id) };
    },
    async syncOrgFeatures(orgId, featureKeys) {
      orgFeatures.set(orgId, featureKeys);
    },
    async appendLog(input) {
      logs.push(input);
    },
    async recordHealthCheck(input) {
      healthChecks.push({ org_id: input.org_id, status: input.status });
    },
    async writeAuditLog(input) {
      audits.push({ action: input.action, details: input.details });
    },
  };

  const vault: VaultAdapter = {
    async createSecret(name, value) {
      const id = `vault-${vaultSecrets.size + 1}`;
      vaultSecrets.set(id, { name, value });
      return id;
    },
    async readSecret(id) {
      const entry = vaultSecrets.get(id);
      if (!entry) throw new Error(`Vault secret ${id} missing`);
      return entry.value;
    },
  };

  const managementApi: ManagementApiAdapter = {
    async findProjectByName(name) {
      for (const p of cloudProjects.values()) {
        if (p.name === name) return p;
      }
      return null;
    },
    async getProject(ref) {
      const p = cloudProjects.get(ref);
      if (!p) throw new Error(`Cloud project ${ref} not found`);
      return p;
    },
    async createProject(input) {
      createProjectCalls++;
      const ref = `suparef${createProjectCalls.toString().padStart(5, "0")}`;
      const created: ManagedProjectInfo = {
        id: ref,
        name: input.name,
        organization_id: input.organizationId,
        region: input.region,
        status: "ACTIVE_HEALTHY",
      };
      cloudProjects.set(ref, created);
      return created;
    },
    async getProjectApiKeys(ref) {
      return {
        anonKey: `anon-key-${ref}`,
        serviceRoleKey: `super-secret-service-role-${ref}`,
      };
    },
    async verifyExternalSupabaseReachable() {},
  };

  const authAdmin: AuthAdminAdapter = {
    async ensureTenantSuperAdmin(input) {
      return {
        uid: `auth-${input.email}`,
        inviteLink: `${input.redirectTo}?token=invite-123`,
        createdNewAuthUser: true,
      };
    },
  };

  const emailSender: EmailSenderAdapter = {
    async sendAdminOnboardingInvite(input) {
      emailsSent.push({ toEmail: input.toEmail, inviteLink: input.inviteLink });
    },
  };

  return {
    apps,
    jobs,
    orgsBySlug,
    vaultSecrets,
    logs,
    audits,
    healthChecks,
    orgFeatures,
    emailsSent,
    cloudProjects,
    getCreateProjectCalls: () => createProjectCalls,
    pgStores,
    getOrInitPgStore,
    pgClientFactory,
    pipelineDeps: {
      platform,
      vault,
      managementApi,
      authAdmin,
      emailSender,
      supabaseOrgId: "org-test-uuid",
      defaultRegion: "eu-west-1",
      portalDomain: "gmis.app",
      pgClientFactory,
      readyPollIntervalMs: 1,
      readyTimeoutMs: 1000,
    },
  };
}

test("AC-1.2: HMAC worker verification rejects missing, tampered, and expired signatures (401)", async () => {
  const secret = "hmac-worker-secret-for-test";
  const body = JSON.stringify({ job_id: "job-1", exp: Math.floor(Date.now() / 1000) + 120 });
  const nowSec = Math.floor(Date.now() / 1000);
  const validSig = signWorkerRequest(secret, nowSec, body);

  verifyWorkerSignature({
    rawBody: body,
    timestampHeader: String(nowSec),
    signatureHeader: validSig,
    signingSecret: secret,
  });

  assert.throws(
    () =>
      verifyWorkerSignature({
        rawBody: body,
        timestampHeader: String(nowSec),
        signatureHeader: "sha256=" + "0".repeat(64),
        signingSecret: secret,
      }),
    (err: unknown) => err instanceof HmacAuthError && err.statusCode === 401,
  );

  assert.throws(
    () =>
      verifyWorkerSignature({
        rawBody: body,
        timestampHeader: String(nowSec - 300), // expired > 120s window
        signatureHeader: signWorkerRequest(secret, nowSec - 300, body),
        signingSecret: secret,
      }),
    (err: unknown) => err instanceof HmacAuthError && err.statusCode === 401,
  );
});

test("AC-1.3 TLS Gate: Rejects downgraded Postgres TLS sessions and detects SHA-256 checksum drift", async () => {
  const h = createTestHarness();
  const store = h.getOrInitPgStore("tlstest01");
  store.simulateDowngradedTls = true;

  const cfg = buildSupavisorConfig({
    projectRef: "tlstest01",
    region: "eu-west-1",
    dbPassword: "dbpass-strong-secret",
  });
  assert.equal(cfg.port, 5432);
  assert.equal(cfg.ssl.rejectUnauthorized, true);

  await assert.rejects(
    runTransactionalTenantMigrations({
      config: cfg,
      migrations: [{ version: "0001_init", description: "Init", sql: "SELECT 1;" }],
      pgClientFactory: h.pgClientFactory,
    }),
    /ssl_is_used\(\) returned false/,
  );

  // Enable TLS and confirm checksum drift rejection on modified SQL
  store.simulateDowngradedTls = false;
  await runTransactionalTenantMigrations({
    config: cfg,
    migrations: [{ version: "0001_init", description: "Init", sql: "SELECT 1;" }],
    pgClientFactory: h.pgClientFactory,
  });

  await assert.rejects(
    runTransactionalTenantMigrations({
      config: cfg,
      migrations: [{ version: "0001_init", description: "Init", sql: "SELECT 2;" }],
      pgClientFactory: h.pgClientFactory,
    }),
    /checksum drift/i,
  );
});

test("AC-1.3 Interrupted Provisioning & Retry: Aborts cleanly after project creation, retries via Vault & project adoption with ZERO duplicates", async () => {
  const h = createTestHarness();
  const appId = "app-k12-multi";
  const jobId = "job-k12-multi";

  h.apps.set(appId, {
    id: appId,
    org_id: null,
    name: "St. Jude Combined Schools",
    proposed_slug: "stjude-k12",
    category_id: "cat-combined",
    selected_stages: ["nursery", "primary", "junior_secondary", "senior_secondary"],
    template_id: "tpl-ng-k12",
    hosting_mode: "managed_create",
    country_code: "NG",
    country: "Nigeria",
    region_state: "Lagos",
    currency_code: "NGN",
    currency_minor_units: 2,
    locale: "en-NG",
    timezone: "Africa/Lagos",
    default_language: "en",
    date_format: "DD/MM/YYYY",
    address: "12 Marina Rd",
    phone: "+2348011112222",
    website: "https://stjude.edu.ng",
    admin_name: "Grace Okonkwo",
    admin_email: "grace@stjude.edu.ng",
    admin_phone: "+2348011112222",
    byo_supabase_url: null,
    byo_supabase_anon_key: null,
    byo_vault_service_key_id: null,
    byo_vault_db_pass_id: null,
    status: "provisioning",
  });

  h.jobs.set(jobId, {
    id: jobId,
    application_id: appId,
    org_id: null,
    idempotency_key: `prov:${appId}`,
    hosting_mode: "managed_create",
    status: "queued",
    current_step: null,
    completed_steps: [],
    supabase_project_ref: null,
    external_request_id: null,
    attempt_count: 1,
    heartbeat_at: new Date().toISOString(),
    error_message: null,
    triggered_by: "adm-1",
  });

  // First attempt: crash unexpectedly right BEFORE STEP_4_TLS_MIGRATE (project already created in cloud!)
  await assert.rejects(
    runProvisioningPipeline(jobId, {
      ...h.pipelineDeps,
      onBeforeStep: async (step) => {
        if (step === "STEP_4_TLS_MIGRATE") {
          throw new Error("Worker SIGTERM abort simulated");
        }
      },
    }),
    /SIGTERM abort/,
  );

  assert.equal(h.getCreateProjectCalls(), 1);
  assert.equal(h.apps.get(appId)?.status, "provision_failed");
  const failedJob = h.jobs.get(jobId)!;
  assert.equal(failedJob.status, "failed");
  assert.equal(failedJob.supabase_project_ref, "suparef00001");

  // Retry provisioning after `provision_failed`
  const outcome = await runProvisioningPipeline(jobId, h.pipelineDeps);

  // CRITICAL ASSERTION: Zero duplicate Supabase projects created!
  assert.equal(h.getCreateProjectCalls(), 1);
  assert.equal(outcome.projectRef, "suparef00001");
  assert.equal(outcome.createdNewProject, false);
  assert.equal(h.apps.get(appId)?.status, "active");
  assert.equal(h.jobs.get(jobId)?.status, "completed");

  const finalOrg = h.orgsBySlug.get("stjude-k12")!;
  assert.equal(finalOrg.status, "approved");
  assert.equal(finalOrg.supabase_service_key, null);
  assert.ok(finalOrg.vault_service_key_id);
  assert.ok(finalOrg.vault_db_pass_id);
  assert.deepEqual(finalOrg.enabled_stages, ["nursery", "primary", "junior_secondary", "senior_secondary"]);

  // Confirm onboarding invite email was sent and super_admin row exists in tenant DB
  assert.equal(h.emailsSent.length, 1);
  assert.equal(h.emailsSent[0].toEmail, "grace@stjude.edu.ng");
  const pgData = h.pgStores.get("suparef00001")!;
  assert.equal(pgData.adminUsers.length, 1);
  assert.equal(pgData.semesters, 3); // 3 Nigerian school terms seeded
  assert.equal(pgData.gradingSystem.length, 2);
});

test("AC-1.4 BYO & Secret Isolation: Executes identical schema_migrations on byo_verified and redacts secrets in logs", async () => {
  const h = createTestHarness();
  const dbPassId = await h.pipelineDeps.vault.createSecret("byo_db_pass", "ultra-secret-byo-pass", "BYO DB pass");
  const svcKeyId = await h.pipelineDeps.vault.createSecret("byo_svc_key", "ultra-secret-byo-service-key", "BYO svc");

  const appId = "app-bj-byo";
  const jobId = "job-bj-byo";
  h.apps.set(appId, {
    id: appId,
    org_id: null,
    name: "Lycée d'Excellence Porto-Novo",
    proposed_slug: "porto-novo-byo",
    category_id: "cat-combined",
    selected_stages: ["primaire", "college", "lycee"],
    template_id: null,
    hosting_mode: "byo_verified",
    country_code: "BJ",
    country: "Benin",
    region_state: "Ouémé",
    currency_code: "XOF",
    currency_minor_units: 0,
    locale: "fr-BJ",
    timezone: "Africa/Porto-Novo",
    default_language: "fr",
    date_format: "DD/MM/YYYY",
    address: "Avenue Jean-Paul II",
    phone: "+22997001122",
    website: null,
    admin_name: "Kofi Mensah",
    admin_email: "kofi@lyceepn.bj",
    admin_phone: null,
    byo_supabase_url: "https://custombyoref99.supabase.co",
    byo_supabase_anon_key: "byo-anon-key-public",
    byo_vault_service_key_id: svcKeyId,
    byo_vault_db_pass_id: dbPassId,
    status: "provisioning",
  });

  h.jobs.set(jobId, {
    id: jobId,
    application_id: appId,
    org_id: null,
    idempotency_key: `prov:${appId}`,
    hosting_mode: "byo_verified",
    status: "queued",
    current_step: null,
    completed_steps: [],
    supabase_project_ref: null,
    external_request_id: null,
    attempt_count: 1,
    heartbeat_at: new Date().toISOString(),
    error_message: null,
    triggered_by: "adm-1",
  });

  const outcome = await runProvisioningPipeline(jobId, h.pipelineDeps);
  assert.equal(outcome.projectRef, "custombyoref99");
  assert.equal(h.getCreateProjectCalls(), 0); // zero managed projects created
  const pgData = h.pgStores.get("custombyoref99")!;
  assert.ok(pgData.schemaMigrations.size >= 1);
  assert.equal(pgData.configsSeen[0].ssl.rejectUnauthorized, true);

  // Verify no logs ever leak Vault passwords or service role secrets
  for (const entry of h.logs) {
    assert.ok(!entry.message.includes("ultra-secret-byo-pass"));
    assert.ok(!entry.message.includes("ultra-secret-byo-service-key"));
  }
});

test("Tenant migration parity: worker loads every registered migration in strictly increasing order", async () => {
  const migrations = loadCanonicalTenantMigrations();
  assert.deepEqual(migrations.map((m) => m.version), TENANT_MIGRATION_FILES.map((m) => m.version));
  assert.equal(migrations[0].version, "0000_tenant_canonical_baseline");
  assert.equal(migrations[migrations.length - 1].version, TENANT_SCHEMA_VERSION);
  const nums = migrations.map((m) => Number(m.version.slice(0, 4)));
  for (let i = 1; i < nums.length; i++) assert.ok(nums[i] > nums[i - 1], `migration order: ${migrations[i].version}`);
  for (const m of migrations) {
    assert.ok(m.sql.length > 100, `${m.version} must have SQL`);
    assert.ok(m.version === "0000_tenant_canonical_baseline" || m.sql.includes(m.version.slice(0, 4)),
      `${m.version} file header should mention its number`);
  }
  const byVersion = Object.fromEntries(migrations.map((m) => [m.version, m.sql]));
  for (const hardening of ["enforce_rate_limit", "cast_election_vote", "resolve_attendance_code", "is_own_active_student", "can_write_avatar_object"]) {
    assert.ok(byVersion["0004_tenant_security_hardening"].includes(hardening), `0004 must define ${hardening}`);
  }
  for (const fn of ["grading_scales", "submit_assessment_scores", "grade_for_score", "award_classes", "seed_grading_preset"]) {
    assert.ok(byVersion["0007_tenant_grading_engine"].includes(fn), `0007 must define ${fn}`);
  }
  for (const fn of ["assign_student_enrollment", "is_active_admin", "current_lecturer_id", "next_level_id"]) {
    assert.ok(byVersion["0006_tenant_phase2_completion"].includes(fn), `0006 must define ${fn}`);
  }

  const combined = migrations.map((m) => m.sql).join("\n");
  for (const requiredObject of [
    "payment_gateway_secrets",
    "payment_verification_logs",
    "org_settings_public",
    "payment_gateways_public",
    "claim_institution_account",
    "record_qr_attendance",
    "initiate_student_payment",
    "register_student",
    "lookup_student_by_matric",
    "is_own_student",
    "is_ward_student",
    "lecturer_teaches_student",
    "schema_migrations",
    "education_stages",
    "academic_levels",
    "academic_divisions",
    "academic_programmes",
    "programme_curricula",
    "class_sections",
    "uq_class_sections_cohort",
    "student_enrollments",
    "teaching_allocations",
    "instantiate_academic_template",
    "bulk_assign_cohort_units",
  ]) {
    assert.ok(combined.includes(requiredObject), `Missing canonical object: ${requiredObject}`);
  }
});

test("Worker HTTP server enforces HMAC on POST /jobs/provision and serves GET /health", async () => {
  const h = createTestHarness();
  const secret = "http-worker-signing-secret";
  const server = createServer((req, res) => {
    void createWorkerHttpHandler({
      signingSecret: secret,
      pipelineDeps: h.pipelineDeps,
      runInBackground: false,
    })(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);

    const unsignedRes = await fetch(`${baseUrl}/jobs/provision`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ job_id: "x" }),
    });
    assert.equal(unsignedRes.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
