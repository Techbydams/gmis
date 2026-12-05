/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Pure control-plane request handler for `provision-institution`.
 *
 * Security invariants enforced here:
 *   1. Valid Supabase Auth JWT + active `platform_admins` (`is_active = TRUE`) required.
 *      Unauthenticated requests return 401; non-admin / inactive admins return 403.
 *   2. Application MUST already be in `'approved'` or `'provision_failed'` status.
 *      Calling on `'draft'`, `'submitted'`, `'under_review'`, `'info_required'`, `'rejected'`,
 *      or `'active'` returns 403 and touches zero external cloud resources.
 *   3. Single job lock via `provisioning_jobs` (`UNIQUE(application_id)`):
 *      - Concurrent dispatch on an active fresh job returns 202 `{ deduplicated: true }`.
 *      - Retry on `'provision_failed'` reuses the SAME `provisioning_jobs` row,
 *        keeping `supabase_project_ref` and `completed_steps[]` intact.
 *   4. Platform admin must be at aal2 (authenticator step done).
 *   5. Worker endpoints are an ordered list (platform table + the legacy env URL).
 *      Dispatch tries the next endpoint when one is unreachable, times out or
 *      answers non-2xx. The job row is created ONCE before the first attempt, so
 *      failover can never create a duplicate job; the worker's job lease stops two
 *      workers running the same job if a slow first call actually landed.
 *   6. `action: "resend_invite"` re-issues the school admin's single-use set-password
 *      link for an already set-up school (rate limited, audited).
 *   7. Control plane NEVER executes Postgres DDL or accesses `SUPABASE_MANAGEMENT_TOKEN`;
 *      it signs `{ job_id, application_id, idempotency_key, exp }` with
 *      `PROVISIONING_WORKER_SIGNING_SECRET` and dispatches to `PROVISIONING_WORKER_URL`.
 */

export interface AdminRecord {
  id: string;
  email: string;
  is_active: boolean;
}

export interface ApplicationRow {
  id: string;
  org_id: string | null;
  proposed_slug: string;
  hosting_mode: "managed_create" | "byo_verified";
  status: string;
}

export interface ProvisionJobRow {
  id: string;
  application_id: string;
  org_id: string | null;
  idempotency_key: string;
  hosting_mode: "managed_create" | "byo_verified";
  status: "queued" | "running" | "waiting_project_ready" | "completed" | "failed";
  completed_steps: string[];
  supabase_project_ref: string | null;
  attempt_count: number;
  heartbeat_at: string | null;
  credentials_sent_at?: string | null;
}

export interface WorkerEndpoint {
  id: string;
  label: string;
  url: string;
  /** Per-endpoint signing secret; falls back to the deployment-wide secret. */
  signing_secret: string | null;
}

export interface ControlPlaneStore {
  getUserFromJwt(jwt: string): Promise<{ id: string; email?: string | null; aal?: string | null } | null>;
  /** Enabled worker endpoints, best priority first. Optional: env URL only when absent. */
  listWorkerEndpoints?(): Promise<WorkerEndpoint[]>;
  getActivePlatformAdmin(supabaseUid: string): Promise<AdminRecord | null>;
  getApplicationById(applicationId: string): Promise<ApplicationRow | null>;
  getProvisioningJobByAppId(applicationId: string): Promise<ProvisionJobRow | null>;
  createProvisioningJob(input: {
    application_id: string;
    org_id: string | null;
    idempotency_key: string;
    hosting_mode: "managed_create" | "byo_verified";
    triggered_by: string;
    heartbeat_at: string;
  }): Promise<ProvisionJobRow>;
  requeueProvisioningJob(input: {
    job_id: string;
    hosting_mode: "managed_create" | "byo_verified";
    triggered_by: string;
    heartbeat_at: string;
    attempt_count: number;
  }): Promise<ProvisionJobRow>;
  markJobFailed(jobId: string, applicationId: string, errorMessage: string): Promise<void>;
  setApplicationProvisioning(applicationId: string): Promise<void>;
  appendProvisioningLog(input: {
    job_id: string;
    step_name: string;
    level: "info" | "warn" | "error";
    message: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
  writeAuditLog(input: {
    admin_id: string;
    org_id: string | null;
    action: string;
    details: string;
  }): Promise<void>;
}

export interface ControlPlaneDeps {
  store: ControlPlaneStore;
  /** Legacy/env endpoint, tried after the table's endpoints. May be empty when the table has some. */
  workerUrl: string;
  workerSigningSecret: string;
  /** First call may hit a cold free-tier host (about a minute to wake). */
  firstAttemptTimeoutMs?: number;
  nextAttemptTimeoutMs?: number;
  /** Stop trying new endpoints after this long (Edge Functions end at ~150s). */
  totalBudgetMs?: number;
  fetchImpl?: typeof fetch;
  nowMs?: () => number;
  uuidGenerator?: () => string;
  staleHeartbeatMs?: number;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_STALE_HEARTBEAT_MS = 5 * 60 * 1000;

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "https://gmis.app",
  "Vary": "Origin",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json",
    },
  });
}

function toHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export async function signHmacSha256Hex(
  secret: string,
  message: string,
): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return toHex(sig);
}

export async function handleProvisionRequest(
  req: Request,
  deps: ControlPlaneDeps,
): Promise<Response> {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authHeader = req.headers.get("authorization") ?? req.headers.get("Authorization") ?? "";
  const jwt = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!jwt) {
    return jsonResponse({ error: "Missing Bearer token" }, 401);
  }

  const user = await deps.store.getUserFromJwt(jwt);
  if (!user) {
    return jsonResponse({ error: "Invalid or expired authentication token" }, 401);
  }

  const admin = await deps.store.getActivePlatformAdmin(user.id);
  if (!admin || !admin.is_active) {
    return jsonResponse(
      { error: "Active platform administrator privileges required" },
      403,
    );
  }

  if (user.aal !== "aal2") {
    return jsonResponse({ error: "Two-step verification is required" }, 403);
  }

  let body: { application_id?: unknown; hosting_mode?: unknown; action?: unknown };
  try {
    body = (await req.json()) as { application_id?: unknown; hosting_mode?: unknown; action?: unknown };
  } catch {
    return jsonResponse({ error: "Malformed JSON payload" }, 400);
  }

  const applicationId = typeof body.application_id === "string" ? body.application_id.trim() : "";
  if (!UUID_REGEX.test(applicationId)) {
    return jsonResponse({ error: "Valid application_id UUID is required" }, 400);
  }

  const app = await deps.store.getApplicationById(applicationId);
  if (!app) {
    return jsonResponse({ error: "Institution application not found" }, 404);
  }

  if (body.action === "resend_invite") {
    return await handleResendInvite(app, admin, deps);
  }

  // Strict approval gate: provisioning NEVER starts unless already approved or retryable failure
  if (app.status !== "approved" && app.status !== "provision_failed") {
    return jsonResponse(
      {
        error: `Application cannot be provisioned in status '${app.status}'. Approval required first.`,
        status: app.status,
      },
      403,
    );
  }

  const requestedMode = body.hosting_mode === "byo_verified" || body.hosting_mode === "managed_create"
    ? body.hosting_mode
    : app.hosting_mode;

  const nowMs = (deps.nowMs ?? Date.now)();
  const nowIso = new Date(nowMs).toISOString();
  const staleWindowMs = deps.staleHeartbeatMs ?? DEFAULT_STALE_HEARTBEAT_MS;

  const existingJob = await deps.store.getProvisioningJobByAppId(applicationId);
  let job: ProvisionJobRow;
  let isRetry = false;

  if (existingJob) {
    const inFlight =
      existingJob.status === "queued" ||
      existingJob.status === "running" ||
      existingJob.status === "waiting_project_ready";
    const lastBeatMs = existingJob.heartbeat_at ? Date.parse(existingJob.heartbeat_at) : 0;
    const isFresh = Number.isFinite(lastBeatMs) && nowMs - lastBeatMs < staleWindowMs;

    if (inFlight && isFresh) {
      return jsonResponse(
        {
          accepted: true,
          deduplicated: true,
          job_id: existingJob.id,
          application_id: applicationId,
          status: existingJob.status,
        },
        202,
      );
    }

    if (existingJob.status === "completed") {
      return jsonResponse(
        { error: "Provisioning job has already completed for this application", job_id: existingJob.id },
        403,
      );
    }

    isRetry = true;
    job = await deps.store.requeueProvisioningJob({
      job_id: existingJob.id,
      hosting_mode: requestedMode,
      triggered_by: admin.id,
      heartbeat_at: nowIso,
      attempt_count: (existingJob.attempt_count ?? 0) + 1,
    });
  } else {
    job = await deps.store.createProvisioningJob({
      application_id: applicationId,
      org_id: app.org_id,
      idempotency_key: `prov:${applicationId}`,
      hosting_mode: requestedMode,
      triggered_by: admin.id,
      heartbeat_at: nowIso,
    });
  }

  await deps.store.setApplicationProvisioning(applicationId);
  await deps.store.appendProvisioningLog({
    job_id: job.id,
    step_name: "STEP_0_DISPATCH",
    level: "info",
    message: isRetry
      ? `Retrying provisioning (attempt #${job.attempt_count}, resuming from project=${job.supabase_project_ref ?? "new"})`
      : `Provisioning dispatch initiated by ${admin.email}`,
    metadata: {
      hosting_mode: job.hosting_mode,
      completed_steps: job.completed_steps,
    },
  });

  await deps.store.writeAuditLog({
    admin_id: admin.id,
    org_id: app.org_id,
    action: isRetry ? "PROVISION_RETRIED" : "PROVISION_TRIGGERED",
    details: JSON.stringify({
      application_id: applicationId,
      proposed_slug: app.proposed_slug,
      job_id: job.id,
      hosting_mode: job.hosting_mode,
      attempt_count: job.attempt_count,
    }),
  });

  const dispatch = await dispatchWithFailover(
    {
      job_id: job.id,
      application_id: applicationId,
      org_id: app.org_id,
      idempotency_key: job.idempotency_key,
      hosting_mode: job.hosting_mode,
      trigger_source: isRetry ? "retry" : "initial",
    },
    deps,
    job.id,
  );

  if (!dispatch.ok) {
    const msg = `Provisioning worker unavailable: ${dispatch.summary}`;
    await deps.store.markJobFailed(job.id, applicationId, msg);
    await deps.store.appendProvisioningLog({
      job_id: job.id,
      step_name: "STEP_0_DISPATCH",
      level: "error",
      message: msg,
    });
    return jsonResponse({ error: msg, job_id: job.id }, 502);
  }

  return jsonResponse(
    {
      accepted: true,
      deduplicated: false,
      job_id: job.id,
      application_id: applicationId,
      hosting_mode: job.hosting_mode,
      attempt_count: job.attempt_count,
      status: "provisioning",
    },
    202,
  );
}

async function resolveEndpoints(deps: ControlPlaneDeps): Promise<WorkerEndpoint[]> {
  const fromTable = deps.store.listWorkerEndpoints ? await deps.store.listWorkerEndpoints() : [];
  const list = fromTable.map((e) => ({ ...e, url: e.url.replace(/\/$/, "") }));
  const legacy = (deps.workerUrl || "").replace(/\/$/, "");
  if (legacy && !list.some((e) => e.url === legacy)) {
    list.push({ id: "env", label: "default", url: legacy, signing_secret: null });
  }
  return list;
}

/**
 * Sends the signed dispatch to each endpoint in order until one accepts it.
 * Every attempt is a fresh signature over the SAME job id and idempotency key.
 */
async function dispatchWithFailover(
  payloadBase: Record<string, unknown>,
  deps: ControlPlaneDeps,
  jobId: string,
): Promise<{ ok: boolean; summary: string; attempts: Array<{ label: string; outcome: string }> }> {
  const endpoints = await resolveEndpoints(deps);
  const attempts: Array<{ label: string; outcome: string }> = [];
  if (endpoints.length === 0) {
    return { ok: false, summary: "no worker endpoint is configured", attempts };
  }
  const nowFn = deps.nowMs ?? Date.now;
  const startedMs = nowFn();
  const budget = deps.totalBudgetMs ?? 135000;
  const fetchFn = deps.fetchImpl ?? fetch;

  for (let i = 0; i < endpoints.length; i++) {
    const ep = endpoints[i];
    if (i > 0 && nowFn() - startedMs > budget) {
      attempts.push({ label: ep.label, outcome: "skipped_time_budget" });
      break;
    }
    const ts = Math.floor(nowFn() / 1000);
    const rawBody = JSON.stringify({
      ...payloadBase,
      exp: ts + 120,
      nonce: (deps.uuidGenerator ?? (() => crypto.randomUUID()))(),
    });
    const secret = ep.signing_secret || deps.workerSigningSecret;
    const signatureHex = await signHmacSha256Hex(secret, `${ts}.${rawBody}`);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      i === 0 ? (deps.firstAttemptTimeoutMs ?? 65000) : (deps.nextAttemptTimeoutMs ?? 25000),
    );
    let outcome = "unreachable";
    try {
      const res = await fetchFn(`${ep.url}/jobs/provision`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-GMIS-Timestamp": String(ts),
          "X-GMIS-Signature": `sha256=${signatureHex}`,
          "X-GMIS-Idempotency-Key": String(payloadBase.idempotency_key ?? ""),
        },
        body: rawBody,
        signal: controller.signal,
      });
      if (res.ok || res.status === 202) {
        attempts.push({ label: ep.label, outcome: "accepted" });
        if (i > 0) {
          await deps.store.appendProvisioningLog({
            job_id: jobId,
            step_name: "STEP_0_DISPATCH",
            level: "warn",
            message: `Dispatched via fallback worker '${ep.label}' after: ${attempts.slice(0, -1).map((a) => `${a.label}=${a.outcome}`).join(", ")}`,
          });
        }
        return { ok: true, summary: "accepted", attempts };
      }
      outcome = `http_${res.status}`;
    } catch (err) {
      outcome = (err as { name?: string })?.name === "AbortError" ? "timeout" : "unreachable";
    } finally {
      clearTimeout(timer);
    }
    attempts.push({ label: ep.label, outcome });
    await deps.store
      .appendProvisioningLog({
        job_id: jobId,
        step_name: "STEP_0_DISPATCH",
        level: "warn",
        message: `Worker '${ep.label}' did not accept the job (${outcome})${i < endpoints.length - 1 ? "; trying the next one" : ""}`,
      })
      .catch(() => undefined);
  }
  return {
    ok: false,
    summary: attempts.map((a) => `${a.label}=${a.outcome}`).join(", "),
    attempts,
  };
}

const RESEND_COOLDOWN_MS = 60 * 1000;

async function handleResendInvite(
  app: ApplicationRow,
  admin: AdminRecord,
  deps: ControlPlaneDeps,
): Promise<Response> {
  if (app.status !== "active" && app.status !== "provisioned") {
    return jsonResponse(
      { error: `An invite can only be resent for a school that is set up (status '${app.status}').`, status: app.status },
      403,
    );
  }
  const job = await deps.store.getProvisioningJobByAppId(app.id);
  if (!job || job.status !== "completed") {
    return jsonResponse({ error: "Setup has not completed for this school yet." }, 403);
  }
  const nowMs = (deps.nowMs ?? Date.now)();
  const lastSent = job.credentials_sent_at ? Date.parse(job.credentials_sent_at) : 0;
  if (Number.isFinite(lastSent) && nowMs - lastSent < RESEND_COOLDOWN_MS) {
    return jsonResponse({ error: "An invite was sent a moment ago. Wait a minute before resending." }, 429);
  }
  const dispatch = await dispatchWithFailover(
    {
      action: "resend_invite",
      job_id: job.id,
      application_id: app.id,
      org_id: app.org_id,
      idempotency_key: job.idempotency_key,
      hosting_mode: job.hosting_mode,
      trigger_source: "retry",
    },
    deps,
    job.id,
  );
  if (!dispatch.ok) {
    return jsonResponse({ error: `Provisioning worker unavailable: ${dispatch.summary}`, job_id: job.id }, 502);
  }
  await deps.store.writeAuditLog({
    admin_id: admin.id,
    org_id: app.org_id,
    action: "INVITE_RESEND_REQUESTED",
    details: JSON.stringify({ application_id: app.id, job_id: job.id }),
  });
  return jsonResponse({ accepted: true, job_id: job.id, action: "resend_invite" }, 202);
}
