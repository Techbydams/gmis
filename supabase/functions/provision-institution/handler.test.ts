/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import test from "node:test";
import assert from "node:assert/strict";
import {
  handleProvisionRequest,
  signHmacSha256Hex,
  type AdminRecord,
  type ApplicationRow,
  type ControlPlaneStore,
  type ProvisionJobRow,
  type WorkerEndpoint,
} from "./handler.ts";

function createInMemoryControlStore() {
  const admins = new Map<string, AdminRecord>([
    ["uid-active-admin", { id: "adm-1", email: "platform@gmis.app", is_active: true }],
    ["uid-inactive-admin", { id: "adm-2", email: "suspended@gmis.app", is_active: false }],
  ]);

  const apps = new Map<string, ApplicationRow>([
    [
      "11111111-1111-4111-8111-111111111111",
      {
        id: "11111111-1111-4111-8111-111111111111",
        org_id: null,
        proposed_slug: "stjude-k12",
        hosting_mode: "managed_create",
        status: "submitted",
      },
    ],
    [
      "22222222-2222-4222-8222-222222222222",
      {
        id: "22222222-2222-4222-8222-222222222222",
        org_id: null,
        proposed_slug: "unity-academy",
        hosting_mode: "managed_create",
        status: "approved",
      },
    ],
    [
      "33333333-3333-4333-8333-333333333333",
      {
        id: "33333333-3333-4333-8333-333333333333",
        org_id: "org-3",
        proposed_slug: "porto-novo-lycee",
        hosting_mode: "managed_create",
        status: "provision_failed",
      },
    ],
  ]);

  const jobs = new Map<string, ProvisionJobRow>([
    [
      "33333333-3333-4333-8333-333333333333",
      {
        id: "job-retry-1",
        application_id: "33333333-3333-4333-8333-333333333333",
        org_id: "org-3",
        idempotency_key: "prov:33333333-3333-4333-8333-333333333333",
        hosting_mode: "managed_create",
        status: "failed",
        completed_steps: ["STEP_1_PROJECT_CREATE", "STEP_2_WAIT_PROJECT_READY"],
        supabase_project_ref: "projexisting01",
        attempt_count: 1,
        heartbeat_at: new Date(Date.now() - 60_000).toISOString(),
      },
    ],
  ]);

  const audits: Array<{ action: string; details: string }> = [];
  const logs: Array<{ job_id: string; step_name: string; message: string }> = [];
  const endpoints: WorkerEndpoint[] = [];

  const store: ControlPlaneStore = {
    async getUserFromJwt(jwt: string) {
      if (jwt === "jwt-active-admin") return { id: "uid-active-admin", email: "platform@gmis.app", aal: "aal2" };
      if (jwt === "jwt-aal1-admin") return { id: "uid-active-admin", email: "platform@gmis.app", aal: "aal1" };
      if (jwt === "jwt-inactive-admin") return { id: "uid-inactive-admin", email: "suspended@gmis.app", aal: "aal2" };
      if (jwt === "jwt-regular-user") return { id: "uid-student", email: "student@school.edu", aal: "aal2" };
      return null;
    },
    async listWorkerEndpoints() {
      return endpoints;
    },
    async getActivePlatformAdmin(uid: string) {
      return admins.get(uid) ?? null;
    },
    async getApplicationById(appId: string) {
      return apps.get(appId) ?? null;
    },
    async getProvisioningJobByAppId(appId: string) {
      return jobs.get(appId) ?? null;
    },
    async createProvisioningJob(input) {
      const row: ProvisionJobRow = {
        id: `job-${jobs.size + 1}`,
        application_id: input.application_id,
        org_id: input.org_id,
        idempotency_key: input.idempotency_key,
        hosting_mode: input.hosting_mode,
        status: "queued",
        completed_steps: [],
        supabase_project_ref: null,
        attempt_count: 1,
        heartbeat_at: input.heartbeat_at,
      };
      jobs.set(input.application_id, row);
      return row;
    },
    async requeueProvisioningJob(input) {
      const existing = Array.from(jobs.values()).find((j) => j.id === input.job_id)!;
      const updated: ProvisionJobRow = {
        ...existing,
        hosting_mode: input.hosting_mode,
        status: "queued",
        attempt_count: input.attempt_count,
        heartbeat_at: input.heartbeat_at,
      };
      jobs.set(existing.application_id, updated);
      return updated;
    },
    async markJobFailed(jobId, appId) {
      const existing = Array.from(jobs.values()).find((j) => j.id === jobId);
      if (existing) existing.status = "failed";
      const app = apps.get(appId);
      if (app) app.status = "provision_failed";
    },
    async setApplicationProvisioning(appId) {
      const app = apps.get(appId);
      if (app) app.status = "provisioning";
    },
    async appendProvisioningLog(input) {
      logs.push({ job_id: input.job_id, step_name: input.step_name, message: input.message });
    },
    async writeAuditLog(input) {
      audits.push({ action: input.action, details: input.details });
    },
  };

  return { store, apps, jobs, audits, logs, endpoints };
}

test("Control plane rejects unauthenticated callers (401) and non-admin or inactive admins (403)", async () => {
  const { store } = createInMemoryControlStore();
  let workerCalls = 0;
  const fetchMock: typeof fetch = async () => {
    workerCalls++;
    return new Response(JSON.stringify({ accepted: true }), { status: 202 });
  };

  const makeReq = (jwt?: string) =>
    new Request("https://edge.local/provision-institution", {
      method: "POST",
      headers: jwt ? { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" },
      body: JSON.stringify({ application_id: "22222222-2222-4222-8222-222222222222" }),
    });

  const unauthRes = await handleProvisionRequest(makeReq(), {
    store,
    workerUrl: "https://worker.local",
    workerSigningSecret: "test-signing-secret-256-bit",
    fetchImpl: fetchMock,
  });
  assert.equal(unauthRes.status, 401);

  const studentRes = await handleProvisionRequest(makeReq("jwt-regular-user"), {
    store,
    workerUrl: "https://worker.local",
    workerSigningSecret: "test-signing-secret-256-bit",
    fetchImpl: fetchMock,
  });
  assert.equal(studentRes.status, 403);

  const inactiveAdminRes = await handleProvisionRequest(makeReq("jwt-inactive-admin"), {
    store,
    workerUrl: "https://worker.local",
    workerSigningSecret: "test-signing-secret-256-bit",
    fetchImpl: fetchMock,
  });
  assert.equal(inactiveAdminRes.status, 403);
  assert.equal(workerCalls, 0);
});

test("Control plane blocks provisioning when application status is not 'approved' or 'provision_failed' (403)", async () => {
  const { store } = createInMemoryControlStore();
  let workerCalls = 0;

  const res = await handleProvisionRequest(
    new Request("https://edge.local/provision-institution", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-active-admin", "Content-Type": "application/json" },
      body: JSON.stringify({ application_id: "11111111-1111-4111-8111-111111111111" }), // submitted!
    }),
    {
      store,
      workerUrl: "https://worker.local",
      workerSigningSecret: "test-signing-secret-256-bit",
      fetchImpl: async () => {
        workerCalls++;
        return new Response("{}", { status: 202 });
      },
    },
  );

  assert.equal(res.status, 403);
  assert.equal(workerCalls, 0);
});

test("Control plane signs HMAC dispatch, enforces single job lock, and reuses existing job on retry", async () => {
  const { store, jobs, audits } = createInMemoryControlStore();
  const capturedHeaders: Array<{ ts: string | null; sig: string | null }> = [];
  const secret = "test-signing-secret-256-bit";

  const makeFetch = (): typeof fetch => async (_input, init) => {
    const hdrs = new Headers(init?.headers);
    capturedHeaders.push({
      ts: hdrs.get("X-GMIS-Timestamp"),
      sig: hdrs.get("X-GMIS-Signature"),
    });
    return new Response(JSON.stringify({ accepted: true }), { status: 202 });
  };

  // 1. Initial dispatch on 'approved' app
  const first = await handleProvisionRequest(
    new Request("https://edge.local/provision-institution", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-active-admin", "Content-Type": "application/json" },
      body: JSON.stringify({ application_id: "22222222-2222-4222-8222-222222222222" }),
    }),
    { store, workerUrl: "https://worker.local", workerSigningSecret: secret, fetchImpl: makeFetch() },
  );
  assert.equal(first.status, 202);
  const firstJson = (await first.json()) as { job_id: string; deduplicated: boolean };
  assert.equal(firstJson.deduplicated, false);
  assert.equal(capturedHeaders.length, 1);
  assert.ok(capturedHeaders[0].sig?.startsWith("sha256="));

  // 2. Retry on 'provision_failed' adopts EXISTING job row and project ref!
  const retryRes = await handleProvisionRequest(
    new Request("https://edge.local/provision-institution", {
      method: "POST",
      headers: { Authorization: "Bearer jwt-active-admin", "Content-Type": "application/json" },
      body: JSON.stringify({ application_id: "33333333-3333-4333-8333-333333333333" }),
    }),
    { store, workerUrl: "https://worker.local", workerSigningSecret: secret, fetchImpl: makeFetch() },
  );
  assert.equal(retryRes.status, 202);
  const retryJson = (await retryRes.json()) as { job_id: string; attempt_count: number };
  assert.equal(retryJson.job_id, "job-retry-1");
  assert.equal(retryJson.attempt_count, 2);
  assert.equal(jobs.get("33333333-3333-4333-8333-333333333333")?.supabase_project_ref, "projexisting01");
  assert.ok(audits.some((a) => a.action === "PROVISION_TRIGGERED"));
  assert.ok(audits.some((a) => a.action === "PROVISION_RETRIED"));
});

const APPROVED_APP = "22222222-2222-4222-8222-222222222222";
function provisionReq(jwt: string, body: Record<string, unknown> = { application_id: APPROVED_APP }) {
  return new Request("https://edge.local/provision-institution", {
    method: "POST",
    headers: { Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("Control plane requires aal2 (authenticator step) even for an active platform admin", async () => {
  const { store, jobs } = createInMemoryControlStore();
  let called = 0;
  const res = await handleProvisionRequest(provisionReq("jwt-aal1-admin"), {
    store, workerUrl: "https://worker.local", workerSigningSecret: "s",
    fetchImpl: (async () => { called++; return new Response("{}", { status: 202 }); }) as typeof fetch,
  });
  assert.equal(res.status, 403);
  assert.equal(called, 0);
  assert.equal(jobs.has(APPROVED_APP), false);
});

test("Dispatcher fails over to the next endpoint on 5xx, timeout and network error — one job, same idempotency key", async () => {
  const { store, jobs, endpoints, logs } = createInMemoryControlStore();
  endpoints.push(
    { id: "e1", label: "render", url: "https://render.example", signing_secret: "secret-one" },
    { id: "e2", label: "koyeb", url: "https://koyeb.example", signing_secret: null },
    { id: "e3", label: "vercel", url: "https://vercel.example", signing_secret: "secret-three" },
  );
  const seen: Array<{ url: string; key: string | null; sig: string | null; ts: string | null; body: string }> = [];
  const fetchImpl = (async (input: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    seen.push({ url: String(input), key: h.get("X-GMIS-Idempotency-Key"), sig: h.get("X-GMIS-Signature"), ts: h.get("X-GMIS-Timestamp"), body: String(init?.body) });
    if (String(input).startsWith("https://render.example")) return new Response("bad gateway", { status: 502 });
    if (String(input).startsWith("https://koyeb.example")) throw new TypeError("fetch failed");
    return new Response("{}", { status: 202 });
  }) as unknown as typeof fetch;
  const res = await handleProvisionRequest(provisionReq("jwt-active-admin"), {
    store, workerUrl: "https://worker.local", workerSigningSecret: "deployment-secret", fetchImpl,
  });
  assert.equal(res.status, 202);
  assert.equal(jobs.has(APPROVED_APP), true);
  assert.equal(Array.from(jobs.values()).filter((j) => j.application_id === APPROVED_APP).length, 1);
  assert.deepEqual(seen.map((c) => c.url), [
    "https://render.example/jobs/provision",
    "https://koyeb.example/jobs/provision",
    "https://vercel.example/jobs/provision",
  ]);
  assert.equal(new Set(seen.map((c) => c.key)).size, 1);
  assert.equal(new Set(seen.map((c) => JSON.parse(c.body).job_id)).size, 1);
  // each endpoint is signed with its own secret, falling back to the deployment secret
  for (const [i, secret] of ["secret-one", "deployment-secret", "secret-three"].entries()) {
    const expected = await signHmacSha256Hex(secret, `${seen[i].ts}.${seen[i].body}`);
    assert.equal(seen[i].sig, `sha256=${expected}`);
  }
  assert.ok(logs.some((l) => l.message.includes("render") && l.message.includes("http_502")));
  assert.ok(logs.some((l) => l.message.includes("fallback worker 'vercel'")));
});

test("Dispatcher with every endpoint down marks the job failed once and reports a clear 502 (no secrets, no urls)", async () => {
  const { store, jobs, endpoints } = createInMemoryControlStore();
  endpoints.push({ id: "e1", label: "render", url: "https://render.example", signing_secret: "secret-one" });
  const res = await handleProvisionRequest(provisionReq("jwt-active-admin"), {
    store, workerUrl: "https://worker.local", workerSigningSecret: "deployment-secret",
    fetchImpl: (async () => { throw new TypeError("fetch failed https://render.example secret-one"); }) as unknown as typeof fetch,
  });
  assert.equal(res.status, 502);
  const text = JSON.stringify(await res.json());
  assert.ok(text.includes("render=unreachable") && text.includes("default=unreachable"));
  assert.ok(!text.includes("secret-one") && !text.includes("render.example"));
  assert.equal(jobs.get(APPROVED_APP)?.status, "failed");
});

test("Dispatcher: a hung first endpoint times out and the second one is used", async () => {
  const { store, endpoints } = createInMemoryControlStore();
  endpoints.push(
    { id: "e1", label: "cold", url: "https://cold.example", signing_secret: null },
    { id: "e2", label: "warm", url: "https://warm.example", signing_secret: null },
  );
  const fetchImpl = ((input: string, init?: RequestInit) => {
    if (String(input).startsWith("https://cold.example")) {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    }
    return Promise.resolve(new Response("{}", { status: 202 }));
  }) as unknown as typeof fetch;
  const res = await handleProvisionRequest(provisionReq("jwt-active-admin"), {
    store, workerUrl: "", workerSigningSecret: "s", fetchImpl, firstAttemptTimeoutMs: 20, nextAttemptTimeoutMs: 20,
  });
  assert.equal(res.status, 202);
});

test("Resend invite link: only for a set-up school, rate limited, audited, dispatched with action", async () => {
  const { store, apps, jobs, audits } = createInMemoryControlStore();
  const bodies: string[] = [];
  const fetchImpl = (async (_u: string, init?: RequestInit) => {
    bodies.push(String(init?.body));
    return new Response("{}", { status: 202 });
  }) as unknown as typeof fetch;
  const deps = { store, workerUrl: "https://worker.local", workerSigningSecret: "s", fetchImpl, nowMs: () => Date.parse("2026-12-05T12:00:00Z") };

  // not set up yet → refused
  let res = await handleProvisionRequest(provisionReq("jwt-active-admin", { application_id: APPROVED_APP, action: "resend_invite" }), deps);
  assert.equal(res.status, 403);

  apps.get(APPROVED_APP)!.status = "active";
  jobs.set(APPROVED_APP, {
    id: "job-done", application_id: APPROVED_APP, org_id: null, idempotency_key: `prov:${APPROVED_APP}`,
    hosting_mode: "byo_verified", status: "completed", completed_steps: [], supabase_project_ref: "ref",
    attempt_count: 1, heartbeat_at: null, credentials_sent_at: "2026-12-05T11:50:00Z",
  });
  res = await handleProvisionRequest(provisionReq("jwt-active-admin", { application_id: APPROVED_APP, action: "resend_invite" }), deps);
  assert.equal(res.status, 202);
  assert.equal(JSON.parse(bodies[0]).action, "resend_invite");
  assert.ok(audits.some((a) => a.action === "INVITE_RESEND_REQUESTED"));

  jobs.get(APPROVED_APP)!.credentials_sent_at = "2026-12-05T11:59:30Z";
  res = await handleProvisionRequest(provisionReq("jwt-active-admin", { application_id: APPROVED_APP, action: "resend_invite" }), deps);
  assert.equal(res.status, 429);
  assert.equal(bodies.length, 1);
});
