/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Supabase REST / Vault / Auth Admin / Resend Email adapters used by the
 * Dedicated Provisioning Worker at runtime.
 */

import type {
  ApplicationDetail,
  AuthAdminAdapter,
  EmailSenderAdapter,
  PlatformDataPlane,
  ProvisioningJobDetail,
  TemplateSeedData,
  VaultAdapter,
} from "../types.js";

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export class SupabasePlatformAdapter implements PlatformDataPlane, VaultAdapter {
  private readonly baseUrl: string;
  private readonly serviceKey: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: {
    platformSupabaseUrl: string;
    platformServiceRoleKey: string;
    fetchImpl?: typeof fetch;
  }) {
    this.baseUrl = params.platformSupabaseUrl.replace(/\/$/, "");
    this.serviceKey = params.platformServiceRoleKey;
    this.fetchFn = params.fetchImpl ?? fetch;
  }

  private async rest<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}/rest/v1${path}`, {
      ...init,
      headers: {
        apikey: this.serviceKey,
        Authorization: `Bearer ${this.serviceKey}`,
        "Content-Type": "application/json",
        Prefer: "return=representation",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Platform REST ${path} failed (${res.status}): ${txt.slice(0, 280)}`);
    }
    const text = await res.text();
    return text ? (JSON.parse(text) as T) : (undefined as unknown as T);
  }

  async getJob(jobId: string): Promise<ProvisioningJobDetail | null> {
    const rows = await this.rest<ProvisioningJobDetail[]>(
      `/provisioning_jobs?id=eq.${encodeURIComponent(jobId)}&select=*&limit=1`,
    );
    return rows[0] ?? null;
  }

  async getApplication(applicationId: string): Promise<ApplicationDetail | null> {
    const rows = await this.rest<ApplicationDetail[]>(
      `/institution_applications?id=eq.${encodeURIComponent(applicationId)}&select=*&limit=1`,
    );
    return rows[0] ?? null;
  }

  async getTemplate(templateId: string | null): Promise<TemplateSeedData | null> {
    if (!templateId) return null;
    const rows = await this.rest<TemplateSeedData[]>(
      `/academic_structure_templates?id=eq.${encodeURIComponent(templateId)}&select=*&limit=1`,
    );
    return rows[0] ?? null;
  }

  async getOrganizationBySlug(slug: string) {
    const rows = await this.rest<
      Array<{ id: string; vault_db_pass_id: string | null; vault_service_key_id: string | null }>
    >(
      `/organizations?slug=eq.${encodeURIComponent(slug)}&select=id,vault_db_pass_id,vault_service_key_id&limit=1`,
    );
    return rows[0] ?? null;
  }

  async updateJob(
    jobId: string,
    patch: Partial<ProvisioningJobDetail> & { completed_at?: string | null },
  ): Promise<void> {
    await this.rest(`/provisioning_jobs?id=eq.${encodeURIComponent(jobId)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
  }

  async updateApplication(
    applicationId: string,
    patch: Record<string, unknown>,
  ): Promise<void> {
    await this.rest(
      `/institution_applications?id=eq.${encodeURIComponent(applicationId)}`,
      {
        method: "PATCH",
        body: JSON.stringify(patch),
      },
    );
  }

  async upsertOrganization(payload: Record<string, unknown>): Promise<{ id: string }> {
    const rows = await this.rest<Array<{ id: string }>>(
      "/organizations?on_conflict=slug",
      {
        method: "POST",
        headers: {
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify(payload),
      },
    );
    if (!rows[0]?.id) {
      throw new Error("upsertOrganization returned no row id");
    }
    return rows[0];
  }

  async syncOrgFeatures(orgId: string, featureKeys: string[]): Promise<void> {
    if (!featureKeys.length) {
      await this.rest("/rpc/provision_org_features", {
        method: "POST",
        body: JSON.stringify({ p_org_id: orgId }),
      });
      return;
    }

    const features = await this.rest<Array<{ id: string; key: string }>>(
      "/features?select=id,key",
    );
    const wanted = new Set(featureKeys.map((k) => k.toLowerCase()));
    const rows = features.map((f) => ({
      org_id: orgId,
      feature_id: f.id,
      is_enabled: wanted.has(f.key.toLowerCase()),
    }));

    if (rows.length > 0) {
      await this.rest("/org_feature_toggles?on_conflict=org_id,feature_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(rows),
      });
    }
  }

  async appendLog(input: {
    job_id: string;
    step_name: string;
    level: "debug" | "info" | "warn" | "error";
    message: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.rest("/provisioning_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        job_id: input.job_id,
        step_name: input.step_name,
        level: input.level,
        message: input.message,
        metadata: input.metadata ?? {},
      }),
    });
  }

  async recordHealthCheck(input: {
    org_id: string;
    status: "healthy" | "degraded" | "unreachable" | "unknown";
    latency_ms: number | null;
    schema_version: string | null;
    error: string | null;
  }): Promise<void> {
    await this.rest("/tenant_health_checks", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify(input),
    });

    await this.rest(`/organizations?id=eq.${encodeURIComponent(input.org_id)}`, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        last_health_check_at: new Date().toISOString(),
        last_health_status: input.status,
        ...(input.schema_version ? { schema_version: input.schema_version } : {}),
      }),
    });
  }

  async writeAuditLog(input: {
    admin_id: string | null;
    org_id: string | null;
    action: string;
    details: string;
  }): Promise<void> {
    await this.rest("/audit_logs", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        admin_id: input.admin_id,
        org_id: input.org_id,
        action: input.action,
        details: input.details,
      }),
    });
  }

  // Vault RPC integration (expects Phase 0/Vault helper RPCs in Platform DB)
  async createSecret(
    name: string,
    secret: string,
    description: string,
  ): Promise<string> {
    const id = await this.rest<string>("/rpc/create_vault_secret", {
      method: "POST",
      body: JSON.stringify({
        p_name: name,
        p_secret: secret,
        p_description: description,
      }),
    });
    if (!id) throw new Error(`Vault create_vault_secret returned empty id for ${name}`);
    return id;
  }

  async readSecret(vaultSecretId: string): Promise<string> {
    const val = await this.rest<string | null>("/rpc/read_vault_secret", {
      method: "POST",
      body: JSON.stringify({ p_secret_id: vaultSecretId }),
    });
    if (!val) throw new Error(`Vault secret ${vaultSecretId} not found`);
    return val;
  }
}

export class HttpAuthAdminAdapter implements AuthAdminAdapter {
  private readonly fetchFn: typeof fetch;

  constructor(fetchImpl?: typeof fetch) {
    this.fetchFn = fetchImpl ?? fetch;
  }

  async ensureTenantSuperAdmin(input: {
    tenantUrl: string;
    serviceRoleKey: string;
    email: string;
    fullName: string;
    redirectTo: string;
  }): Promise<{
    uid: string;
    inviteLink: string | null;
    createdNewAuthUser: boolean;
  }> {
    const base = input.tenantUrl.replace(/\/$/, "");
    const headers = {
      apikey: input.serviceRoleKey,
      Authorization: `Bearer ${input.serviceRoleKey}`,
      "Content-Type": "application/json",
    };

    // 1. Check if user already exists (safe retry behavior)
    const listRes = await this.fetchFn(
      `${base}/auth/v1/admin/users?page=1&per_page=100`,
      { headers },
    );
    let uid: string | null = null;
    let createdNewAuthUser = false;

    if (listRes.ok) {
      const listJson = (await listRes.json()) as {
        users?: Array<{ id: string; email?: string }>;
      };
      const match = (listJson.users ?? []).find(
        (u) => (u.email || "").toLowerCase() === input.email.toLowerCase(),
      );
      if (match) uid = match.id;
    }

    if (!uid) {
      const createRes = await this.fetchFn(`${base}/auth/v1/admin/users`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          email: input.email,
          email_confirm: true,
          user_metadata: {
            full_name: input.fullName,
            role: "super_admin",
          },
        }),
      });
      if (!createRes.ok) {
        const txt = await createRes.text().catch(() => "");
        throw new Error(`Failed to create tenant Auth user (${createRes.status}): ${txt.slice(0, 200)}`);
      }
      const created = (await createRes.json()) as { id: string };
      uid = created.id;
      createdNewAuthUser = true;
    }

    // 2. Generate single-use password setup / recovery link
    const linkRes = await this.fetchFn(`${base}/auth/v1/admin/generate_link`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        type: "recovery",
        email: input.email,
        options: { redirectTo: input.redirectTo },
      }),
    });

    let inviteLink: string | null = null;
    if (linkRes.ok) {
      const linkJson = (await linkRes.json()) as {
        properties?: { action_link?: string };
        action_link?: string;
      };
      inviteLink = linkJson.properties?.action_link ?? linkJson.action_link ?? null;
    }

    return { uid, inviteLink, createdNewAuthUser };
  }
}

export class ResendEmailAdapter implements EmailSenderAdapter {
  private readonly apiKey: string;
  private readonly fromEmail: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: {
    apiKey: string;
    fromEmail: string;
    fetchImpl?: typeof fetch;
  }) {
    this.apiKey = params.apiKey;
    this.fromEmail = params.fromEmail;
    this.fetchFn = params.fetchImpl ?? fetch;
  }

  async sendAdminOnboardingInvite(input: {
    toEmail: string;
    adminName: string;
    institutionName: string;
    portalUrl: string;
    inviteLink: string | null;
  }): Promise<void> {
    const setupUrl = input.inviteLink || `${input.portalUrl}/admin-login`;
    const res = await this.fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.fromEmail,
        to: [input.toEmail],
        subject: `Your GMIS Portal is Ready — ${input.institutionName.replace(/[\r\n]+/g, " ")}`,
        // Applicant-supplied values are escaped before entering the HTML body.
        html: `<p>Hello ${escapeHtml(input.adminName)},</p>
               <p>Your institutional portal for <strong>${escapeHtml(input.institutionName)}</strong> is live at <a href="${escapeHtml(input.portalUrl)}">${escapeHtml(input.portalUrl)}</a>.</p>
               <p>Complete your administrator password setup using your single-use link: <a href="${escapeHtml(setupUrl)}">Set Administrator Password</a></p>`,
      }),
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Resend email dispatch failed (${res.status}): ${txt.slice(0, 200)}`);
    }
  }
}
