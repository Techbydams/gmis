/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Canonical environment & redaction utilities for the GMIS Provisioning Worker.
 * Notice `workers/provisioning-worker` is the ONLY component permitted to hold:
 *   - SUPABASE_MANAGEMENT_TOKEN
 *   - SUPABASE_ORG_ID
 *   - PROVISIONING_EMAIL_API_KEY
 */

export interface WorkerConfig {
  port: number;
  platformSupabaseUrl: string;
  platformServiceRoleKey: string;
  workerSigningSecret: string;
  supabaseManagementToken: string;
  supabaseOrgId: string;
  supabaseDefaultRegion: string;
  provisioningEmailApiKey: string;
  provisioningEmailFrom: string;
  /** Optional PEM for verifying the Supabase pooler certificate. */
  dbCaPem: string | undefined;
  portalDomain: string;
  readyPollIntervalMs: number;
  readyTimeoutMs: number;
}

const REGION_BY_COUNTRY: Record<string, string> = {
  NG: "eu-west-1",
  BJ: "eu-west-1",
  GH: "eu-west-1",
  KE: "eu-central-1",
  ZA: "eu-west-1",
  GB: "eu-west-2",
  FR: "eu-central-1",
  DE: "eu-central-1",
  US: "us-east-1",
  CA: "ca-central-1",
};

export function resolveRegionForCountry(
  countryCode: string,
  defaultRegion: string,
): string {
  const cc = (countryCode || "").trim().toUpperCase();
  return REGION_BY_COUNTRY[cc] ?? (defaultRegion || "eu-west-1");
}

export function resolvePoolerHost(region: string): string {
  const safeRegion = (region || "eu-west-1").trim().toLowerCase();
  return `aws-0-${safeRegion}.pooler.supabase.com`;
}

export function loadWorkerConfigFromEnv(
  env: Record<string, string | undefined> = process.env,
): WorkerConfig {
  const required = [
    "PLATFORM_SUPABASE_URL",
    "PLATFORM_SERVICE_ROLE_KEY",
    "PROVISIONING_WORKER_SIGNING_SECRET",
    "SUPABASE_MANAGEMENT_TOKEN",
    "SUPABASE_ORG_ID",
  ] as const;

  const emailKey = (env.PLATFORM_EMAIL_API_KEY || env.PROVISIONING_EMAIL_API_KEY || "").trim();
  const missing: string[] = required.filter((k) => !env[k] || !env[k]!.trim());
  if (!emailKey) missing.push("PLATFORM_EMAIL_API_KEY (or PROVISIONING_EMAIL_API_KEY)");
  if (missing.length > 0) {
    throw new Error(`Missing required provisioning worker secrets: ${missing.join(", ")}`);
  }

  return {
    port: Number(env.PORT || "8787"),
    platformSupabaseUrl: env.PLATFORM_SUPABASE_URL!.trim().replace(/\/$/, ""),
    platformServiceRoleKey: env.PLATFORM_SERVICE_ROLE_KEY!.trim(),
    workerSigningSecret: env.PROVISIONING_WORKER_SIGNING_SECRET!.trim(),
    supabaseManagementToken: env.SUPABASE_MANAGEMENT_TOKEN!.trim(),
    supabaseOrgId: env.SUPABASE_ORG_ID!.trim(),
    supabaseDefaultRegion: (env.SUPABASE_DEFAULT_REGION || "eu-west-1").trim(),
    provisioningEmailApiKey: emailKey,
    provisioningEmailFrom: (env.PLATFORM_EMAIL_FROM || env.PROVISIONING_EMAIL_FROM || "GMIS <noreply@gmis.app>").trim(),
    dbCaPem: env.GMIS_DB_CA_PEM?.trim()
      ? env.GMIS_DB_CA_PEM.split("\\n").join("\n").trim()
      : undefined,
    portalDomain: (env.GMIS_PORTAL_DOMAIN || "gmis.app").trim(),
    readyPollIntervalMs: Number(env.READY_POLL_INTERVAL_MS || "5000"),
    readyTimeoutMs: Number(env.READY_TIMEOUT_MS || "240000"),
  };
}

export function redactSecrets(input: string, secrets: string[]): string {
  let sanitized = input;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      sanitized = sanitized.split(s).join("[REDACTED]");
    }
  }
  return sanitized;
}
