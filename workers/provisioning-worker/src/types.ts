/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Shared types and interfaces for the Dedicated GMIS Provisioning Worker.
 */

export type HostingMode = "managed_create" | "byo_verified";

export type ApplicationStatus =
  | "draft"
  | "submitted"
  | "under_review"
  | "info_required"
  | "approved"
  | "rejected"
  | "provisioning"
  | "provision_failed"
  | "provisioned"
  | "active"
  | "suspended";

export type JobStatus =
  | "queued"
  | "running"
  | "waiting_project_ready"
  | "completed"
  | "failed";

export type ProvisioningStepName =
  | "STEP_1_PROJECT_CREATE"
  | "STEP_2_WAIT_PROJECT_READY"
  | "STEP_3_FETCH_KEYS_AND_VAULT"
  | "STEP_4_TLS_MIGRATE"
  | "STEP_5_SEED_TENANT"
  | "STEP_6_CREATE_ADMIN"
  | "STEP_7_ACTIVATE_PORTAL"
  | "STEP_8_SEND_INVITE";

export type DispatchAction = "provision" | "resend_invite";

export interface ProvisioningDispatchPayload {
  /** Absent means "provision" (the original contract). */
  action?: DispatchAction;
  job_id: string;
  application_id: string;
  org_id: string | null;
  idempotency_key: string;
  hosting_mode: HostingMode;
  trigger_source: "initial" | "retry";
  exp: number;
  nonce: string;
}

export interface HealthCheckDispatchPayload {
  org_id: string;
  exp: number;
  nonce: string;
}

export interface ApplicationDetail {
  id: string;
  org_id: string | null;
  name: string;
  proposed_slug: string;
  category_id: string;
  category_key?: string;
  selected_stages: string[];
  template_id: string | null;
  hosting_mode: HostingMode;
  country_code: string;
  country: string;
  region_state: string | null;
  currency_code: string;
  currency_minor_units: number;
  locale: string;
  timezone: string;
  default_language: string;
  date_format: string;
  address: string | null;
  phone: string | null;
  website: string | null;
  admin_name: string;
  admin_email: string;
  admin_phone: string | null;
  byo_supabase_url: string | null;
  byo_supabase_anon_key: string | null;
  byo_vault_service_key_id: string | null;
  byo_vault_db_pass_id: string | null;
  status: ApplicationStatus;
}

export interface TemplateSeedData {
  id: string;
  key: string;
  name: string;
  default_currency: string;
  currency_minor_units: number;
  default_locale: string;
  default_timezone: string;
  default_language: string;
  date_format: string;
  stages_seed?: Array<{
    key: string;
    label: string;
    age_tier?: "early_childhood" | "child" | "teen" | "adult";
  }>;
  levels_seed?: string[];
  divisions_seed?: Array<{
    level?: string;
    name: string;
    code?: string;
  }>;
  terminology_seed?: Record<string, string>;
  grading_seed: Array<{
    grade: string;
    min: number;
    max: number;
    gp: number;
    remark?: string;
  }>;
  periods_seed: Array<{
    name: string;
    type?: string;
    order?: number;
  }>;
  default_features: string[];
}

export interface ProvisioningJobDetail {
  id: string;
  application_id: string;
  org_id: string | null;
  idempotency_key: string;
  hosting_mode: HostingMode;
  status: JobStatus;
  current_step: string | null;
  completed_steps: string[];
  supabase_project_ref: string | null;
  external_request_id: string | null;
  attempt_count: number;
  heartbeat_at: string | null;
  error_message: string | null;
  triggered_by: string | null;
  credentials_sent_at?: string | null;
  credentials_status?: "sent" | "failed" | null;
  credentials_error?: string | null;
  claimed_by?: string | null;
  claimed_at?: string | null;
}

/** Credentials a platform admin saved for a school's own Supabase project. Server-only. */
export interface SchoolConnection {
  supabase_url: string;
  project_ref: string;
  anon_key: string;
  service_role_key: string;
  db_url: string;
}

export interface ManagedProjectInfo {
  id: string; // Supabase project ref
  name: string;
  organization_id: string;
  region: string;
  status: string; // e.g. COMING_UP | ACTIVE_HEALTHY
  database?: {
    host?: string;
  };
}

export interface ProjectApiKeys {
  anonKey: string;
  serviceRoleKey: string;
}

export interface PgQueryResult<Row = Record<string, unknown>> {
  rows: Row[];
}

export interface PgClientAdapter {
  connect(): Promise<void>;
  query<Row = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ): Promise<PgQueryResult<Row>>;
  end(): Promise<void>;
}

export interface PostgresConnectConfig {
  host: string;
  port: 5432;
  database: string;
  user: string;
  password: string;
  ssl: {
    rejectUnauthorized: true;
    ca?: string;
  };
  connectionTimeoutMillis?: number;
  statement_timeout?: number;
}

export type PgClientFactory = (config: PostgresConnectConfig) => PgClientAdapter;

export interface PlatformDataPlane {
  getJob(jobId: string): Promise<ProvisioningJobDetail | null>;
  getApplication(applicationId: string): Promise<ApplicationDetail | null>;
  getTemplate(templateId: string | null): Promise<TemplateSeedData | null>;
  /** Saved "connect your database" credentials (service role only). */
  getSchoolConnection?(applicationId: string): Promise<SchoolConnection | null>;
  /** Lease so two workers never run one job; false means someone else holds it. */
  claimJob?(jobId: string, workerId: string): Promise<boolean>;
  releaseJob?(jobId: string): Promise<void>;
  /** The school's logo URL, if branding is set (best effort, may return null). */
  getOrganizationLogoUrl?(slug: string): Promise<string | null>;
  getOrganizationBySlug(slug: string): Promise<{ id: string; vault_db_pass_id: string | null; vault_service_key_id: string | null } | null>;
  updateJob(jobId: string, patch: Partial<ProvisioningJobDetail> & { completed_at?: string | null }): Promise<void>;
  updateApplication(applicationId: string, patch: Record<string, unknown>): Promise<void>;
  upsertOrganization(payload: Record<string, unknown>): Promise<{ id: string }>;
  syncOrgFeatures(orgId: string, featureKeys: string[]): Promise<void>;
  appendLog(input: {
    job_id: string;
    step_name: string;
    level: "debug" | "info" | "warn" | "error";
    message: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
  recordHealthCheck(input: {
    org_id: string;
    status: "healthy" | "degraded" | "unreachable" | "unknown";
    latency_ms: number | null;
    schema_version: string | null;
    error: string | null;
  }): Promise<void>;
  writeAuditLog(input: {
    admin_id: string | null;
    org_id: string | null;
    action: string;
    details: string;
  }): Promise<void>;
}

export interface VaultAdapter {
  createSecret(name: string, secret: string, description: string): Promise<string>;
  readSecret(vaultSecretId: string): Promise<string>;
}

export interface ManagementApiAdapter {
  findProjectByName(name: string): Promise<ManagedProjectInfo | null>;
  getProject(projectRef: string): Promise<ManagedProjectInfo>;
  createProject(input: {
    name: string;
    organizationId: string;
    region: string;
    dbPass: string;
  }): Promise<ManagedProjectInfo>;
  getProjectApiKeys(projectRef: string): Promise<ProjectApiKeys>;
  verifyExternalSupabaseReachable(supabaseUrl: string, serviceRoleKey: string): Promise<void>;
}

export interface AuthAdminAdapter {
  ensureTenantSuperAdmin(input: {
    tenantUrl: string;
    serviceRoleKey: string;
    email: string;
    fullName: string;
    redirectTo: string;
  }): Promise<{
    uid: string;
    inviteLink: string | null;
    createdNewAuthUser: boolean;
  }>;
}

export interface EmailSenderAdapter {
  sendAdminOnboardingInvite(input: {
    toEmail: string;
    adminName: string;
    institutionName: string;
    portalUrl: string;
    inviteLink: string | null;
    /** School logo (https URL) shown in the e-mail header when the school has one. */
    logoUrl?: string | null;
  }): Promise<void>;
}
