/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Tenant Health Probe service recording latency & status into `tenant_health_checks`.
 */

import type { PlatformDataPlane } from "../types.js";

export interface HealthProbeInput {
  orgId: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  schemaVersion: string | null;
}

export async function runTenantHealthCheck(
  input: HealthProbeInput,
  platform: PlatformDataPlane,
  fetchImpl: typeof fetch = fetch,
): Promise<{ status: "healthy" | "degraded" | "unreachable"; latencyMs: number; error: string | null }> {
  const cleanUrl = input.supabaseUrl.replace(/\/$/, "");
  const start = Date.now();
  let status: "healthy" | "degraded" | "unreachable" = "healthy";
  let error: string | null = null;

  try {
    const res = await fetchImpl(`${cleanUrl}/rest/v1/`, {
      headers: {
        apikey: input.supabaseAnonKey,
      },
    });
    if (res.status >= 500) {
      status = "degraded";
      error = `Tenant API returned HTTP ${res.status}`;
    } else if (res.status === 404) {
      status = "degraded";
      error = "Tenant REST endpoint missing";
    }
  } catch (err) {
    status = "unreachable";
    error = err instanceof Error ? err.message : String(err);
  }

  const latencyMs = Math.max(1, Date.now() - start);
  await platform.recordHealthCheck({
    org_id: input.orgId,
    status,
    latency_ms: latencyMs,
    schema_version: input.schemaVersion,
    error,
  });

  return { status, latencyMs, error };
}
