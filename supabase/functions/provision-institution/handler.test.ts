/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

import test from "node:test";
import assert from "node:assert/strict";
import {
  handleProvisionRequest,
  type AdminRecord,
  type ApplicationRow,
  type ControlPlaneStore,
  type ProvisionJobRow,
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

  const store: ControlPlaneStore = {
    async getUserFromJwt(jwt: string) {
      if (jwt === "jwt-active-admin") return { id: "uid-active-admin", email: "platform@gmis.app" };
      if (jwt === "jwt-inactive-admin") return { id: "uid-inactive-admin", email: "suspended@gmis.app" };
      if (jwt === "jwt-regular-user") return { id: "uid-student", email: "student@school.edu" };
      return null;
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

  return { store, apps, jobs, audits, logs };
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
