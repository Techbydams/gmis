/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Manual "connect your database" provisioning (platform console only).
 *
 * Credentials are written through the MFA-gated `set_school_connection` RPC
 * and never read back: the status RPC returns host, project ref and the last
 * test result only. Nothing here logs or echoes a key, URL or password.
 */

import { supabase } from "@/lib/supabase";

export interface SchoolConnectionInput {
  applicationId: string;
  supabaseUrl: string;
  projectRef: string;
  anonKey: string;
  serviceRoleKey: string;
  dbUrl: string;
}

export interface ConnectionCheck {
  name: "project_url" | "anon_key" | "service_role_key" | "database";
  ok: boolean;
  message: string;
}

export interface SchoolConnectionStatus {
  hasConnection: boolean;
  supabaseUrl: string | null;
  projectRef: string | null;
  dbHost: string | null;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  checks: ConnectionCheck[];
}

export interface ProvisioningWorkerRow {
  id: string;
  label: string;
  url: string;
  priority: number;
  enabled: boolean;
  has_signing_secret: boolean;
}

const RPC_MESSAGES: Record<string, string> = {
  not_authorized: "Sign in with your authenticator code (two-step verification) and try again.",
  application_not_found: "That application no longer exists.",
  application_not_ready: "Approve the application first, then connect its database.",
  invalid_url: "The project URL must look like https://<project-ref>.supabase.co",
  project_ref_mismatch: "The project ref does not match the project URL.",
  invalid_key: "Check the keys: both are required, they must differ, and neither may contain spaces.",
  invalid_db_url: "The database connection string must look like postgresql://user:password@host:5432/postgres",
  weak_signing_secret: "A signing secret must be at least 24 characters.",
  worker_not_found: "That worker endpoint no longer exists.",
};

function friendly(err: { message?: string } | null, fallback: string): Error {
  const raw = err?.message ?? "";
  for (const key of Object.keys(RPC_MESSAGES)) {
    if (raw.includes(key)) return new Error(RPC_MESSAGES[key]);
  }
  if (/duplicate key/i.test(raw)) return new Error("A worker endpoint with that address already exists.");
  return new Error(fallback);
}

/** "https://abc123.supabase.co" → "abc123" (empty when it is not a project URL). */
export function projectRefFromUrl(url: string): string {
  const m = url.trim().match(/^https:\/\/([a-z0-9]+)\.supabase\.co\/?$/i);
  return m ? m[1].toLowerCase() : "";
}

export async function saveSchoolConnection(input: SchoolConnectionInput): Promise<void> {
  const { error } = await supabase.rpc("set_school_connection", {
    p_application_id: input.applicationId,
    p_supabase_url: input.supabaseUrl.trim(),
    p_project_ref: input.projectRef.trim(),
    p_anon_key: input.anonKey.trim(),
    p_service_role_key: input.serviceRoleKey.trim(),
    p_db_url: input.dbUrl.trim(),
  });
  if (error) throw friendly(error, "The connection could not be saved.");
}

export async function clearSchoolConnection(applicationId: string): Promise<void> {
  const { error } = await supabase.rpc("clear_school_connection", { p_application_id: applicationId });
  if (error) throw friendly(error, "The connection could not be removed.");
}

export async function getSchoolConnectionStatus(applicationId: string): Promise<SchoolConnectionStatus> {
  const { data, error } = await supabase.rpc("get_school_connection_status", { p_application_id: applicationId });
  if (error) throw friendly(error, "Could not load the connection status.");
  const row = (Array.isArray(data) ? data[0] : data) as
    | {
        has_connection: boolean;
        supabase_url: string | null;
        project_ref: string | null;
        db_host: string | null;
        last_test_at: string | null;
        last_test_ok: boolean | null;
        last_test_summary: { checks?: ConnectionCheck[] } | null;
      }
    | undefined;
  return {
    hasConnection: Boolean(row?.has_connection),
    supabaseUrl: row?.supabase_url ?? null,
    projectRef: row?.project_ref ?? null,
    dbHost: row?.db_host ?? null,
    lastTestAt: row?.last_test_at ?? null,
    lastTestOk: row?.last_test_ok ?? null,
    checks: row?.last_test_summary?.checks ?? [],
  };
}

async function callEdgeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error("Platform administrator session expired. Please sign in again.");
  const base = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!base) throw new Error("EXPO_PUBLIC_SUPABASE_URL is not configured");
  const res = await fetch(`${base.replace(/\/$/, "")}/functions/v1/${name}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json;
}

/** Checks the school's URL, keys and database. Returns fixed messages only. */
export async function testSchoolConnection(applicationId: string): Promise<{ ok: boolean; checks: ConnectionCheck[] }> {
  return callEdgeFunction("school-connection", { application_id: applicationId });
}

/** E-mails a NEW single-use set-password link to the application's admin address (the old link stops working). */
export async function resendAdminInvite(applicationId: string): Promise<void> {
  await callEdgeFunction("provision-run", { application_id: applicationId, action: "resend_invite" });
}

export interface SetupRunResult {
  done: boolean;
  status: "completed" | "continue" | "busy";
  message: string;
  completedSteps: string[];
}

/**
 * Runs or continues a school's setup inside Supabase (no worker host). One call does what fits in
 * the time limit; when `done` is false press Continue setup and it resumes where it stopped.
 */
export async function runSchoolSetup(applicationId: string): Promise<SetupRunResult> {
  return callEdgeFunction("provision-run", { application_id: applicationId });
}

export async function listProvisioningWorkers(): Promise<ProvisioningWorkerRow[]> {
  const { data, error } = await supabase.rpc("list_provisioning_workers");
  if (error) throw friendly(error, "Could not load worker endpoints.");
  return (data ?? []) as ProvisioningWorkerRow[];
}

export async function saveProvisioningWorker(input: {
  id?: string | null;
  label: string;
  url: string;
  priority: number;
  enabled: boolean;
  signingSecret?: string;
}): Promise<void> {
  const { error } = await supabase.rpc("upsert_provisioning_worker", {
    p_id: input.id ?? null,
    p_label: input.label,
    p_url: input.url,
    p_priority: input.priority,
    p_enabled: input.enabled,
    p_signing_secret: input.signingSecret?.trim() ? input.signingSecret.trim() : null,
    p_clear_secret: false,
  });
  if (error) throw friendly(error, "The worker endpoint could not be saved.");
}

export async function deleteProvisioningWorker(id: string): Promise<void> {
  const { error } = await supabase.rpc("delete_provisioning_worker", { p_id: id });
  if (error) throw friendly(error, "The worker endpoint could not be removed.");
}
