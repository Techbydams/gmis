/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Control-Plane Dispatcher Edge Function: `provision-institution`
 *
 * Canonical Secrets Required:
 *   - PLATFORM_SUPABASE_URL
 *   - PLATFORM_SERVICE_ROLE_KEY
 *   - PROVISIONING_WORKER_SIGNING_SECRET (default signing secret)
 *   - PROVISIONING_WORKER_URL (optional when the provisioning_workers table has
 *     endpoints; it is tried after them as the last fallback)
 *
 * Intentionally does NOT have access to SUPABASE_MANAGEMENT_TOKEN or SUPABASE_ORG_ID.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  CORS_HEADERS,
  handleProvisionRequest,
  type AdminRecord,
  type ApplicationRow,
  type ControlPlaneStore,
  type ProvisionJobRow,
  type WorkerEndpoint,
} from "./handler.ts";

const JOB_COLS =
  "id, application_id, org_id, idempotency_key, hosting_mode, status, completed_steps, supabase_project_ref, attempt_count, heartbeat_at, credentials_sent_at";

/** Reads the aal claim of a JWT the platform has already validated. */
function aalOf(jwt: string): string | null {
  try {
    const payload = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")));
    return typeof json.aal === "string" ? json.aal : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  const platformUrl = Deno.env.get("PLATFORM_SUPABASE_URL") ?? Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("PLATFORM_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const workerUrl = Deno.env.get("PROVISIONING_WORKER_URL") ?? "";
  const workerSigningSecret = Deno.env.get("PROVISIONING_WORKER_SIGNING_SECRET") ?? "";

  if (!platformUrl || !serviceRoleKey || !workerSigningSecret) {
    return new Response(
      JSON.stringify({ error: "Control plane environment variables are incomplete." }),
      { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  }

  const supabase = createClient(platformUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const store: ControlPlaneStore = {
    async getUserFromJwt(jwt: string) {
      const { data, error } = await supabase.auth.getUser(jwt);
      if (error || !data?.user) return null;
      return { id: data.user.id, email: data.user.email ?? null, aal: aalOf(jwt) };
    },

    async listWorkerEndpoints() {
      const { data, error } = await supabase
        .from("provisioning_workers")
        .select("id, label, url, signing_secret")
        .eq("enabled", true)
        .order("priority", { ascending: true })
        .order("created_at", { ascending: true });
      if (error || !data) return [];
      return data as WorkerEndpoint[];
    },

    async getActivePlatformAdmin(supabaseUid: string) {
      const { data, error } = await supabase
        .from("platform_admins")
        .select("id, email, is_active")
        .eq("supabase_uid", supabaseUid)
        .eq("is_active", true)
        .maybeSingle();
      if (error || !data) return null;
      return data as AdminRecord;
    },

    async getApplicationById(applicationId: string) {
      const { data, error } = await supabase
        .from("institution_applications")
        .select("id, org_id, proposed_slug, hosting_mode, status")
        .eq("id", applicationId)
        .maybeSingle();
      if (error || !data) return null;
      return data as ApplicationRow;
    },

    async getProvisioningJobByAppId(applicationId: string) {
      const { data, error } = await supabase
        .from("provisioning_jobs")
        .select(JOB_COLS)
        .eq("application_id", applicationId)
        .maybeSingle();
      if (error || !data) return null;
      return data as ProvisionJobRow;
    },

    async createProvisioningJob(input) {
      const { data, error } = await supabase
        .from("provisioning_jobs")
        .insert({
          application_id: input.application_id,
          org_id: input.org_id,
          idempotency_key: input.idempotency_key,
          hosting_mode: input.hosting_mode,
          status: "queued",
          current_step: "STEP_0_DISPATCH",
          completed_steps: [],
          attempt_count: 1,
          heartbeat_at: input.heartbeat_at,
          triggered_by: input.triggered_by,
          started_at: input.heartbeat_at,
        })
        .select(JOB_COLS)
        .single();
      if (error) throw new Error(`Failed creating provisioning job: ${error.message}`);
      return data as ProvisionJobRow;
    },

    async requeueProvisioningJob(input) {
      const { data, error } = await supabase
        .from("provisioning_jobs")
        .update({
          hosting_mode: input.hosting_mode,
          status: "queued",
          error_message: null,
          attempt_count: input.attempt_count,
          heartbeat_at: input.heartbeat_at,
          triggered_by: input.triggered_by,
          // A new dispatch starts a fresh lease: the previous worker has failed or gone.
          claimed_by: null,
          claimed_at: null,
        })
        .eq("id", input.job_id)
        .select(JOB_COLS)
        .single();
      if (error) throw new Error(`Failed requeuing provisioning job: ${error.message}`);
      return data as ProvisionJobRow;
    },

    async markJobFailed(jobId: string, applicationId: string, errorMessage: string) {
      await supabase
        .from("provisioning_jobs")
        .update({ status: "failed", error_message: errorMessage })
        .eq("id", jobId);
      await supabase
        .from("institution_applications")
        .update({ status: "provision_failed" })
        .eq("id", applicationId);
    },

    async setApplicationProvisioning(applicationId: string) {
      const { error } = await supabase
        .from("institution_applications")
        .update({ status: "provisioning" })
        .eq("id", applicationId);
      if (error) throw new Error(`Failed setting application provisioning: ${error.message}`);
    },

    async appendProvisioningLog(input) {
      await supabase.from("provisioning_logs").insert({
        job_id: input.job_id,
        step_name: input.step_name,
        level: input.level,
        message: input.message,
        metadata: input.metadata ?? {},
      });
    },

    async writeAuditLog(input) {
      await supabase.from("audit_logs").insert({
        admin_id: input.admin_id,
        org_id: input.org_id,
        action: input.action,
        details: input.details,
      });
    },
  };

  return handleProvisionRequest(req, {
    store,
    workerUrl,
    workerSigningSecret,
  });
});
