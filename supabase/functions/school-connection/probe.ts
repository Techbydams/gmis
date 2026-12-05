/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Pure "Test connection" logic for a school's own Supabase project.
 * Every message is a fixed string: nothing a school typed (URL, keys,
 * password, host) is ever echoed back, logged or stored.
 */

export interface SchoolSecrets {
  supabase_url: string;
  project_ref: string;
  anon_key: string;
  service_role_key: string;
  db_url: string;
}

export interface CheckResult {
  name: "project_url" | "anon_key" | "service_role_key" | "database";
  ok: boolean;
  message: string;
}

export type DbProbeOutcome = "ok" | "auth" | "timeout" | "unreachable" | "other";

export interface ProbeIo {
  fetchImpl: typeof fetch;
  dbProbe: (dbUrl: string) => Promise<DbProbeOutcome>;
  timeoutMs?: number;
}

/** Role and project ref from a JWT-shaped key; null for opaque (sb_*) keys. */
export function keyClaims(key: string): { role?: string; ref?: string } | null {
  if (!key.startsWith("eyJ")) return null;
  try {
    const part = key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(part + "=".repeat((4 - (part.length % 4)) % 4)));
    return { role: typeof json.role === "string" ? json.role : undefined, ref: typeof json.ref === "string" ? json.ref : undefined };
  } catch {
    return null;
  }
}

async function status(io: ProbeIo, url: string, key: string): Promise<number | "timeout" | "unreachable"> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), io.timeoutMs ?? 10000);
  try {
    const res = await io.fetchImpl(url, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: ctrl.signal });
    return res.status;
  } catch (err) {
    return (err as { name?: string })?.name === "AbortError" ? "timeout" : "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

function dbShapeProblem(dbUrl: string, ref: string): string | null {
  let u: URL;
  try {
    u = new URL(dbUrl);
  } catch {
    return "The database connection string is not a valid postgresql:// address.";
  }
  if (u.protocol !== "postgresql:" && u.protocol !== "postgres:") return "The database connection string must start with postgresql://.";
  if ((u.port || "5432") !== "5432") return "Use the Session pooler string (port 5432), not the transaction pooler (6543).";
  if (!u.username || !u.password) return "The database connection string needs a user and password.";
  const user = decodeURIComponent(u.username);
  const host = u.hostname;
  if (host.endsWith(".pooler.supabase.com") && !user.endsWith(`.${ref}`)) {
    return "The database user does not belong to this project (expected postgres.<project ref>).";
  }
  if (!host.endsWith(".supabase.com") && !host.endsWith(".supabase.co")) {
    return "The database host is not a Supabase host.";
  }
  return null;
}

export async function testSchoolConnection(c: SchoolSecrets, io: ProbeIo): Promise<{ ok: boolean; checks: CheckResult[] }> {
  const base = c.supabase_url.replace(/\/$/, "");
  const checks: CheckResult[] = [];

  const health = await status(io, `${base}/auth/v1/health`, c.anon_key);
  checks.push({
    name: "project_url",
    ok: health === 200,
    message:
      health === 200 ? "The project is reachable."
      : health === "timeout" ? "The project did not answer in time. It may be paused; open it in the Supabase dashboard."
      : health === "unreachable" ? "Could not reach the project URL."
      : `The project answered with HTTP ${health}. Check the project URL and that it is not paused.`,
  });

  const anonClaims = keyClaims(c.anon_key);
  if (anonClaims && (anonClaims.role !== "anon" || (anonClaims.ref && anonClaims.ref !== c.project_ref))) {
    checks.push({ name: "anon_key", ok: false, message: "This is not the anon key of this project." });
  } else {
    const st = await status(io, `${base}/auth/v1/settings`, c.anon_key);
    checks.push({
      name: "anon_key",
      ok: st === 200,
      message: st === 200 ? "The anon key works." : typeof st === "number" ? "The anon key was rejected." : "The anon key could not be checked.",
    });
  }

  const svcClaims = keyClaims(c.service_role_key);
  if (svcClaims && (svcClaims.role !== "service_role" || (svcClaims.ref && svcClaims.ref !== c.project_ref))) {
    checks.push({ name: "service_role_key", ok: false, message: "This is not the service-role key of this project." });
  } else {
    const st = await status(io, `${base}/auth/v1/admin/users?per_page=1`, c.service_role_key);
    checks.push({
      name: "service_role_key",
      ok: st === 200,
      message: st === 200 ? "The service-role key works." : typeof st === "number" ? "The service-role key was rejected." : "The service-role key could not be checked.",
    });
  }

  const problem = dbShapeProblem(c.db_url, c.project_ref);
  if (problem) {
    checks.push({ name: "database", ok: false, message: problem });
  } else {
    const out = await io.dbProbe(c.db_url);
    checks.push({
      name: "database",
      ok: out === "ok",
      message:
        out === "ok" ? "The database accepted the connection."
        : out === "auth" ? "The database rejected the user or password."
        : out === "timeout" ? "The database did not answer in time."
        : out === "unreachable" ? "Could not reach the database host."
        : "The database connection failed.",
    });
  }

  return { ok: checks.every((k) => k.ok), checks };
}
