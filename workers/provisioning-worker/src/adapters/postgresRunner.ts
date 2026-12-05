/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Strict-TLS IPv4 Supavisor Session Pooler (`5432`) Postgres DDL & Migration Runner.
 *
 * Security invariants:
 *   1. Connects ONLY via Supavisor Session Pooler port 5432 with `ssl: { rejectUnauthorized: true }`.
 *   2. Verifies active TLS encryption on the session via `SELECT ssl_is_used() AS ssl_used` before DDL.
 *   3. Acquires `pg_advisory_lock` per project to eliminate concurrent migration races.
 *   4. Computes SHA-256 checksums for every migration script; rejects silent script drift on retries
 *      and skips already-applied versions idempotently inside `BEGIN ... COMMIT`.
 */

import { createHash } from "node:crypto";
import { resolvePoolerHost } from "../config.js";
import type {
  PgClientAdapter,
  PgClientFactory,
  PostgresConnectConfig,
} from "../types.js";

export interface MigrationScript {
  version: string;
  description: string;
  sql: string;
}

export interface ParameterizedQuery {
  text: string;
  values?: unknown[];
}

export interface MigrationRunResult {
  sslVerified: boolean;
  appliedVersions: string[];
  skippedVersions: string[];
  latestVersion: string;
}

export function computeSha256(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

/**
 * Strips balanced outermost `BEGIN;` / `COMMIT;` statements from canonical SQL
 * scripts so the runner can execute the script plus `schema_migrations`
 * checksum recording inside a single atomic transaction.
 */
export function stripOuterTransactionBlock(sql: string): string {
  return sql
    .replace(/^\s*BEGIN\s*;\s*$/gim, "")
    .replace(/^\s*COMMIT\s*;\s*$/gim, "");
}

export function buildSupavisorConfig(params: {
  projectRef: string;
  region: string;
  dbPassword: string;
  poolerHostOverride?: string;
  caPem?: string;
}): PostgresConnectConfig {
  const host = params.poolerHostOverride || resolvePoolerHost(params.region);
  return {
    host,
    port: 5432,
    database: "postgres",
    user: `postgres.${params.projectRef}`,
    password: params.dbPassword,
    ssl: {
      rejectUnauthorized: true,
      ...(params.caPem ? { ca: params.caPem } : {}),
    },
    connectionTimeoutMillis: 15000,
    statement_timeout: 120000,
  };
}

/**
 * Turns the connection string a platform admin saved (Supabase Session pooler
 * or direct string) into a strict-TLS config. Errors name the problem only and
 * never echo the string.
 */
export function buildConfigFromConnectionString(
  dbUrl: string,
  caPem?: string,
): PostgresConnectConfig {
  let u: URL;
  try {
    u = new URL(dbUrl.trim());
  } catch {
    throw new Error("Database connection string is not a valid postgresql:// URL");
  }
  if (u.protocol !== "postgresql:" && u.protocol !== "postgres:") {
    throw new Error("Database connection string must start with postgresql://");
  }
  const port = u.port ? Number(u.port) : 5432;
  if (port !== 5432) {
    throw new Error("Use the Supabase Session pooler (port 5432) for migrations, not the transaction pooler (6543)");
  }
  const user = decodeURIComponent(u.username);
  const password = decodeURIComponent(u.password);
  if (!u.hostname || !user || !password) {
    throw new Error("Database connection string must include host, user and password");
  }
  return {
    host: u.hostname,
    port: 5432,
    database: decodeURIComponent(u.pathname.replace(/^\//, "")) || "postgres",
    user,
    password,
    ssl: {
      rejectUnauthorized: true,
      ...(caPem ? { ca: caPem } : {}),
    },
    connectionTimeoutMillis: 15000,
    statement_timeout: 120000,
  };
}

export async function createDefaultPgClient(
  config: PostgresConnectConfig,
): Promise<PgClientAdapter> {
  // Dynamically import `pg` so test suites can inject mocks cleanly and
  // runtime containers only depend on standard `pg`.
  const pgMod = (await import("pg")) as unknown as {
    Client: new (cfg: PostgresConnectConfig) => PgClientAdapter;
  };
  return new pgMod.Client(config);
}

export async function runTransactionalTenantMigrations(params: {
  config: PostgresConnectConfig;
  migrations: MigrationScript[];
  pgClientFactory?: PgClientFactory;
  onLog?: (level: "info" | "warn" | "error", msg: string) => Promise<void>;
}): Promise<MigrationRunResult> {
  if (!params.config.ssl || params.config.ssl.rejectUnauthorized !== true) {
    throw new Error("Strict TLS (ssl.rejectUnauthorized=true) is mandatory for Postgres connections");
  }

  const client = params.pgClientFactory
    ? params.pgClientFactory(params.config)
    : await createDefaultPgClient(params.config);

  const lockKey = 740119201; // Deterministic advisory lock ID for GMIS schema migrations
  const appliedVersions: string[] = [];
  const skippedVersions: string[] = [];

  await client.connect();
  let advisoryHeld = false;

  try {
    // 1. Assert encrypted TLS transport inside Postgres session
    const sslCheck = await client.query<{ ssl_used: boolean }>(
      "SELECT ssl_is_used() AS ssl_used",
    );
    const sslUsed = Boolean(sslCheck.rows[0]?.ssl_used);
    if (!sslUsed) {
      throw new Error("Postgres session refused or downgraded TLS (ssl_is_used() returned false)");
    }

    // 2. Acquire advisory lock so concurrent workers cannot collide
    await client.query("SELECT pg_advisory_lock($1)", [lockKey]);
    advisoryHeld = true;

    // 3. Ensure schema_migrations ledger exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.schema_migrations (
        version     VARCHAR(128) PRIMARY KEY,
        description TEXT         NOT NULL,
        checksum    VARCHAR(128) NOT NULL,
        applied_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
      );
    `);

    for (const mig of params.migrations) {
      const checksum = computeSha256(mig.sql);
      const existing = await client.query<{ version: string; checksum: string }>(
        "SELECT version, checksum FROM public.schema_migrations WHERE version = $1",
        [mig.version],
      );

      if (existing.rows.length > 0) {
        const storedChecksum = existing.rows[0].checksum;
        const isSha256Hex = /^[0-9a-f]{64}$/i.test(storedChecksum);
        if (storedChecksum === checksum) {
          skippedVersions.push(mig.version);
          await params.onLog?.("info", `Skipped already-applied migration ${mig.version}`);
          continue;
        }
        if (isSha256Hex) {
          throw new Error(
            `Migration checksum drift detected for '${mig.version}': expected ${storedChecksum}, got ${checksum}`,
          );
        }
        // Baseline SQL files may pre-seed symbolic version labels (e.g. 'phase0-tenant-v1');
        // normalize once by running idempotent migration and stamping real SHA-256 checksum.
      }

      await client.query("BEGIN");
      try {
        await client.query(stripOuterTransactionBlock(mig.sql));
        await client.query(
          `INSERT INTO public.schema_migrations (version, description, checksum)
           VALUES ($1, $2, $3)
           ON CONFLICT (version) DO UPDATE SET
             description = EXCLUDED.description,
             checksum    = EXCLUDED.checksum,
             applied_at  = NOW()`,
          [mig.version, mig.description, checksum],
        );
        await client.query("COMMIT");
        appliedVersions.push(mig.version);
        await params.onLog?.("info", `Applied migration ${mig.version} (checksum=${checksum.slice(0, 12)}...)`);
      } catch (err) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw err;
      }
    }

    const latestVersion =
      params.migrations.length > 0
        ? params.migrations[params.migrations.length - 1].version
        : "0000_none";

    return {
      sslVerified: true,
      appliedVersions,
      skippedVersions,
      latestVersion,
    };
  } finally {
    if (advisoryHeld) {
      await client.query("SELECT pg_advisory_unlock($1)", [lockKey]).catch(() => undefined);
    }
    await client.end().catch(() => undefined);
  }
}

export async function runTenantSeedQueries(params: {
  config: PostgresConnectConfig;
  queries: ParameterizedQuery[];
  pgClientFactory?: PgClientFactory;
}): Promise<void> {
  if (!params.config.ssl || params.config.ssl.rejectUnauthorized !== true) {
    throw new Error("Strict TLS is mandatory for Postgres seeding");
  }

  const client = params.pgClientFactory
    ? params.pgClientFactory(params.config)
    : await createDefaultPgClient(params.config);

  await client.connect();
  try {
    const sslCheck = await client.query<{ ssl_used: boolean }>(
      "SELECT ssl_is_used() AS ssl_used",
    );
    if (!sslCheck.rows[0]?.ssl_used) {
      throw new Error("Postgres session TLS check failed during tenant seeding");
    }

    await client.query("BEGIN");
    try {
      for (const q of params.queries) {
        await client.query(q.text, q.values ?? []);
      }
      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw err;
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}
