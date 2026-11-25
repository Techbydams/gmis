/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Supabase Management API v1 Adapter (Worker-only — holds SUPABASE_MANAGEMENT_TOKEN).
 * Also performs reachability checks for `byo_verified` institution Supabase projects.
 */

import type {
  ManagedProjectInfo,
  ManagementApiAdapter,
  ProjectApiKeys,
} from "../types.js";

export class HttpManagementApiAdapter implements ManagementApiAdapter {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: {
    managementToken: string;
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  }) {
    this.token = params.managementToken;
    this.baseUrl = (params.baseUrl || "https://api.supabase.com/v1").replace(/\/$/, "");
    this.fetchFn = params.fetchImpl ?? fetch;
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Supabase Management API ${path} failed (${res.status}): ${text.slice(0, 300)}`);
    }
    return (await res.json()) as T;
  }

  async findProjectByName(name: string): Promise<ManagedProjectInfo | null> {
    const list = await this.requestJson<ManagedProjectInfo[]>("/projects");
    const target = name.trim().toLowerCase();
    return list.find((p) => p.name.trim().toLowerCase() === target) ?? null;
  }

  async getProject(projectRef: string): Promise<ManagedProjectInfo> {
    return this.requestJson<ManagedProjectInfo>(`/projects/${encodeURIComponent(projectRef)}`);
  }

  async createProject(input: {
    name: string;
    organizationId: string;
    region: string;
    dbPass: string;
  }): Promise<ManagedProjectInfo> {
    return this.requestJson<ManagedProjectInfo>("/projects", {
      method: "POST",
      body: JSON.stringify({
        name: input.name,
        organization_id: input.organizationId,
        region: input.region,
        plan: "free",
        db_pass: input.dbPass,
      }),
    });
  }

  async getProjectApiKeys(projectRef: string): Promise<ProjectApiKeys> {
    const keys = await this.requestJson<
      Array<{ name: string; api_key: string }>
    >(`/projects/${encodeURIComponent(projectRef)}/api-keys`);

    const anon = keys.find((k) => k.name === "anon")?.api_key;
    const serviceRole = keys.find((k) => k.name === "service_role")?.api_key;
    if (!anon || !serviceRole) {
      throw new Error(`Missing anon or service_role API keys for project ${projectRef}`);
    }
    return { anonKey: anon, serviceRoleKey: serviceRole };
  }

  async verifyExternalSupabaseReachable(
    supabaseUrl: string,
    serviceRoleKey: string,
  ): Promise<void> {
    const cleanUrl = supabaseUrl.replace(/\/$/, "");
    if (!cleanUrl.startsWith("https://")) {
      throw new Error("BYO Supabase URL must use HTTPS");
    }

    const res = await this.fetchFn(`${cleanUrl}/auth/v1/health`, {
      headers: {
        apikey: serviceRoleKey,
        Authorization: `Bearer ${serviceRoleKey}`,
      },
    });
    if (!res.ok) {
      throw new Error(`BYO Supabase health verification failed (${res.status})`);
    }
  }
}

export function extractProjectRefFromUrl(supabaseUrl: string): string {
  const match = supabaseUrl.trim().match(/^https:\/\/([a-z0-9-]+)\.supabase\.co/i);
  if (!match) {
    throw new Error(`Unable to derive Supabase project ref from URL: ${supabaseUrl}`);
  }
  return match[1].toLowerCase();
}
