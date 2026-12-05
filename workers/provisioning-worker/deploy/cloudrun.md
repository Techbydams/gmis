# Google Cloud Run (paid-capable; documentation only)

Needs a Google billing account (card) even when usage stays inside the free allowance.

```powershell
gcloud run deploy gmis-provisioning-worker --source . --region europe-west1 `
  --dockerfile workers/provisioning-worker/deploy/Dockerfile `
  --allow-unauthenticated --min-instances 0 --max-instances 2 --timeout 900 `
  --cpu-throttling=false --memory 512Mi `
  --set-secrets PLATFORM_SERVICE_ROLE_KEY=<secret>:latest,PROVISIONING_WORKER_SIGNING_SECRET=<secret>:latest,SUPABASE_MANAGEMENT_TOKEN=<secret>:latest,PROVISIONING_EMAIL_API_KEY=<secret>:latest `
  --set-env-vars PLATFORM_SUPABASE_URL=<url>,SUPABASE_ORG_ID=<id>
```

`--allow-unauthenticated` is intentional: the worker authenticates callers with its own HMAC.
Use `--no-cpu-throttling` (CPU always allocated) because the worker answers 202 and keeps
running in the background; with request-based CPU the background work would be frozen.
(Verify flag names with `gcloud run deploy --help`; `--source` builds need the Dockerfile at the
context root or a `gcloud builds submit` with `-f`; build with the repo root as context.)
