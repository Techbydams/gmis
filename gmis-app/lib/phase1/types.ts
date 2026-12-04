/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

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

export type ProvisioningJobStatus =
  | "queued"
  | "running"
  | "waiting_project_ready"
  | "completed"
  | "failed";

export type HostingMode = "managed_create" | "byo_verified";

export interface RequiredDocType {
  key: string;
  label: string;
  required: boolean;
}

export interface InstitutionCategory {
  id: string;
  key: string;
  label: string;
  description: string | null;
  supports_multi_stage: boolean;
  default_stages: string[];
  default_template_id: string | null;
  required_doc_types: RequiredDocType[];
  is_active: boolean;
  sort_order: number;
}

export interface AcademicStructureTemplate {
  id: string;
  key: string;
  name: string;
  description: string | null;
  country_code: string;
  default_currency: string;
  currency_minor_units: number;
  default_locale: string;
  default_timezone: string;
  default_language: string;
  date_format: string;
  stages_seed: Array<{ key: string; label: string; age_tier?: string }>;
  levels_seed: string[];
  divisions_seed: Array<{ level: string; name: string }>;
  periods_seed: Array<{ name: string; type?: string; order?: number }>;
  grading_seed: Array<{ grade: string; min: number; max: number; gp: number; remark?: string }>;
  blueprints_seed: Array<Record<string, unknown>>;
  terminology_seed: Record<string, string>;
  default_features: string[];
  is_active: boolean;
  sort_order: number;
}

export interface InstitutionDocumentRow {
  id: string;
  org_id: string | null;
  application_id: string | null;
  document_type: string;
  file_url: string;
  file_name: string | null;
  verified: boolean;
  created_at: string;
}

export interface ProvisioningJobRow {
  id: string;
  application_id: string;
  org_id: string | null;
  idempotency_key: string;
  hosting_mode: HostingMode;
  status: ProvisioningJobStatus;
  current_step: string | null;
  completed_steps: string[];
  supabase_project_ref: string | null;
  attempt_count: number;
  heartbeat_at: string | null;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface ProvisioningLogRow {
  id: string;
  job_id: string;
  step_name: string;
  level: "debug" | "info" | "warn" | "error";
  message: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface InstitutionApplicationRow {
  id: string;
  org_id: string | null;
  name: string;
  proposed_slug: string;
  category_id: string;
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
  status: ApplicationStatus;
  info_request_message: string | null;
  rejection_reason: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  created_at: string;
  institution_categories?: { key: string; label: string } | null;
  academic_structure_templates?: { key: string; name: string } | null;
  organization_documents?: InstitutionDocumentRow[];
  provisioning_jobs?: ProvisioningJobRow[];
}

export interface SafeOrgProjection {
  id: string;
  name: string;
  slug: string;
  email: string;
  phone: string | null;
  address?: string | null;
  website?: string | null;
  year_founded?: string | null;
  type: string | null;
  state: string | null;
  country: string | null;
  country_code: string | null;
  currency_code: string | null;
  currency_minor_units: number | null;
  locale: string | null;
  timezone: string | null;
  default_language: string | null;
  date_format: string | null;
  category_id: string | null;
  enabled_stages: string[] | null;
  logo_url: string | null;
  status: string;
  payment_status: string | null;
  plan_id?: string | null;
  subscription_start?: string | null;
  subscription_end: string | null;
  trial_ends_at?: string | null;
  last_payment_at?: string | null;
  admin_name: string | null;
  admin_email: string | null;
  admin_phone?: string | null;
  approved_by?: string | null;
  created_at: string;
  updated_at?: string | null;
  approved_at: string | null;
  locked_at: string | null;
  lock_reason: string | null;
  /** 0013: NULL/undefined = automatic (payment decides), "open" or "locked" = master decision. */
  access_override?: "open" | "locked" | null;
  access_reason?: string | null;
  billing_grace_days?: number;
  supabase_url: string | null;
  supabase_anon_key?: string | null;
  supabase_project_id: string | null;
  hosting_mode: HostingMode | null;
  schema_version: string | null;
  last_health_check_at: string | null;
  last_health_status: string | null;
  rejection_reason: string | null;
  organization_documents?: InstitutionDocumentRow[];
}

export interface TenantHealthCheckRow {
  id: string;
  org_id: string;
  checked_at: string;
  status: "healthy" | "degraded" | "unreachable" | "unknown";
  latency_ms: number | null;
  schema_version: string | null;
  error: string | null;
}
