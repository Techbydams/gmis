/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Time-budgeted adapter for serverless hosts (Vercel Hobby). Same HMAC contract
 * and job payload as server.ts; reuses the same pipeline. The pipeline persists
 * `completed_steps` after each step, so when the budget is nearly used this
 * adapter stops at the next step boundary and answers
 *   200 { accepted: true, continue: true, job_id, next_step }
 * and the dispatcher must re-dispatch the same job_id until the response has
 * `continue: false` (or `outcome`). Differences from server.ts: the pipeline runs
 * inside the request (no background work after the response on serverless).
 */

import type { IncomingMessage, ServerResponse } from "node:http";
import { loadWorkerConfigFromEnv } from "../config.js";
import { HttpManagementApiAdapter } from "../adapters/managementApi.js";
import {
  HttpAuthAdminAdapter,
  ResendEmailAdapter,
  SupabasePlatformAdapter,
} from "../adapters/platformSupabase.js";
import { createWorkerHttpHandler } from "../server.js";
import { PipelineYield, runProvisioningPipeline, type PipelineDeps } from "../services/provisionPipeline.js";

/** Minimum remaining ms needed before starting a step (STEP_4 is the long one). */
const MIN_REMAINING_MS: Record<string, number> = {
  STEP_1_PROJECT_CREATE: 15_000,
  STEP_2_WAIT_PROJECT_READY: 15_000,
  STEP_3_FETCH_KEYS_AND_VAULT: 15_000,
  STEP_4_TLS_MIGRATE: 150_000,
  STEP_5_SEED_TENANT: 30_000,
  STEP_6_CREATE_ADMIN: 40_000,
  STEP_7_ACTIVATE_PORTAL: 30_000,
};

export function buildBudgetedDeps(base: PipelineDeps, budgetMs: number, startedAt = Date.now()): PipelineDeps {
  const remaining = () => budgetMs - (Date.now() - startedAt);
  return {
    ...base,
    onBeforeStep: async (step) => {
      // Always allow the very first step of an invocation to make progress.
      if (remaining() < (MIN_REMAINING_MS[step] ?? 30_000) && Date.now() - startedAt > 1_000) {
        throw new PipelineYield(step);
      }
      await base.onBeforeStep?.(step);
    },
    // STEP_2 polls the Management API; yield instead of sleeping past the budget.
    sleep: async (ms) => {
      if (remaining() < ms + 15_000) throw new PipelineYield("STEP_2_WAIT_PROJECT_READY");
      await new Promise((r) => setTimeout(r, ms));
    },
  };
}

export function createVercelHandler(env: Record<string, string | undefined> = process.env) {
  const budgetMs = Number(env.VERCEL_BUDGET_MS || "240000"); // Hobby max is 300s; keep 60s margin

  const build = () => {
    const config = loadWorkerConfigFromEnv(env);
    const platform = new SupabasePlatformAdapter({
      platformSupabaseUrl: config.platformSupabaseUrl,
      platformServiceRoleKey: config.platformServiceRoleKey,
    });
    const deps: PipelineDeps = {
      platform,
      vault: platform,
      managementApi: new HttpManagementApiAdapter({ managementToken: config.supabaseManagementToken }),
      authAdmin: new HttpAuthAdminAdapter(),
      emailSender: new ResendEmailAdapter({
        apiKey: config.provisioningEmailApiKey,
        fromEmail: config.provisioningEmailFrom,
      }),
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
    };
    // Per-request deps are rebuilt in the wrapper below so each call gets its own clock.
    return { config, deps };
  };

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const { config, deps } = build();
    const startedAt = Date.now();
    const budgeted = buildBudgetedDeps(deps, budgetMs, startedAt);
    // Synchronous mode (runInBackground=false) is required: serverless freezes after respond.
    const handle = createWorkerHttpHandler({
      signingSecret: config.workerSigningSecret,
      runInBackground: false,
      pipelineDeps: budgeted,
      runPipeline: async (jobId, d) => {
        try {
          const outcome = await runProvisioningPipeline(jobId, d);
          return { continue: false, ...outcome };
        } catch (err) {
          if (err instanceof PipelineYield) return { continue: true, job_id: jobId, next_step: err.nextStep };
          throw err;
        }
      },
    });
    await handle(req, res);
  };
}
