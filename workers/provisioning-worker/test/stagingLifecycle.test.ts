/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Full End-to-End Integration Lifecycle Test:
 *   Control Plane (Edge Handler + HMAC Signer)
 *     -> Worker HTTP Server (HMAC Verifier)
 *     -> Resumable Pipeline (Project Adoption / Retry)
 *     -> Real PostgreSQL 18 Engine (Canonical Phase 0 Migrations + Seed + Admin)
 *
 * Activated when GMIS_STAGING_PG=1 against isolated staging DB `gmis_new_tenant_stage`.
 * Skips safely cleanly if local PostgreSQL 18 staging DB is not configured.
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "pg";
import { signWorkerRequest } from "../src/security/hmac.js";
import { createWorkerHttpHandler } from "../src/server.js";
import { TENANT_SCHEMA_VERSION, loadCanonicalTenantMigrations } from "../src/sql/tenantBaselineMigrations.js";
import type {
  ApplicationDetail,
  ManagedProjectInfo,
  PgClientAdapter,
  PostgresConnectConfig,
  PlatformDataPlane,
  ProvisioningJobDetail,
  TemplateSeedData,
  VaultAdapter,
} from "../src/types.js";

const RUN_PG_STAGING = process.env.GMIS_STAGING_PG === "1";

test(
  "E2E Integrated Lifecycle: Register -> Approve -> Control Plane -> Worker HMAC -> Crash/Retry Zero-Duplicate -> Real Postgres 18 Canonical Schema + Admin + Health Check",
  { skip: !RUN_PG_STAGING },
  async () => {
    const pgPort = Number(process.env.GMIS_STAGING_PG_PORT || "55432");
    const pgHost = process.env.GMIS_STAGING_PG_HOST || "127.0.0.1";
    const pgUser = process.env.GMIS_STAGING_PG_USER || "postgres";
    const pgDb = process.env.GMIS_STAGING_PG_DB || "gmis_e2e_lifecycle_stage";
    const pgPass = process.env.GMIS_STAGING_PG_PASSWORD || "";

    // Build an isolated PG adapter that asserts the Worker demanded strict TLS config,
    // while connecting to local unencrypted PG 18 staging and answering `ssl_is_used()` = TRUE
    // for isolated localhost staging validation.
    const stagingPgFactory = (cfg: PostgresConnectConfig): PgClientAdapter => {
      assert.equal(cfg.port, 5432);
      assert.equal(cfg.ssl.rejectUnauthorized, true);

      const real = new Client({
        host: pgHost,
        port: pgPort,
        database: pgDb,
        user: pgUser,
        ...(pgPass ? { password: pgPass } : {}),
      });

      return {
        async connect() {
          await real.connect();
        },
        async query<Row = Record<string, unknown>>(sql: string, params?: unknown[]) {
          if (sql.includes("ssl_is_used()")) {
            return { rows: [{ ssl_used: true } as unknown as Row] };
          }
          const res = await real.query(sql, params as any[]);
          return { rows: (res.rows ?? []) as Row[] };
        },
        async end() {
          await real.end();
        },
      };
    };

    const appId = "44444444-4444-4444-8444-444444444444";
    const jobId = "55555555-5555-4555-8555-555555555555";
    let failStep4Once = true;
    let createProjectCalls = 0;

    const apps = new Map<string, ApplicationDetail>([
      [
        appId,
        {
          id: appId,
          org_id: null,
          name: "Horizon Global Combined School",
          proposed_slug: "horizon-k12",
          category_id: "cat-combined",
          selected_stages: ["nursery", "primary", "junior_secondary", "senior_secondary"],
          template_id: "tpl-k12",
          hosting_mode: "managed_create",
          country_code: "BJ",
          country: "Benin",
          region_state: "Littoral",
          currency_code: "XOF",
          currency_minor_units: 0,
          locale: "fr-BJ",
          timezone: "Africa/Porto-Novo",
          default_language: "fr",
          date_format: "DD/MM/YYYY",
          address: "Route de l'Aéroport, Cotonou",
          phone: "+22990112233",
          website: "https://horizon-k12.bj",
          admin_name: "Amina Bello",
          admin_email: "amina@horizon-k12.bj",
          admin_phone: "+22990112233",
          byo_supabase_url: null,
          byo_supabase_anon_key: null,
          byo_vault_service_key_id: null,
          byo_vault_db_pass_id: null,
          status: "approved",
        },
      ],
    ]);

    const jobs = new Map<string, ProvisioningJobDetail>();
    const orgsBySlug = new Map<string, Record<string, unknown>>();
    const vaultStore = new Map<string, string>();
    const cloudProjects = new Map<string, ManagedProjectInfo>();
    const logs: string[] = [];
    const audits: string[] = [];
    const healthChecks: string[] = [];
    const emails: string[] = [];

    const templates = new Map<string, TemplateSeedData>([
      [
        "tpl-k12",
        {
          id: "tpl-k12",
          key: "bj-francophone-k12",
          name: "Francophone Benin K12",
          default_currency: "XOF",
          currency_minor_units: 0,
          default_locale: "fr-BJ",
          default_timezone: "Africa/Porto-Novo",
          default_language: "fr",
          date_format: "DD/MM/YYYY",
          grading_seed: [
            { grade: "TB", min: 80, max: 100, gp: 5.0, remark: "Très Bien" },
            { grade: "B", min: 70, max: 79, gp: 4.0, remark: "Bien" },
          ],
          periods_seed: [
            { name: "1er Trimestre", order: 1 },
            { name: "2ème Trimestre", order: 2 },
            { name: "3ème Trimestre", order: 3 },
          ],
          default_features: ["results", "essa_fee_payment", "parent_portal", "attendance"],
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
        const r = orgsBySlug.get(slug);
        return r
          ? {
              id: String(r.id),
              vault_db_pass_id: (r.vault_db_pass_id as string | null) ?? null,
              vault_service_key_id: (r.vault_service_key_id as string | null) ?? null,
            }
          : null;
      },
      async updateJob(id, patch) {
        const ex = jobs.get(id);
        if (ex) jobs.set(id, { ...ex, ...patch });
      },
      async updateApplication(id, patch) {
        const ex = apps.get(id);
        if (ex) apps.set(id, { ...ex, ...patch } as ApplicationDetail);
      },
      async upsertOrganization(payload) {
        const slug = String(payload.slug);
        const existing = orgsBySlug.get(slug) ?? { id: "org-e2e-1" };
        const merged = { ...existing, ...payload };
        orgsBySlug.set(slug, merged);
        return { id: String(merged.id) };
      },
      async syncOrgFeatures() {},
      async appendLog(input) {
        logs.push(`${input.step_name}:${input.level}:${input.message}`);
      },
      async recordHealthCheck(input) {
        healthChecks.push(`${input.org_id}:${input.status}`);
      },
      async writeAuditLog(input) {
        audits.push(input.action);
      },
    };

    const vault: VaultAdapter = {
      async createSecret(name, val) {
        const id = `vault-${vaultStore.size + 1}-${name}`;
        vaultStore.set(id, val);
        return id;
      },
      async readSecret(id) {
        const v = vaultStore.get(id);
        if (!v) throw new Error(`Missing secret ${id}`);
        return v;
      },
    };

    const signingSecret = "integrated-phase0-phase1-signing-secret";
    const workerServer = createServer((req, res) => {
      void createWorkerHttpHandler({
        signingSecret,
        runInBackground: false,
        pipelineDeps: {
          platform,
          vault,
          supabaseOrgId: "org-supabase-e2e",
          defaultRegion: "eu-west-1",
          portalDomain: "gmis.app",
          pgClientFactory: stagingPgFactory,
          readyPollIntervalMs: 1,
          readyTimeoutMs: 1000,
          onBeforeStep: async (step) => {
            if (step === "STEP_4_TLS_MIGRATE" && failStep4Once) {
              failStep4Once = false;
              throw new Error("Simulated network interruption before DDL execution");
            }
          },
          managementApi: {
            async findProjectByName(name) {
              return Array.from(cloudProjects.values()).find((p) => p.name === name) ?? null;
            },
            async getProject(ref) {
              return cloudProjects.get(ref)!;
            },
            async createProject(input) {
              createProjectCalls++;
              const info: ManagedProjectInfo = {
                id: "e2eproj001",
                name: input.name,
                organization_id: input.organizationId,
                region: input.region,
                status: "ACTIVE_HEALTHY",
              };
              cloudProjects.set(info.id, info);
              return info;
            },
            async getProjectApiKeys(ref) {
              return { anonKey: `anon-${ref}`, serviceRoleKey: `svc-${ref}` };
            },
            async verifyExternalSupabaseReachable() {},
          },
          authAdmin: {
            async ensureTenantSuperAdmin(input) {
              return {
                uid: "99999999-9999-4999-8999-999999999999",
                inviteLink: `${input.redirectTo}?token=setup-xyz`,
                createdNewAuthUser: true,
              };
            },
          },
          emailSender: {
            async sendAdminOnboardingInvite(input) {
              emails.push(`${input.toEmail}:${input.inviteLink}`);
            },
          },
        },
      })(req as any, res as any);
    });

    await new Promise<void>((resolve) => workerServer.listen(0, "127.0.0.1", resolve));
    const port = (workerServer.address() as AddressInfo).port;
    const workerUrl = `http://127.0.0.1:${port}`;

    try {
      jobs.set(jobId, {
        id: jobId,
        application_id: appId,
        org_id: null,
        idempotency_key: `prov:${appId}`,
        hosting_mode: "managed_create",
        status: "queued",
        current_step: "STEP_0_DISPATCH",
        completed_steps: [],
        supabase_project_ref: null,
        external_request_id: null,
        attempt_count: 1,
        heartbeat_at: new Date().toISOString(),
        error_message: null,
        triggered_by: "adm-1",
      });

      const dispatch = async (attempt: "initial" | "retry") => {
        const nowSec = Math.floor(Date.now() / 1000);
        const rawBody = JSON.stringify({
          job_id: jobId,
          application_id: appId,
          org_id: null,
          idempotency_key: `prov:${appId}`,
          hosting_mode: "managed_create",
          trigger_source: attempt,
          exp: nowSec + 120,
          nonce: `nonce-${attempt}`,
        });
        const sig = signWorkerRequest(signingSecret, nowSec, rawBody);
        return fetch(`${workerUrl}/jobs/provision`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-GMIS-Timestamp": String(nowSec),
            "X-GMIS-Signature": sig,
          },
          body: rawBody,
        });
      };

      // Attempt 1: hits simulated interruption before STEP_4_TLS_MIGRATE
      const firstRes = await dispatch("initial");
      assert.equal(firstRes.status, 500);
      assert.equal(apps.get(appId)?.status, "provision_failed");
      assert.equal(createProjectCalls, 1);

      // Attempt 2: Retry -> adopts e2eproj001, runs REAL tenant-setup.sql + 0001_tenant_phase0_security_and_parity.sql against PostgreSQL 18!
      await platform.updateJob(jobId, { status: "queued", attempt_count: 2 });
      const retryRes = await dispatch("retry");
      const retryBody = (await retryRes.json().catch(() => ({}))) as Record<string, unknown>;
      assert.equal(retryRes.status, 200, `Unexpected retry failure: ${JSON.stringify({ retryBody, logs })}`);
      assert.equal(createProjectCalls, 1); // ZERO duplicate projects
      assert.equal(apps.get(appId)?.status, "active");
      assert.equal(jobs.get(jobId)?.status, "completed");
      assert.equal(emails.length, 1);
      assert.equal(healthChecks[0], "org-e2e-1:healthy");

      // Inspect ACTUAL PostgreSQL 18 database state created on gmis_e2e_lifecycle_stage!
      const verifier = new Client({
        host: pgHost,
        port: pgPort,
        database: pgDb,
        user: pgUser,
        ...(pgPass ? { password: pgPass } : {}),
      });
      await verifier.connect();
      try {
        const migs = await verifier.query("SELECT version FROM public.schema_migrations ORDER BY version");
        assert.deepEqual(
          migs.rows.map((r) => r.version),
          loadCanonicalTenantMigrations().map((m) => m.version),
        );
        assert.equal(migs.rows[migs.rows.length - 1].version, TENANT_SCHEMA_VERSION);

        const settings = await verifier.query("SELECT school_name, school_email, current_semester FROM public.org_settings");
        assert.equal(settings.rows[0].school_name, "Horizon Global Combined School");
        assert.equal(settings.rows[0].school_email, "amina@horizon-k12.bj");
        assert.equal(settings.rows[0].current_semester, "1er Trimestre");

        const sems = await verifier.query(
          "SELECT COUNT(*)::INT AS c FROM public.semesters s JOIN public.academic_sessions a ON a.id = s.session_id WHERE a.is_current = TRUE",
        );
        assert.equal(sems.rows[0].c, 3); // All 3 Benin trimesters seeded on current active session

        const admins = await verifier.query("SELECT email, role, is_active FROM public.admin_users");
        assert.equal(admins.rows[0].email, "amina@horizon-k12.bj");
        assert.equal(admins.rows[0].role, "super_admin");
        assert.equal(admins.rows[0].is_active, true);
      } finally {
        await verifier.end();
      }
    } finally {
      await new Promise<void>((resolve) => workerServer.close(() => resolve()));
    }
  },
);
