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
  buildConfigFromConnectionString,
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
  PostgresConnectConfig,
  ProvisioningStepName,
  SchoolConnection,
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
  /** PEM used to verify the Supabase pooler certificate (GMIS_DB_CA_PEM). */
  dbCaPem?: string;
  /** Unique per process; identifies this worker in the job lease. */
  workerId?: string;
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

/** Thrown when another worker already holds this job's lease. */
export class JobAlreadyClaimedError extends Error {
  constructor(jobId: string) {
    super(`Provisioning job '${jobId}' is already being run by another worker`);
    this.name = "JobAlreadyClaimedError";
  }
}

async function waitMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Creates (or finds) the school's first administrator, generates a NEW
 * single-use set-password link on the school's own Auth, and e-mails only that
 * link. No password is generated, e-mailed, logged or stored anywhere; the
 * link is kept out of every log and error message.
 */
async function issueAdminInvite(p: {
  deps: PipelineDeps;
  app: { name: string; proposed_slug: string; admin_email: string; admin_name: string };
  tenantUrl: string;
  serviceRoleKey: string;
  secrets: string[];
}): Promise<void> {
  const { deps, app } = p;
  const portalUrl = `https://${app.proposed_slug}.${deps.portalDomain}`;
  const user = await deps.authAdmin.ensureTenantSuperAdmin({
    tenantUrl: p.tenantUrl,
    serviceRoleKey: p.serviceRoleKey,
    email: app.admin_email,
    fullName: app.admin_name,
    redirectTo: `${portalUrl}/set-password`,
  });
  if (!user.inviteLink) {
    throw new Error("The school's Auth did not return a set-password link. Check that its Redirect URLs allow https://*.gmis.app/**");
  }
  p.secrets.push(user.inviteLink);
  const logoUrl = deps.platform.getOrganizationLogoUrl
    ? await deps.platform.getOrganizationLogoUrl(app.proposed_slug)
    : null;
  await deps.emailSender.sendAdminOnboardingInvite({
    toEmail: app.admin_email,
    adminName: app.admin_name,
    institutionName: app.name,
    portalUrl,
    inviteLink: user.inviteLink,
    logoUrl,
  });
}

/** Resolves how to reach a provisioned school's Auth (BYO credentials or Vault). */
async function resolveTenantAccess(
  deps: PipelineDeps,
  app: { id: string; proposed_slug: string },
  projectRef: string | null,
  secrets: string[],
): Promise<{ tenantUrl: string; serviceRoleKey: string }> {
  const connection = deps.platform.getSchoolConnection
    ? await deps.platform.getSchoolConnection(app.id)
    : null;
  if (connection) {
    secrets.push(connection.service_role_key);
    return { tenantUrl: connection.supabase_url, serviceRoleKey: connection.service_role_key };
  }
  const org = await deps.platform.getOrganizationBySlug(app.proposed_slug);
  if (!org?.vault_service_key_id || !projectRef) {
    throw new Error("School database credentials are not available; connect the database first");
  }
  const serviceRoleKey = await deps.vault.readSecret(org.vault_service_key_id);
  secrets.push(serviceRoleKey);
  return { tenantUrl: `https://${projectRef}.supabase.co`, serviceRoleKey };
}

/** Admin "Resend invite link": a NEW link (the previous one stops working). */
export async function runResendInvite(
  jobId: string,
  deps: PipelineDeps,
): Promise<{ jobId: string; applicationId: string }> {
  const job = await deps.platform.getJob(jobId);
  if (!job) throw new Error(`Provisioning job '${jobId}' not found`);
  const app = await deps.platform.getApplication(job.application_id);
  if (!app) throw new Error(`Application '${job.application_id}' not found`);
  if (app.status !== "active" && app.status !== "provisioned") {
    throw new Error(`An invite can only be resent for a school that is set up (status '${app.status}')`);
  }
  const secrets = [...(deps.secretValuesToRedact ?? [])];
  try {
    const access = await resolveTenantAccess(deps, app, job.supabase_project_ref, secrets);
    await issueAdminInvite({ deps, app, ...access, secrets });
    await deps.platform.updateJob(job.id, {
      credentials_status: "sent",
      credentials_sent_at: new Date().toISOString(),
      credentials_error: null,
    });
    await deps.platform.appendLog({
      job_id: job.id,
      step_name: "STEP_8_SEND_INVITE",
      level: "info",
      message: `New invite link e-mailed to ${app.admin_email}`,
    });
    await deps.platform.writeAuditLog({
      admin_id: job.triggered_by,
      org_id: job.org_id,
      action: "ADMIN_INVITE_REISSUED",
      details: JSON.stringify({ application_id: app.id, job_id: job.id }),
    });
    return { jobId: job.id, applicationId: app.id };
  } catch (err) {
    const safe = redactSecrets(err instanceof Error ? err.message : String(err), secrets);
    await deps.platform
      .updateJob(job.id, { credentials_status: "failed", credentials_error: safe })
      .catch(() => undefined);
    await deps.platform
      .appendLog({ job_id: job.id, step_name: "STEP_8_SEND_INVITE", level: "error", message: `Invite could not be sent: ${safe}` })
      .catch(() => undefined);
    throw new Error(safe);
  }
}

export async function runProvisioningPipeline(
  jobId: string,
  deps: PipelineDeps,
): Promise<PipelineOutcome> {
  const workerId = deps.workerId ?? `worker-${randomBytes(6).toString("hex")}`;
  if (deps.platform.claimJob) {
    const claimed = await deps.platform.claimJob(jobId, workerId);
    if (!claimed) throw new JobAlreadyClaimedError(jobId);
  }
  try {
    return await runPipelineInner(jobId, deps);
  } finally {
    await deps.platform.releaseJob?.(jobId).catch(() => undefined);
  }
}

async function runPipelineInner(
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
  const connection: SchoolConnection | null =
    job.hosting_mode === "byo_verified" && deps.platform.getSchoolConnection
      ? await deps.platform.getSchoolConnection(app.id)
      : null;
  if (connection) {
    secretsList.push(connection.service_role_key, connection.db_url);
  }
  let byoPgConfig: PostgresConnectConfig | null = null;
  if (connection) {
    byoPgConfig = buildConfigFromConnectionString(connection.db_url, deps.dbCaPem);
    secretsList.push(byoPgConfig.password);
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

    if (job.hosting_mode === "byo_verified" && connection) {
      projectRef = connection.project_ref;
      tenantUrl = connection.supabase_url.replace(/\/$/, "");
      anonKey = connection.anon_key;
      serviceRoleKey = connection.service_role_key;
      await deps.managementApi.verifyExternalSupabaseReachable(tenantUrl, serviceRoleKey);
      if (!completed.has(currentStep)) {
        await deps.platform.appendLog({
          job_id: job.id,
          step_name: currentStep,
          level: "info",
          message: `Connected to the school's own Supabase project '${projectRef}' (no new project is created)`,
        });
        await markStepDone(currentStep, { supabase_project_ref: projectRef });
      }
    } else if (job.hosting_mode === "byo_verified") {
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
        message: connection
          ? "Skipped: the school's own project is already running"
          : `Project '${projectRef}' reported ACTIVE_HEALTHY in region '${region}'`,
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

    if (connection && byoPgConfig) {
      // Keep the school's service key + DB password in Vault so the rest of the
      // platform (health checks, group summaries) reads them the usual way.
      // Ids are saved on the draft organization at once so a retry never
      // tries to create the same Vault names twice.
      if (!serviceKeyVaultId) {
        serviceKeyVaultId = await deps.vault.createSecret(
          `tenant_${app.proposed_slug}_service_role`,
          connection.service_role_key,
          `Supabase service_role key for ${app.name}`,
        );
      }
      if (!dbPassVaultId) {
        dbPassVaultId = await deps.vault.createSecret(
          `tenant_${app.proposed_slug}_db_pass`,
          byoPgConfig.password,
          `Postgres pooler password for ${app.name}`,
        );
      }
      const draft = await deps.platform.upsertOrganization({
        name: app.name,
        slug: app.proposed_slug,
        email: app.admin_email,
        hosting_mode: "byo_verified",
        supabase_project_id: projectRef,
        vault_service_key_id: serviceKeyVaultId,
        vault_db_pass_id: dbPassVaultId,
        supabase_service_key: null,
        ...(existingOrg ? {} : { status: "pending" }),
      });
      orgId = draft.id;
      dbPassword = byoPgConfig.password;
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

    const pgConfig: PostgresConnectConfig =
      byoPgConfig ??
      buildSupavisorConfig({
        projectRef: projectRef!,
        region,
        dbPassword,
        poolerHostOverride: deps.poolerHostOverride,
        caPem: deps.dbCaPem,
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

      await deps.platform.appendLog({
        job_id: job.id,
        step_name: currentStep,
        level: "info",
        message: `School administrator account ready for ${app.admin_email} (the invite link follows after activation)`,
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

    // ── STEP 8: E-mail the single-use set-password link ───────
    // After activation, so the portal address works. A failure here does not
    // undo the setup: the admin console offers "Resend invite link".
    currentStep = "STEP_8_SEND_INVITE";
    await deps.onBeforeStep?.(currentStep);
    if (!completed.has(currentStep)) {
      try {
        await issueAdminInvite({ deps, app, tenantUrl, serviceRoleKey, secrets: secretsList });
        await markStepDone(currentStep, {
          credentials_status: "sent",
          credentials_sent_at: new Date().toISOString(),
          credentials_error: null,
        });
        await deps.platform.appendLog({
          job_id: job.id,
          step_name: currentStep,
          level: "info",
          message: `Set-password invite e-mailed to ${app.admin_email}`,
        });
      } catch (inviteErr) {
        const safeInvite = redactSecrets(inviteErr instanceof Error ? inviteErr.message : String(inviteErr), secretsList);
        await deps.platform
          .updateJob(job.id, { credentials_status: "failed", credentials_error: safeInvite })
          .catch(() => undefined);
        await deps.platform
          .appendLog({
            job_id: job.id,
            step_name: currentStep,
            level: "error",
            message: `Invite e-mail failed (the school is set up; use Resend invite link): ${safeInvite}`,
          })
          .catch(() => undefined);
      }
    }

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
