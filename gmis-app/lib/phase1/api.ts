/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import { supabase } from "@/lib/supabase";
import { FALLBACK_CATEGORIES } from "./catalog";
import type {
  AcademicStructureTemplate,
  HostingMode,
  InstitutionApplicationRow,
  InstitutionCategory,
  ProvisioningJobRow,
  ProvisioningLogRow,
  SafeOrgProjection,
  TenantHealthCheckRow,
} from "./types";

/** Explicit non-secret projection for `organizations` (NEVER includes supabase_service_key). */
export const SAFE_ORG_COLUMNS = [
  "id",
  "name",
  "slug",
  "email",
  "phone",
  "address",
  "website",
  "year_founded",
  "type",
  "state",
  "country",
  "country_code",
  "currency_code",
  "currency_minor_units",
  "locale",
  "timezone",
  "default_language",
  "date_format",
  "category_id",
  "enabled_stages",
  "logo_url",
  "status",
  "payment_status",
  "plan_id",
  "subscription_start",
  "subscription_end",
  "trial_ends_at",
  "last_payment_at",
  "admin_name",
  "admin_email",
  "admin_phone",
  "approved_by",
  "approved_at",
  "locked_at",
  "lock_reason",
  "access_override",
  "access_reason",
  "billing_grace_days",
  "supabase_url",
  "supabase_anon_key",
  "supabase_project_id",
  "hosting_mode",
  "schema_version",
  "last_health_check_at",
  "last_health_status",
  "rejection_reason",
  "created_at",
  "updated_at",
  "organization_documents(id, document_type, file_url, file_name, verified)",
].join(", ");

export async function fetchOnboardingCatalog(): Promise<{
  categories: InstitutionCategory[];
  templates: AcademicStructureTemplate[];
}> {
  const [catRes, tplRes] = await Promise.all([
    supabase
      .from("institution_categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("academic_structure_templates")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  const categories =
    catRes.data && catRes.data.length > 0
      ? (catRes.data as unknown as InstitutionCategory[])
      : FALLBACK_CATEGORIES;

  const templates = (tplRes.data ?? []) as unknown as AcademicStructureTemplate[];
  return { categories, templates };
}

export async function checkSlugAvailableRpc(slug: string): Promise<boolean> {
  const clean = slug.toLowerCase().trim();
  const { data, error } = await supabase.rpc("check_slug_available", {
    p_slug: clean,
  });

  if (error) {
    // Graceful fallback against safe org_public view ONLY if Phase 1 migration not yet applied
    const { data: pub } = await supabase
      .from("org_public")
      .select("id")
      .eq("slug", clean)
      .maybeSingle();
    return !pub;
  }
  return Boolean(data);
}

export interface SubmitApplicationPayload {
  name: string;
  proposed_slug: string;
  category_id?: string;
  category_key: string;
  selected_stages: string[];
  template_id?: string | null;
  hosting_mode: HostingMode;
  country_code: string;
  country: string;
  region_state?: string;
  currency_code: string;
  currency_minor_units: number;
  locale: string;
  timezone: string;
  default_language: string;
  date_format: string;
  address?: string;
  phone?: string;
  website?: string;
  admin_name: string;
  admin_email: string;
  admin_phone?: string;
  byo_supabase_url?: string;
  byo_supabase_anon_key?: string;
  documents: Array<{
    document_type: string;
    file_url: string;
    file_name: string;
  }>;
}

export async function submitInstitutionApplicationRpc(
  payload: SubmitApplicationPayload,
): Promise<{ application_id: string; proposed_slug: string; status: string }> {
  const { data, error } = await supabase.rpc("submit_institution_application", {
    p_payload: payload as unknown as Record<string, unknown>,
  });
  if (error) {
    throw new Error(error.message || "Failed to submit institution application");
  }
  return data as { application_id: string; proposed_slug: string; status: string };
}

/** Fire-and-forget: e-mails the platform owners about a new application (server decides, once per application). */
export function notifyNewApplication(applicationId: string): void {
  supabase.functions
    .invoke("notify-new-application", { body: { application_id: applicationId } })
    .catch(() => {});
}

export async function fetchActivePlatformAdmin(): Promise<{
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
} | null> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("platform_admins")
    .select("id, full_name, email, is_active")
    .eq("supabase_uid", user.id)
    .eq("is_active", true)
    .maybeSingle();

  return (data as { id: string; full_name: string; email: string; is_active: boolean } | null) ?? null;
}

export async function writePlatformAuditLog(params: {
  adminId: string | null;
  orgId: string | null;
  action: string;
  details: Record<string, unknown>;
}): Promise<void> {
  await supabase.from("audit_logs").insert({
    admin_id: params.adminId,
    org_id: params.orgId,
    action: params.action,
    details: params.details,
  });
}

export async function fetchSafeOrganizations(): Promise<SafeOrgProjection[]> {
  const full = await supabase
    .from("organizations")
    .select(SAFE_ORG_COLUMNS)
    .order("created_at", { ascending: false });
  if (!full.error) return (full.data ?? []) as unknown as SafeOrgProjection[];

  // Platform DB without 0013: drop the access columns and try again.
  const pre13 = SAFE_ORG_COLUMNS.split(", ")
    .filter((c) => !["access_override", "access_reason", "billing_grace_days"].includes(c)).join(", ");
  const { data, error } = await supabase.from("organizations").select(pre13).order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as SafeOrgProjection[];
}

export async function fetchPlatformApplications(): Promise<InstitutionApplicationRow[]> {
  const { data, error } = await supabase
    .from("institution_applications")
    .select(
      "*, institution_categories(key, label), academic_structure_templates(key, name), organization_documents(*), provisioning_jobs(*)",
    )
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as InstitutionApplicationRow[];
}

export async function reviewApplicationRpc(params: {
  applicationId: string;
  action: "start_review" | "request_info" | "approve" | "reject" | "suspend" | "reactivate";
  notes?: string;
  selectedStages?: string[];
}): Promise<{ application_id: string; from_status: string; status: string }> {
  const { data, error } = await supabase.rpc("review_institution_application", {
    p_application_id: params.applicationId,
    p_action: params.action,
    p_notes: params.notes ?? null,
    p_selected_stages: params.selectedStages ?? null,
  });

  if (error) throw new Error(error.message);
  return data as { application_id: string; from_status: string; status: string };
}

export async function triggerProvisioningEdgeFunction(params: {
  applicationId: string;
  hostingMode?: HostingMode;
}): Promise<{
  accepted: boolean;
  deduplicated?: boolean;
  job_id: string;
  status: string;
}> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) {
    throw new Error("Platform administrator session expired. Please sign in again.");
  }

  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) {
    throw new Error("EXPO_PUBLIC_SUPABASE_URL is not configured");
  }

  const res = await fetch(`${supabaseUrl.replace(/\/$/, "")}/functions/v1/provision-institution`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      application_id: params.applicationId,
      ...(params.hostingMode ? { hosting_mode: params.hostingMode } : {}),
    }),
  });

  const json = (await res.json().catch(() => ({}))) as {
    error?: string;
    accepted?: boolean;
    deduplicated?: boolean;
    job_id?: string;
    status?: string;
  };

  if (!res.ok) {
    throw new Error(json.error || `Provisioning dispatch failed (${res.status})`);
  }

  return {
    accepted: Boolean(json.accepted),
    deduplicated: json.deduplicated,
    job_id: json.job_id || "",
    status: json.status || "provisioning",
  };
}

export async function fetchProvisioningJobs(): Promise<
  Array<
    ProvisioningJobRow & {
      institution_applications?: { name: string; proposed_slug: string; status: string } | null;
    }
  >
> {
  const { data, error } = await supabase
    .from("provisioning_jobs")
    .select("*, institution_applications(name, proposed_slug, status)")
    .order("created_at", { ascending: false });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as Array<
    ProvisioningJobRow & {
      institution_applications?: { name: string; proposed_slug: string; status: string } | null;
    }
  >;
}

export async function fetchProvisioningLogs(jobId: string): Promise<ProvisioningLogRow[]> {
  const { data, error } = await supabase
    .from("provisioning_logs")
    .select("*")
    .eq("job_id", jobId)
    .order("created_at", { ascending: true });

  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as ProvisioningLogRow[];
}

export async function fetchCategoriesAdmin(): Promise<InstitutionCategory[]> {
  const { data, error } = await supabase
    .from("institution_categories")
    .select("*")
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as InstitutionCategory[];
}

export async function upsertCategoryAdmin(
  adminId: string | null,
  category: Partial<InstitutionCategory> & { key: string; label: string },
): Promise<void> {
  const { error } = await supabase
    .from("institution_categories")
    .upsert(category as Record<string, unknown>, { onConflict: "key" });
  if (error) throw new Error(error.message);

  await writePlatformAuditLog({
    adminId,
    orgId: null,
    action: "INSTITUTION_CATEGORY_UPSERT",
    details: { key: category.key, label: category.label, is_active: category.is_active },
  });
}

export async function fetchTemplatesAdmin(): Promise<AcademicStructureTemplate[]> {
  const { data, error } = await supabase
    .from("academic_structure_templates")
    .select("*")
    .order("sort_order", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as AcademicStructureTemplate[];
}

export async function upsertTemplateAdmin(
  adminId: string | null,
  template: Partial<AcademicStructureTemplate> & { key: string; name: string },
): Promise<void> {
  const { error } = await supabase
    .from("academic_structure_templates")
    .upsert(template as Record<string, unknown>, { onConflict: "key" });
  if (error) throw new Error(error.message);

  await writePlatformAuditLog({
    adminId,
    orgId: null,
    action: "ACADEMIC_TEMPLATE_UPSERT",
    details: { key: template.key, name: template.name, country_code: template.country_code },
  });
}

// ── 0013: subscriptions, access control, plans (MFA-gated RPCs) ──
export type AccessMode = "auto" | "open" | "locked";

export interface OrgSubscriptionRow {
  org_id: string; plan_id: string | null; status: string; billing_cycle: string | null;
  currency_code: string | null; amount_minor: number | null; current_period_end: string | null;
  last_payment_at: string | null; provider_subscription_code: string | null; source: string;
}
export interface BillingEventRow {
  id: string; provider: string; event: string; org_id: string | null; reference: string | null;
  amount_minor: number | null; currency_code: string | null; outcome: string; detail: string | null; received_at: string;
}
export interface PlanAdminRow {
  id: string; name: string; slug: string; plan_key: string | null; billing_cycle: string;
  currency_code: string; currency_minor_units: number; price_minor: number | null; price_ngn: number | null;
  max_students: number | null; max_lecturers: number | null; is_active: boolean; sort_order: number;
  description: string | null; provider_plan_codes: Record<string, string> | null;
}

function rpcError(e: { message?: string } | null): Error {
  const m = e?.message ?? "Request failed";
  return new Error(m.startsWith("mfa_required") ? "mfa_required" : m);
}

export async function setOrgAccessRpc(orgId: string, mode: AccessMode, reason?: string) {
  const { data, error } = await supabase.rpc("set_org_access", { p_org_id: orgId, p_mode: mode, p_reason: reason ?? null });
  if (error) throw rpcError(error);
  return data as { portal_access: "open" | "restricted" };
}

export async function recordManualSubscriptionRpc(p: { orgId: string; planId: string; cycles: number; reference: string }) {
  const { data, error } = await supabase.rpc("record_manual_subscription", {
    p_org_id: p.orgId, p_plan_id: p.planId, p_cycles: p.cycles, p_reference: p.reference, p_amount_minor: null,
  });
  if (error) throw rpcError(error);
  return data as { paid_until: string; portal_access: "open" | "restricted" };
}

/** Returns null when the platform DB has no 0013 yet (console hides billing parts). */
export async function fetchSubscriptions(): Promise<OrgSubscriptionRow[] | null> {
  const { data, error } = await supabase.from("org_subscriptions").select("*");
  if (error) return null;
  return (data ?? []) as OrgSubscriptionRow[];
}

export async function fetchBillingEvents(): Promise<BillingEventRow[]> {
  const { data } = await supabase.from("billing_events").select("*").order("received_at", { ascending: false }).limit(40);
  return (data ?? []) as BillingEventRow[];
}

export async function fetchPlansAdmin(): Promise<PlanAdminRow[]> {
  const { data } = await supabase.from("subscription_plans").select("*").order("sort_order").order("price_minor");
  return (data ?? []) as PlanAdminRow[];
}

export async function upsertPlanAdmin(adminId: string | null, plan: Partial<PlanAdminRow> & { name: string; billing_cycle: string; currency_code: string; price_minor: number }, previous?: PlanAdminRow) {
  const slug = `${(plan.plan_key || plan.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${plan.billing_cycle}`;
  const priceChanged = previous && (previous.price_minor !== plan.price_minor || previous.currency_code !== plan.currency_code || previous.billing_cycle !== plan.billing_cycle);
  const row: Record<string, unknown> = {
    ...plan,
    slug,
    currency_code: plan.currency_code.toUpperCase(),
    // keep the legacy column meaningful for NGN plans (marketing site reads it)
    price_ngn: plan.currency_code.toUpperCase() === "NGN" ? plan.price_minor / 100 : previous?.price_ngn ?? 0,
    updated_at: new Date().toISOString(),
    // A new price needs a new Paystack plan; existing subscribers keep theirs.
    ...(priceChanged ? { provider_plan_codes: {} } : {}),
  };
  const q = plan.id
    ? supabase.from("subscription_plans").update(row).eq("id", plan.id)
    : supabase.from("subscription_plans").insert(row);
  const { error } = await q;
  if (error) throw rpcError(error);
  await writePlatformAuditLog({ adminId, orgId: null, action: plan.id ? "PLAN_UPDATED" : "PLAN_CREATED", details: { name: plan.name, cycle: plan.billing_cycle, currency: plan.currency_code, price_minor: plan.price_minor } });
}

export async function fetchTenantHealthChecks(): Promise<TenantHealthCheckRow[]> {
  const { data, error } = await supabase
    .from("tenant_health_checks")
    .select("*")
    .order("checked_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as unknown as TenantHealthCheckRow[];
}

export async function runLiveTenantHealthProbe(
  adminId: string | null,
  org: SafeOrgProjection,
): Promise<TenantHealthCheckRow> {
  const start = Date.now();
  let status: TenantHealthCheckRow["status"] = "healthy";
  let errText: string | null = null;

  if (!org.supabase_url) {
    status = "unreachable";
    errText = "Missing supabase_url on organization";
  } else {
    try {
      const res = await fetch(`${org.supabase_url.replace(/\/$/, "")}/rest/v1/`, {
        method: "HEAD",
      });
      if (res.status >= 500) {
        status = "degraded";
        errText = `HTTP ${res.status}`;
      }
    } catch (err) {
      status = "unreachable";
      errText = err instanceof Error ? err.message : String(err);
    }
  }

  const latency = Math.max(1, Date.now() - start);
  await supabase
    .from("organizations")
    .update({
      last_health_check_at: new Date().toISOString(),
      last_health_status: status,
    })
    .eq("id", org.id);

  await writePlatformAuditLog({
    adminId,
    orgId: org.id,
    action: "TENANT_HEALTH_CHECK_MANUAL",
    details: { status, latency_ms: latency, error: errText },
  });

  return {
    id: `probe-${org.id}-${start}`,
    org_id: org.id,
    checked_at: new Date().toISOString(),
    status,
    latency_ms: latency,
    schema_version: org.schema_version ?? null,
    error: errText,
  };
}
