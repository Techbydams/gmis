import test from "node:test";
import assert from "node:assert/strict";
import { PipelineYield, type PipelineDeps } from "../src/services/provisionPipeline.js";
import { buildBudgetedDeps } from "../src/vercel/handler.js";

const base = {} as PipelineDeps;

test("yields before a long step when little budget remains", async () => {
  const d = buildBudgetedDeps(base, 100_000, Date.now() - 10_000);
  await assert.rejects(() => d.onBeforeStep!("STEP_4_TLS_MIGRATE"), PipelineYield);
  await d.onBeforeStep!("STEP_5_SEED_TENANT"); // 90s left >= 30s
});

test("poll sleep yields instead of overrunning the budget", async () => {
  const d = buildBudgetedDeps(base, 10_000, Date.now());
  await assert.rejects(() => d.sleep!(10), PipelineYield);
});
