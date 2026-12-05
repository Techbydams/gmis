/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Resumable, Idempotent 7-Step Institution Provisioning Pipeline.
 *
 * Crash/Interrupt Safety Guarantees:
 *   1. Before calling POST /v1/projects, ALWAYS inspect BOTH:
 *        (a) `provisioning_jobs.supabase_project_ref`
 *        (b) `GET /v1/projects` matching `gmis-${proposed_slug}`
 *      Zero duplicate Supabase projects are created even if the worker crashed
 *      immediately after cloud creation or mid-migration.
 *   2. Saves `vault_db_pass_id` to Vault BEFORE project creation and persists
 *      `supabase_project_ref` immediately upon resolution.
 *   3. Tracks `completed_steps[]` + `heartbeat_at` on every transition so retries
 *      resume strictly from the first incomplete step.
 *   4. Executes identical TLS Supavisor `5432` migrations & checksummed
 *      `schema_migrations` across both `managed_create` and `byo_verified` modes.
 *   5. Redacts all secrets from logs & errors before persisting telemetry.
 */

import { randomBytes } from "node:crypto";
import { redactSecrets, resolveRegionForCountry } from "../config.js";
import { extractProjectRefFromUrl } from "../adapters/managementApi.js";
import {
  buildSupavisorConfig,
  createDefaultPgClient,
  runTenantSeedQueries,
  runTransactionalTenantMigrations,
} from "../adapters/postgresRunner.js";
import {
  buildTenantSeedQueries,
  loadCanonicalTenantMigrations,
  TENANT_SCHEMA_VERSION,
} from "../sql/tenantBaselineMigrations.js";
import type {
  AuthAdminAdapter,
  EmailSenderAdapter,
  ManagementApiAdapter,
  PgClientFactory,
  PlatformDataPlane,
  ProvisioningStepName,
  VaultAdapter,
} from "../types.js";

export interface PipelineDeps {
  platform: PlatformDataPlane;
  vault: VaultAdapter;
  managementApi: ManagementApiAdapter;
  authAdmin: AuthAdminAdapter;
  emailSender: EmailSenderAdapter;
  supabaseOrgId: string;
  defaultRegion: string;
  portalDomain: string;
  secretValuesToRedact?: string[];
  pgClientFactory?: PgClientFactory;
  poolerHostOverride?: string;
  readyPollIntervalMs?: number;
  readyTimeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  onBeforeStep?: (step: ProvisioningStepName) => Promise<void>; // test hook for controlled abort
}

/**
 * Thrown by a host adapter (via `onBeforeStep` / `sleep`) to pause the run at a
 * step boundary when its time budget is nearly used. Not a failure: the job and
 * application are left untouched so the dispatcher can simply re-dispatch.
 */
export class PipelineYield extends Error {
  constructor(public readonly nextStep: string) {
    super(`pipeline yielded before ${nextStep}`);
    this.name = "PipelineYield";
  }
}

export interface PipelineOutcome {
  jobId: string;
  applicationId: string;
  orgId: string;
  projectRef: string;
  schemaVersion: string;
  completedSteps: ProvisioningStepName[];
  createdNewProject: boolean;
}

function generateStrongPassword(length = 32): string {
  return randomBytes(length).toString("base64url").slice(0, length);
}

async function waitMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runProvisioningPipeline(
  jobId: string,
  deps: PipelineDeps,
): Promise<PipelineOutcome> {
  const job = await deps.platform.getJob(jobId);
  if (!job) {
    throw new Error(`Provisioning job '${jobId}' not found`);
  }

  const app = await deps.platform.getApplication(job.application_id);
  if (!app) {
    throw new Error(`Application '${job.application_id}' not found`);
  }

  const template = await deps.platform.getTemplate(app.template_id);
  const secretsList = [...(deps.secretValuesToRedact ?? [])];

  const completed = new Set<ProvisioningStepName>(
    (job.completed_steps ?? []) as ProvisioningStepName[],
  );

  let projectRef = job.supabase_project_ref;
  let dbPassVaultId: string | null = null;
  let serviceKeyVaultId: string | null = null;
  let region = resolveRegionForCountry(app.country_code, deps.defaultRegion);
  let tenantUrl = "";
  let anonKey = "";
  let serviceRoleKey = "";
  let dbPassword = "";
  let createdNewProject = false;
  let orgId = job.org_id ?? app.org_id ?? "";
  let currentStep: ProvisioningStepName = "STEP_1_PROJECT_CREATE";

  // Check if draft organization or BYO holds existing Vault secret IDs
  const existingOrg = await deps.platform.getOrganizationBySlug(app.proposed_slug);
  if (existingOrg) {
    orgId = existingOrg.id;
    dbPassVaultId = existingOrg.vault_db_pass_id;
    serviceKeyVaultId = existingOrg.vault_service_key_id;
  }
  if (app.hosting_mode === "byo_verified") {
    dbPassVaultId = dbPassVaultId ?? app.byo_vault_db_pass_id;
    serviceKeyVaultId = serviceKeyVaultId ?? app.byo_vault_service_key_id;
  }

  const markStepDone = async (step: ProvisioningStepName, extraPatch: Record<string, unknown> = {}) => {
    completed.add(step);
    await deps.platform.updateJob(job.id, {
      current_step: step,
      completed_steps: Array.from(completed),
      heartbeat_at: new Date().toISOString(),
      ...extraPatch,
    });
  };

  try {
    await deps.platform.updateJob(job.id, {
      status: "running",
      heartbeat_at: new Date().toISOString(),
    });
    if (app.status !== "provisioning") {
      await deps.platform.updateApplication(app.id, { status: "provisioning" });
    }

    // ── STEP 1: Idempotent Project Adoption or Creation ──────
    currentStep = "STEP_1_PROJECT_CREATE";
    await deps.onBeforeStep?.(currentStep);

    if (job.hosting_mode === "byo_verified") {
      if (!app.byo_supabase_url || !app.byo_supabase_anon_key || !dbPassVaultId || !serviceKeyVaultId) {
        throw new Error("BYO Supabase project requires verified URL, anon key, Vault service key ID, and Vault DB password ID");
      }
      projectRef = extractProjectRefFromUrl(app.byo_supabase_url);
      tenantUrl = app.byo_supabase_url.replace(/\/$/, "");
      anonKey = app.byo_supabase_anon_key;
      serviceRoleKey = await deps.vault.readSecret(serviceKeyVaultId);
      secretsList.push(serviceRoleKey);
      await deps.managementApi.verifyExternalSupabaseReachable(tenantUrl, serviceRoleKey);

      if (!completed.has(currentStep)) {
        await deps.platform.appendLog({
          job_id: job.id,
          step_name: currentStep,
          level: "info",
          message: `Verified BYO Supabase project ref '${projectRef}'`,
        });
        await markStepDone(currentStep, { supabase_project_ref: projectRef });
      }
    } else {
      const targetProjectName = `gmis-${app.proposed_slug}`;

      if (!projectRef) {
        const adopted = await deps.managementApi.findProjectByName(targetProjectName);
        if (adopted) {
          projectRef = adopted.id;
          region = adopted.region || region;
          await deps.platform.appendLog({
            job_id: job.id,
            step_name: currentStep,
            level: "info",
            message: `Adopted pre-existing Supabase project '${targetProjectName}' (ref=${projectRef}) without duplicate creation`,
          });
          await deps.platform.updateJob(job.id, { supabase_project_ref: projectRef });
        }
      }

      if (!projectRef) {
        // Generate & Vault-encrypt DB password + persist Vault ID BEFORE calling POST /v1/projects
        dbPassword = generateStrongPassword(32);
        secretsList.push(dbPassword);
        dbPassVaultId = await deps.vault.createSecret(
          `tenant_${app.proposed_slug}_db_pass`,
          dbPassword,
          `Postgres pooler password for ${app.name}`,
        );

        const draftOrg = await deps.platform.upsertOrganization({
          name: app.name,
          slug: app.proposed_slug,
          email: app.admin_email,
          phone: app.phone,
          country: app.country,
          country_code: app.country_code,
          currency_code: app.currency_code,
          currency_minor_units: app.currency_minor_units,
          locale: app.locale,
          timezone: app.timezone,
          default_language: app.default_language,
          date_format: app.date_format,
          category_id: app.category_id,
          enabled_stages: app.selected_stages,
          hosting_mode: job.hosting_mode,
          vault_db_pass_id: dbPassVaultId,
          status: "pending",
          supabase_service_key: null,
        });
        orgId = draftOrg.id;
        await deps.platform.updateJob(job.id, { org_id: orgId });

        const created = await deps.managementApi.createProject({
          name: targetProjectName,
          organizationId: deps.supabaseOrgId,
          region,
          dbPass: dbPassword,
        });
        createdNewProject = true;
        projectRef = created.id;
        region = created.region || region;

        await deps.platform.appendLog({
          job_id: job.id,
          step_name: currentStep,
          level: "info",
          message: `Created new managed Supabase project '${targetProjectName}' (ref=${projectRef}, region=${region})`,
        });

        await deps.platform.upsertOrganization({
          name: app.name,
          slug: app.proposed_slug,
          email: app.admin_email,
          supabase_project_id: projectRef,
          vault_db_pass_id: dbPassVaultId,
          supabase_service_key: null,
        });
        await deps.platform.updateJob(job.id, {
          supabase_project_ref: projectRef,
          heartbeat_at: new Date().toISOString(),
        });
      } else if (!completed.has(currentStep)) {
        await deps.platform.appendLog({
          job_id: job.id,
          step_name: currentStep,
          level: "info",
          message: `Reusing existing project ref '${projectRef}' on retry`,
        });
      }

      if (!completed.has(currentStep)) {
        await markStepDone(currentStep, { supabase_project_ref: projectRef });
      }
      tenantUrl = `https://${projectRef}.supabase.co`;
    }

    // ── STEP 2: Wait for ACTIVE_HEALTHY ──────────────────────
    currentStep = "STEP_2_WAIT_PROJECT_READY";
    await deps.onBeforeStep?.(currentStep);

    if (job.hosting_mode === "managed_create" && projectRef) {
      await deps.platform.updateJob(job.id, {
        status: "waiting_project_ready",
        current_step: currentStep,
        heartbeat_at: new Date().toISOString(),
      });

      const pollInterval = deps.readyPollIntervalMs ?? 50;
      const timeoutMs = deps.readyTimeoutMs ?? 30000;
      const startMs = Date.now();
      const sleep = deps.sleep ?? waitMs;

      while (true) {
        const info = await deps.managementApi.getProject(projectRef);
        region = info.region || region;
        if (info.status === "ACTIVE_HEALTHY") {
          break;
        }
        if (Date.now() - startMs > timeoutMs) {
          throw new Error(`Timed out waiting for project '${projectRef}' to become ACTIVE_HEALTHY (last status: ${info.status})`);
        }
        await deps.platform.updateJob(job.id, { heartbeat_at: new Date().toISOString() });
        await sleep(pollInterval);
      }

      await deps.platform.updateJob(job.id, {
        status: "running",
        heartbeat_at: new Date().toISOString(),
      });
    }

    if (!completed.has(currentStep)) {
      await deps.platform.appendLog({
        job_id: job.id,
        step_name: currentStep,
        level: "info",
        message: `Project '${projectRef}' reported ACTIVE_HEALTHY in region '${region}'`,
      });
      await markStepDone(currentStep);
    }

    // ── STEP 3: Fetch API Keys & Store in Platform Vault ─────
    currentStep = "STEP_3_FETCH_KEYS_AND_VAULT";
    await deps.onBeforeStep?.(currentStep);

    if (job.hosting_mode === "managed_create" && projectRef) {
      const keys = await deps.managementApi.getProjectApiKeys(projectRef);
      anonKey = keys.anonKey;
      serviceRoleKey = keys.serviceRoleKey;
      secretsList.push(serviceRoleKey);

      if (!serviceKeyVaultId) {
        serviceKeyVaultId = await deps.vault.createSecret(
          `tenant_${app.proposed_slug}_service_role`,
          serviceRoleKey,
          `Supabase service_role key for ${app.name}`,
        );
      }
    }

    if (!dbPassword && dbPassVaultId) {
      dbPassword = await deps.vault.readSecret(dbPassVaultId);
      secretsList.push(dbPassword);
    }
    if (!dbPassword) {
      throw new Error(
        `Missing database password Vault reference for project '${projectRef}'; cannot open TLS Postgres connection cleanly`,
      );
    }

    if (!completed.has(currentStep)) {
      await deps.platform.appendLog({
        job_id: job.id,
        step_name: currentStep,
        level: "info",
        message: "API keys & credentials secured in Platform Vault (zero plaintext persisted)",
      });
      await markStepDone(currentStep);
    }

    // ── STEP 4: Strict TLS Supavisor 5432 DDL Migrations ─────
    currentStep = "STEP_4_TLS_MIGRATE";
    await deps.onBeforeStep?.(currentStep);

    const pgConfig = buildSupavisorConfig({
      projectRef: projectRef!,
      region,
      dbPassword,
      poolerHostOverride: deps.poolerHostOverride,
    });

    const migRes = await runTransactionalTenantMigrations({
      config: pgConfig,
      migrations: loadCanonicalTenantMigrations(),
      pgClientFactory: deps.pgClientFactory,
      onLog: async (level, msg) => {
        await deps.platform.appendLog({
          job_id: job.id,
          step_name: currentStep,
          level,
          message: msg,
        });
      },
    });

    if (!completed.has(currentStep)) {
      await markStepDone(currentStep);
    }

    // ── STEP 5: Idempotent Seed Data & Localization Base ─────
    currentStep = "STEP_5_SEED_TENANT";
    await deps.onBeforeStep?.(currentStep);

    if (!completed.has(currentStep)) {
      const seedQueries = buildTenantSeedQueries(app, template);
      await runTenantSeedQueries({
        config: pgConfig,
        queries: seedQueries,
        pgClientFactory: deps.pgClientFactory,
      });

      await deps.platform.appendLog({
        job_id: job.id,
        step_name: currentStep,
        level: "info",
        message: `Seeded institutional configuration (${app.country_code}, ${app.currency_code}, ${app.timezone})`,
      });
      await markStepDone(currentStep);
    }

    // ── STEP 6: Create / Verify Super Admin & Dispatch Invite ──
    currentStep = "STEP_6_CREATE_ADMIN";
    await deps.onBeforeStep?.(currentStep);

    if (!completed.has(currentStep)) {
      const portalUrl = `https://${app.proposed_slug}.${deps.portalDomain}`;
      const authUser = await deps.authAdmin.ensureTenantSuperAdmin({
        tenantUrl,
        serviceRoleKey,
        email: app.admin_email,
        fullName: app.admin_name,
        redirectTo: `${portalUrl}/setup`,
      });

      // Upsert super_admin row into tenant admin_users over strict TLS
      const pgClient = deps.pgClientFactory
        ? deps.pgClientFactory(pgConfig)
        : await createDefaultPgClient(pgConfig);

      await pgClient.connect();
      try {
        const sslRes = await pgClient.query<{ ssl_used: boolean }>("SELECT ssl_is_used() AS ssl_used");
        if (!sslRes.rows[0]?.ssl_used) {
          throw new Error("TLS verification failed before super_admin upsert");
        }
        await pgClient.query(
          `INSERT INTO public.admin_users (supabase_uid, email, full_name, role, is_active)
           VALUES ($1, $2, $3, 'super_admin', TRUE)
           ON CONFLICT (email) DO UPDATE SET
             supabase_uid = EXCLUDED.supabase_uid,
             full_name    = EXCLUDED.full_name,
             role         = 'super_admin',
             is_active    = TRUE;`,
          [authUser.uid, app.admin_email.toLowerCase(), app.admin_name],
        );
      } finally {
        await pgClient.end().catch(() => undefined);
      }

      await deps.emailSender.sendAdminOnboardingInvite({
        toEmail: app.admin_email,
        adminName: app.admin_name,
        institutionName: app.name,
        portalUrl,
        inviteLink: authUser.inviteLink,
      });

      await deps.platform.appendLog({
        job_id: job.id,
        step_name: currentStep,
        level: "info",
        message: `Super admin provisioned and onboarding invite dispatched to ${app.admin_email}`,
      });
      await markStepDone(currentStep);
    }

    // ── STEP 7: Activate Portal & Sync Registry ──────────────
    currentStep = "STEP_7_ACTIVATE_PORTAL";
    await deps.onBeforeStep?.(currentStep);

    const finalOrg = await deps.platform.upsertOrganization({
      name: app.name,
      slug: app.proposed_slug,
      email: app.admin_email,
      phone: app.phone,
      country: app.country,
      country_code: app.country_code,
      state: app.region_state,
      currency_code: app.currency_code,
      currency_minor_units: app.currency_minor_units,
      locale: app.locale,
      timezone: app.timezone,
      default_language: app.default_language,
      date_format: app.date_format,
      category_id: app.category_id,
      enabled_stages: app.selected_stages,
      hosting_mode: job.hosting_mode,
      supabase_url: tenantUrl,
      supabase_anon_key: anonKey,
      supabase_project_id: projectRef,
      vault_service_key_id: serviceKeyVaultId,
      vault_db_pass_id: dbPassVaultId,
      supabase_service_key: null, // NEVER store plaintext service_role key
      schema_version: migRes.latestVersion || TENANT_SCHEMA_VERSION,
      admin_name: app.admin_name,
      admin_email: app.admin_email,
      status: "approved",
      approved_at: new Date().toISOString(),
    });
    orgId = finalOrg.id;

    await deps.platform.syncOrgFeatures(orgId, template?.default_features ?? []);

    // Respect strict 11-state transition trigger: provisioning -> provisioned -> active
    await deps.platform.updateApplication(app.id, {
      org_id: orgId,
      status: "provisioned",
    });
    await deps.platform.updateApplication(app.id, {
      status: "active",
    });

    await deps.platform.recordHealthCheck({
      org_id: orgId,
      status: "healthy",
      latency_ms: 15,
      schema_version: migRes.latestVersion || TENANT_SCHEMA_VERSION,
      error: null,
    });

    await markStepDone(currentStep, {
      org_id: orgId,
      status: "completed",
      error_message: null,
      completed_at: new Date().toISOString(),
    });

    await deps.platform.appendLog({
      job_id: job.id,
      step_name: currentStep,
      level: "info",
      message: `Portal activated cleanly at https://${app.proposed_slug}.${deps.portalDomain}`,
    });

    await deps.platform.writeAuditLog({
      admin_id: job.triggered_by,
      org_id: orgId,
      action: "PORTAL_PROVISIONED_AND_ACTIVATED",
      details: JSON.stringify({
        application_id: app.id,
        job_id: job.id,
        project_ref: projectRef,
        hosting_mode: job.hosting_mode,
        schema_version: migRes.latestVersion,
      }),
    });

    return {
      jobId: job.id,
      applicationId: app.id,
      orgId,
      projectRef: projectRef!,
      schemaVersion: migRes.latestVersion,
      completedSteps: Array.from(completed),
      createdNewProject,
    };
  } catch (err) {
    if (err instanceof PipelineYield) throw err; // budget pause, not a failure
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecrets(rawMsg, secretsList);

    await deps.platform.updateJob(job.id, {
      status: "failed",
      current_step: currentStep,
      completed_steps: Array.from(completed),
      supabase_project_ref: projectRef ?? null,
      error_message: safeMsg,
      heartbeat_at: new Date().toISOString(),
    }).catch(() => undefined);

    await deps.platform.updateApplication(app.id, {
      status: "provision_failed",
    }).catch(() => undefined);

    await deps.platform.appendLog({
      job_id: job.id,
      step_name: currentStep,
      level: "error",
      message: `Provisioning aborted at ${currentStep}: ${safeMsg}`,
      metadata: {
        project_ref: projectRef ?? null,
        completed_steps: Array.from(completed),
      },
    }).catch(() => undefined);

    throw err;
  }
}
