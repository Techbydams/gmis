# Provisioning worker: hosting options

Facts below were checked by web search on **2026-12-05**; hosts change pricing often, so re-check the
linked pricing page before relying on a number. Anything marked *unverified* could not be confirmed.
The worker's HTTP contract is unchanged on every host: `GET /health`, signed `POST /jobs/provision`
(HMAC headers `x-gmis-timestamp`, `x-gmis-signature`), `POST /jobs/health-check`.

## Comparison

| Host | Cost | Sleep / cold start | Notes | Config |
|---|---|---|---|---|
| **Oracle Cloud Always Free** (VM) | Free; card needed for verification | **Always on, no cold start.** Risks: idle reclaim, region capacity (see `oracle/README.md`) | Docker compose + Caddy or Cloudflare Tunnel | `oracle/` |
| **Render** (free web service) | Free, 750 instance-hours/month per workspace | Spins down after 15 min without inbound traffic; ~1 min to wake (forum reports up to 2 min). Time asleep is not billed. | Ephemeral disk (fine). Staff discourage keep-alive pinging. Card not required (verify at signup). | `render.yaml` |
| **Koyeb** (free instance) | Free, one per org, 512 MB / 0.1 vCPU | Scales to zero after 60 min idle; not configurable. | *Unverified:* reports say new free Starter signups were withdrawn after Koyeb's 2026-02-17 Mistral AI announcement; check koyeb.com/pricing. | `koyeb.yaml` |
| **Vercel Hobby** (serverless) | Free | No sleep, per-request cold start (about a second). Max function duration **300 s** (Fluid compute default and Hobby max). | Needs the "continue" loop, see below. Hobby is non-commercial per Vercel terms (check that this fits). | `vercel.json`, `api/` |
| **Railway** | **Not free**: one-time $5 trial credit (30 days), then Free plan with $1/month credit; Hobby is $5/month | No sleep while credit lasts | Docs conflict slightly on trial details; treat as paid. | `railway.json` |
| **Fly.io** | Paid; Nov 2026 changelog mentions a Free plan, third-party sources say trial only (conflict, *unverified*). shared-cpu-1x 256 MB listed about $2/month | `auto_stop_machines` scale to zero, wakes in seconds | Documentation only | `fly.toml` |
| **Google Cloud Run** | Needs billing account; free allowance 2M requests, 240k vCPU-s, 450k GiB-s per month (instance-based billing; request-based figures differ, *unverified*) | Scale to zero, cold start of seconds | Use CPU-always-allocated for background work. Documentation only | `cloudrun.md` |

The user mentioned a host called something like "snapdragons". It is **not identified, so it is not
included**; send the exact name/URL and a section will be added.

## Suggested failover priority

1. Oracle Always Free (always on), 2. Render, 3. Koyeb, 4. Railway (trial credit), 5. Vercel adapter
(continue-loop, 300 s ceiling). Fly.io and Cloud Run are paid and documented only.

## Which to pick

All free container hosts sleep, so rely on the dispatcher's failover (prov-core) across 2 to 3 of them
rather than on keep-warm pings. A provisioning run takes minutes and Render/Koyeb wake in 1 to 2 minutes,
which is acceptable for onboarding. Vercel needs no wake but has the 300 s ceiling.

## Environment variable NAMES (set values in the host's secret store, never in git)

Required: `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`, `PROVISIONING_WORKER_SIGNING_SECRET`,
`SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, `PROVISIONING_EMAIL_API_KEY`.
Optional: `PORT` (8787), `SUPABASE_DEFAULT_REGION`, `PROVISIONING_EMAIL_FROM`, `GMIS_PORTAL_DOMAIN`,
`READY_POLL_INTERVAL_MS`, `READY_TIMEOUT_MS`, `GMIS_TENANT_SQL_DIR` (set by the Dockerfile),
and for Vercel only `VERCEL_BUDGET_MS` (default 240000).
**Use the same `PROVISIONING_WORKER_SIGNING_SECRET` on every host**, because the dispatcher signs once
and fails over between hosts.

## Steps you perform per host

All Docker hosts build `workers/provisioning-worker/deploy/Dockerfile` with the **repo root** as context
(the image needs `gmis-app/supabase` SQL). The older `workers/provisioning-worker/Dockerfile` expects a
prebuilt `dist/` and will not work for build-from-git hosts.

### Oracle Cloud Always Free
Full steps, caveats and ports in `oracle/README.md` (compose file, Caddyfile, systemd unit).

### Render
1. Push the branch containing this folder to GitHub. 2. Render, New, Blueprint, pick the repo; copy
`deploy/render.yaml` to the repo root first (or create a Docker web service by hand: Dockerfile path above,
context `.`, plan Free, health path `/health`). 3. Fill the six secret values when prompted.
4. After deploy, open `https://<service>.onrender.com/health` (first hit may take a minute).
5. Register that base URL (see "Registering URLs").

### Koyeb
1. Create service, GitHub source, Dockerfile builder with the path in `koyeb.yaml`, instance type Free,
port 8787 http, health check `/health`. 2. Create Koyeb Secrets for the four secret names and the two plain
vars. 3. Deploy, test `/health`, register the URL.

### Railway (trial credit, not free long-term)
1. New project from GitHub repo, set the config-as-code path to `workers/provisioning-worker/deploy/railway.json`.
2. Add the six variables. 3. Generate a public domain, test `/health`, register.

### Vercel (serverless adapter)
1. Import the repo, **Root Directory** `workers/provisioning-worker`, and enable "Include source files
outside of the Root Directory in the Build Step" (the build copies `gmis-app/supabase` SQL, see
`deploy/vercel-prepare.mjs`). Framework preset: Other. 2. Add the six variables. 3. Deploy, test
`https://<project>.vercel.app/health`. 4. Disable Vercel Deployment Protection for this project (or the
dispatcher gets 401 from Vercel before reaching the worker). 5. Register the URL.

### Fly.io / Cloud Run (paid, documentation only)
See `fly.toml` and `cloudrun.md`. Not tested.

## Registering URLs

The dispatcher reads its endpoint list from a platform table being built by session `prov-core`
(name to be agreed, see the `.agent-inbox` note). Until it exists, give prov-core each host's base URL
(no trailing slash, no path), a priority, and whether the host is `continue`-capable (Vercel only).
Do not put URLs or secrets in this repo.

## Vercel adapter: what was verified and the real limits

Verified in `provisionPipeline.ts`: after each step the pipeline writes `completed_steps` and
`heartbeat_at`, and a re-run skips finished steps. Step 1 adopts an existing project (no duplicate),
step 2 only polls, steps 3 and 4 always re-run safely (key fetch; checksummed migrations that skip
applied versions), 5 and 6 are gated by `completed_steps`, 7 re-runs idempotently. So the job is resumable
**at step boundaries**.

Additive code change (tell prov-core): `PipelineYield` class plus a one-line rethrow in the pipeline
catch block (so a budget pause does not mark the job failed), and an optional `runPipeline` parameter on
`createWorkerHttpHandler`. The new `src/vercel/handler.ts` uses the existing `onBeforeStep` and `sleep`
hooks. Default behaviour of `server.ts` is unchanged.

Behaviour: the function runs in the request (serverless freezes after responding, so no 202 + background).
Within the budget (default 240 s of the 300 s ceiling) it runs steps; before a step it checks remaining
time (step 4 needs 150 s; others 15 to 40 s). If short it returns
`200 {"accepted":true,"continue":true,"job_id":"...","next_step":"..."}`. A finished run returns
`200 {"accepted":true,"continue":false, ...outcome}`. **The dispatcher must keep re-dispatching the same
`job_id` while `continue` is true.** Hosts that do not return `continue` need no change.

Real limits:
- A single step cannot be split. STEP_4 (all tenant migrations) must fit in one invocation; each
  migration has a 120 s statement timeout and the whole step needs to finish inside 300 s. If it is killed
  mid-way, the job stays `running` with a stale heartbeat and a re-dispatch resumes (applied migrations
  are skipped), but it will fail again if it never fits. **Not tested against a real tenant**; the
  step-duration estimates are guesses.
- STEP_2 (project becomes ACTIVE_HEALTHY) often takes 1 to 3 minutes; the adapter yields while polling
  and re-enters it on the next call.
- Only unit-tested (budget logic). No live Vercel deploy was done.
- Docker image build was **not tested** (Docker is not installed on this machine).
- Optional keep-warm: `.github/workflows/worker-keepwarm.yml` (manual only until you enable `schedule`
  and set repo variable `WORKER_HEALTH_URLS`).
