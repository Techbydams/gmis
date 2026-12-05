/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Node.js 22 LTS HTTP Server for the Dedicated GMIS Provisioning Worker.
 * Every state-changing route validates HMAC-SHA256 headers signed by
 * `PROVISIONING_WORKER_SIGNING_SECRET`.
 */

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadWorkerConfigFromEnv, type WorkerConfig } from "./config.js";
import { HmacAuthError, verifyWorkerSignature } from "./security/hmac.js";
import { HttpManagementApiAdapter } from "./adapters/managementApi.js";
import {
  HttpAuthAdminAdapter,
  SupabasePlatformAdapter,
  ResendEmailAdapter,
} from "./adapters/platformSupabase.js";
import {
  JobAlreadyClaimedError,
  runProvisioningPipeline,
  runResendInvite,
  type PipelineDeps,
} from "./services/provisionPipeline.js";
import { runTenantHealthCheck } from "./services/healthChecker.js";
import type { ProvisioningDispatchPayload } from "./types.js";

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: Record<string, unknown>) {
  const json = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(json),
  });
  res.end(json);
}

export function createWorkerHttpHandler(params: {
  signingSecret: string;
  pipelineDeps: PipelineDeps;
  runInBackground?: boolean;
  /** Optional override used by serverless adapters (src/vercel). Defaults to the full pipeline. */
  runPipeline?: (jobId: string, deps: PipelineDeps) => Promise<Record<string, unknown>>;
}) {
  const runPipeline = params.runPipeline ?? runProvisioningPipeline;
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = req.url || "/";
    if (req.method === "GET" && url === "/health") {
      sendJson(res, 200, { status: "ok", service: "gmis-provisioning-worker" });
      return;
    }

    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    const rawBody = await readRawBody(req);
    try {
      verifyWorkerSignature({
        rawBody,
        timestampHeader: req.headers["x-gmis-timestamp"] as string | undefined,
        signatureHeader: req.headers["x-gmis-signature"] as string | undefined,
        signingSecret: params.signingSecret,
      });
    } catch (err) {
      if (err instanceof HmacAuthError) {
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    if (url === "/jobs/provision") {
      const payload = JSON.parse(rawBody) as ProvisioningDispatchPayload;
      if (!payload.job_id) {
        sendJson(res, 400, { error: "Missing job_id" });
        return;
      }

      const resend = payload.action === "resend_invite";
      const run = () =>
        resend
          ? runResendInvite(payload.job_id, params.pipelineDeps)
          : runPipeline(payload.job_id, params.pipelineDeps);

      if (params.runInBackground) {
        sendJson(res, 202, { accepted: true, job_id: payload.job_id });
        void run().catch((err) => {
          if (err instanceof JobAlreadyClaimedError) return; // a failover twin is running it
          console.error("[provisioning-worker] background job failed:", err?.message ?? err);
        });
        return;
      }

      try {
        const outcome = await run();
        sendJson(res, 200, { accepted: true, ...outcome });
      } catch (err) {
        if (err instanceof JobAlreadyClaimedError) {
          sendJson(res, 200, { accepted: true, job_id: payload.job_id, already_running: true });
          return;
        }
        sendJson(res, 500, {
          accepted: false,
          job_id: payload.job_id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      return;
    }

    if (url === "/jobs/health-check") {
      const payload = JSON.parse(rawBody) as {
        org_id: string;
        supabase_url: string;
        supabase_anon_key: string;
        schema_version?: string | null;
      };
      const result = await runTenantHealthCheck(
        {
          orgId: payload.org_id,
          supabaseUrl: payload.supabase_url,
          supabaseAnonKey: payload.supabase_anon_key,
          schemaVersion: payload.schema_version ?? null,
        },
        params.pipelineDeps.platform,
      );
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    sendJson(res, 404, { error: "Unknown route" });
  };
}

export function startWorkerServer(config: WorkerConfig = loadWorkerConfigFromEnv()) {
  const platform = new SupabasePlatformAdapter({
    platformSupabaseUrl: config.platformSupabaseUrl,
    platformServiceRoleKey: config.platformServiceRoleKey,
  });

  const handler = createWorkerHttpHandler({
    signingSecret: config.workerSigningSecret,
    runInBackground: true,
    pipelineDeps: {
      platform,
      vault: platform,
      managementApi: new HttpManagementApiAdapter({
        managementToken: config.supabaseManagementToken,
      }),
      authAdmin: new HttpAuthAdminAdapter(),
      emailSender: new ResendEmailAdapter({
        apiKey: config.provisioningEmailApiKey,
        fromEmail: config.provisioningEmailFrom,
      }),
      dbCaPem: config.dbCaPem,
      supabaseOrgId: config.supabaseOrgId,
      defaultRegion: config.supabaseDefaultRegion,
      portalDomain: config.portalDomain,
      readyPollIntervalMs: config.readyPollIntervalMs,
      readyTimeoutMs: config.readyTimeoutMs,
      secretValuesToRedact: [
        config.platformServiceRoleKey,
        config.workerSigningSecret,
        config.supabaseManagementToken,
        config.provisioningEmailApiKey,
      ],
    },
  });

  const server = createServer((req, res) => {
    void handler(req, res);
  });

  server.listen(config.port, () => {
    console.log(`[gmis-provisioning-worker] listening on port ${config.port}`);
  });

  return server;
}

// Start HTTP listener when run directly as main entrypoint
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("server.js")) {
  startWorkerServer();
}
