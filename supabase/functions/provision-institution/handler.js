"use strict";
/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CORS_HEADERS = void 0;
exports.signHmacSha256Hex = signHmacSha256Hex;
exports.handleProvisionRequest = handleProvisionRequest;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_STALE_HEARTBEAT_MS = 5 * 60 * 1000;
exports.CORS_HEADERS = {
    "Access-Control-Allow-Origin": "https://gmis.app",
    "Vary": "Origin",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function jsonResponse(body, status) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...exports.CORS_HEADERS,
            "Content-Type": "application/json",
        },
    });
}
function toHex(buffer) {
    const bytes = new Uint8Array(buffer);
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
        out += bytes[i].toString(16).padStart(2, "0");
    }
    return out;
}
async function signHmacSha256Hex(secret, message) {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
    return toHex(sig);
}
async function handleProvisionRequest(req, deps) {
    if (req.method === "OPTIONS") {
        return new Response("ok", { status: 200, headers: exports.CORS_HEADERS });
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
        return jsonResponse({ error: "Active platform administrator privileges required" }, 403);
    }
    if (user.aal !== "aal2") {
        return jsonResponse({ error: "Two-step verification is required" }, 403);
    }
    let body;
    try {
        body = (await req.json());
    }
    catch {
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
        return jsonResponse({
            error: `Application cannot be provisioned in status '${app.status}'. Approval required first.`,
            status: app.status,
        }, 403);
    }
    const requestedMode = body.hosting_mode === "byo_verified" || body.hosting_mode === "managed_create"
        ? body.hosting_mode
        : app.hosting_mode;
    const nowMs = (deps.nowMs ?? Date.now)();
    const nowIso = new Date(nowMs).toISOString();
    const staleWindowMs = deps.staleHeartbeatMs ?? DEFAULT_STALE_HEARTBEAT_MS;
    const existingJob = await deps.store.getProvisioningJobByAppId(applicationId);
    let job;
    let isRetry = false;
    if (existingJob) {
        const inFlight = existingJob.status === "queued" ||
            existingJob.status === "running" ||
            existingJob.status === "waiting_project_ready";
        const lastBeatMs = existingJob.heartbeat_at ? Date.parse(existingJob.heartbeat_at) : 0;
        const isFresh = Number.isFinite(lastBeatMs) && nowMs - lastBeatMs < staleWindowMs;
        if (inFlight && isFresh) {
            return jsonResponse({
                accepted: true,
                deduplicated: true,
                job_id: existingJob.id,
                application_id: applicationId,
                status: existingJob.status,
            }, 202);
        }
        if (existingJob.status === "completed") {
            return jsonResponse({ error: "Provisioning job has already completed for this application", job_id: existingJob.id }, 403);
        }
        isRetry = true;
        job = await deps.store.requeueProvisioningJob({
            job_id: existingJob.id,
            hosting_mode: requestedMode,
            triggered_by: admin.id,
            heartbeat_at: nowIso,
            attempt_count: (existingJob.attempt_count ?? 0) + 1,
        });
    }
    else {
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
    const dispatch = await dispatchWithFailover({
        job_id: job.id,
        application_id: applicationId,
        org_id: app.org_id,
        idempotency_key: job.idempotency_key,
        hosting_mode: job.hosting_mode,
        trigger_source: isRetry ? "retry" : "initial",
    }, deps, job.id);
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
    return jsonResponse({
        accepted: true,
        deduplicated: false,
        job_id: job.id,
        application_id: applicationId,
        hosting_mode: job.hosting_mode,
        attempt_count: job.attempt_count,
        status: "provisioning",
    }, 202);
}
async function resolveEndpoints(deps) {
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
async function dispatchWithFailover(payloadBase, deps, jobId) {
    const endpoints = await resolveEndpoints(deps);
    const attempts = [];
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
        const timer = setTimeout(() => controller.abort(), i === 0 ? (deps.firstAttemptTimeoutMs ?? 65000) : (deps.nextAttemptTimeoutMs ?? 25000));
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
        }
        catch (err) {
            outcome = err?.name === "AbortError" ? "timeout" : "unreachable";
        }
        finally {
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
async function handleResendInvite(app, admin, deps) {
    if (app.status !== "active" && app.status !== "provisioned") {
        return jsonResponse({ error: `An invite can only be resent for a school that is set up (status '${app.status}').`, status: app.status }, 403);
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
    const dispatch = await dispatchWithFailover({
        action: "resend_invite",
        job_id: job.id,
        application_id: app.id,
        org_id: app.org_id,
        idempotency_key: job.idempotency_key,
        hosting_mode: job.hosting_mode,
        trigger_source: "retry",
    }, deps, job.id);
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
