/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Cross-Boundary Control-Plane -> Provisioning Worker HMAC Dispatch Integration Test.
 * Verifies live HTTP signing compatibility between `supabase/functions/provision-institution/handler.ts`
 * (Web Crypto Subtle HMAC) and `workers/provisioning-worker` (Node crypto constant-time verifier).
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { handleProvisionRequest } from "../../supabase/functions/provision-institution/handler.ts";
import { createWorkerHttpHandler } from "../../workers/provisioning-worker/dist/src/server.js";

test("Control-Plane Web Crypto HMAC dispatches cleanly into Worker HTTP HMAC verification", async () => {
  const signingSecret = "cross-runtime-webcrypto-to-node-secret-256bit";
  const appId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const jobId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  const fakePipelineDeps = {
    platform: {
      async getJob() { return null; },
      async getApplication() { return null; },
      async getTemplate() { return null; },
      async getOrganizationBySlug() { return null; },
      async updateJob() {},
      async updateApplication() {},
      async upsertOrganization() { return { id: "org-1" }; },
      async syncOrgFeatures() {},
      async appendLog() {},
      async recordHealthCheck() {},
      async writeAuditLog() {},
    },
    vault: {
      async createSecret() { return "v-1"; },
      async readSecret() { return "s-1"; },
    },
    managementApi: {
      async findProjectByName() { return null; },
      async getProject() { throw new Error("not used in queued background dispatch"); },
      async createProject() { throw new Error("not used in queued background dispatch"); },
      async getProjectApiKeys() { throw new Error("not used"); },
      async verifyExternalSupabaseReachable() {},
    },
    authAdmin: {
      async ensureTenantSuperAdmin() { return { uid: "u-1", inviteLink: null, createdNewAuthUser: true }; },
    },
    emailSender: {
      async sendAdminOnboardingInvite() {},
    },
    supabaseOrgId: "org-id",
    defaultRegion: "eu-west-1",
    portalDomain: "gmis.app",
  };

  let hitProvisionCount = 0;
  const server = createServer((req, res) => {
    if (req.url === "/jobs/provision" && req.method === "POST") {
      hitProvisionCount++;
    }
    return void createWorkerHttpHandler({
      signingSecret,
      pipelineDeps: fakePipelineDeps,
      runInBackground: true,
    })(req, res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const workerUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const store = {
      async getUserFromJwt(jwt) {
        return jwt === "valid-admin-jwt" ? { id: "uid-adm", email: "adm@gmis.app" } : null;
      },
      async getActivePlatformAdmin(uid) {
        return uid === "uid-adm" ? { id: "adm-id", email: "adm@gmis.app", is_active: true } : null;
      },
      async getApplicationById(id) {
        return id === appId
          ? { id: appId, org_id: null, proposed_slug: "cross-check", hosting_mode: "managed_create", status: "approved" }
          : null;
      },
      async getProvisioningJobByAppId() {
        return null;
      },
      async createProvisioningJob(input) {
        return {
          id: jobId,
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
      },
      async requeueProvisioningJob() { throw new Error("unexpected"); },
      async markJobFailed() {},
      async setApplicationProvisioning() {},
      async appendProvisioningLog() {},
      async writeAuditLog() {},
    };

    const res = await handleProvisionRequest(
      new Request("https://edge.local/provision-institution", {
        method: "POST",
        headers: { Authorization: "Bearer valid-admin-jwt", "Content-Type": "application/json" },
        body: JSON.stringify({ application_id: appId }),
      }),
      { store, workerUrl, workerSigningSecret: signingSecret },
    );

    assert.equal(res.status, 202);
    assert.equal(hitProvisionCount, 1);

    // Wait a tiny tick for background no-op pipeline to settle cleanly
    await new Promise((r) => setTimeout(r, 25));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
