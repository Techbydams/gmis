/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Canonical Versioned Tenant Migration Loader & Parameterized Seeder.
 *
 * Single Source of Truth Policy:
 *   Newly provisioned institutions execute the EXACT canonical Phase 0
 *   tenant baseline & security scripts maintained in the repository:
 *     1. `0000_tenant_canonical_baseline`
 *        -> `gmis-app/supabase/tenant-setup.sql`
 *     2. `0001_tenant_phase0_security_and_parity`
 *        -> `gmis-app/supabase/migrations/phase0/0001_tenant_phase0_security_and_parity.sql`
 *
 *   For containerized builds, `npm run build` / Docker COPY mirrors those exact
 *   files under `canonical-sql/` without any hand-maintained SQL duplication.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ApplicationDetail, TemplateSeedData } from "../types.js";
import type { MigrationScript, ParameterizedQuery } from "../adapters/postgresRunner.js";

export const TENANT_SCHEMA_VERSION = "0001_tenant_phase0_security_and_parity";

function resolveCanonicalFile(relativeFromSupabaseDir: string, overrideDir?: string): string {
  const candidates: string[] = [];

  if (overrideDir) {
    candidates.push(resolve(overrideDir, relativeFromSupabaseDir));
  }
  if (process.env.GMIS_TENANT_SQL_DIR) {
    candidates.push(resolve(process.env.GMIS_TENANT_SQL_DIR, relativeFromSupabaseDir));
  }

  const here = dirname(fileURLToPath(import.meta.url));
  // 1. Container-local mirror (`workers/provisioning-worker/canonical-sql/...`)
  candidates.push(resolve(here, "..", "..", "canonical-sql", relativeFromSupabaseDir));
  candidates.push(resolve(here, "..", "..", "..", "canonical-sql", relativeFromSupabaseDir));
  // 2. Monorepo canonical location (`gmis-app/supabase/...`) from src/sql or dist/src/sql
  candidates.push(resolve(here, "..", "..", "..", "..", "gmis-app", "supabase", relativeFromSupabaseDir));
  candidates.push(resolve(here, "..", "..", "..", "..", "..", "gmis-app", "supabase", relativeFromSupabaseDir));

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `Unable to locate canonical tenant SQL '${relativeFromSupabaseDir}'. Searched: ${candidates.join(", ")}`,
  );
}

export function loadCanonicalTenantMigrations(overrideSupabaseDir?: string): MigrationScript[] {
  const setupSqlPath = resolveCanonicalFile("tenant-setup.sql", overrideSupabaseDir);
  const phase0SqlPath = resolveCanonicalFile(
    "migrations/phase0/0001_tenant_phase0_security_and_parity.sql",
    overrideSupabaseDir,
  );

  return [
    {
      version: "0000_tenant_canonical_baseline",
      description: "GMIS canonical tenant schema baseline (gmis-app/supabase/tenant-setup.sql)",
      sql: readFileSync(setupSqlPath, "utf8"),
    },
    {
      version: "0001_tenant_phase0_security_and_parity",
      description: "GMIS Phase 0 tenant RLS isolation, secret isolation, payment RPCs & schema parity",
      sql: readFileSync(phase0SqlPath, "utf8"),
    },
  ];
}

export function buildTenantSeedQueries(
  app: ApplicationDetail,
  template: TemplateSeedData | null,
): ParameterizedQuery[] {
  const nowYear = new Date().getUTCFullYear();
  const nextYear = nowYear + 1;
  const sessionName = `${nowYear}/${nextYear}`;
  const periods =
    template && Array.isArray(template.periods_seed) && template.periods_seed.length > 0
      ? template.periods_seed
      : [
          { name: "First Semester", order: 1 },
          { name: "Second Semester", order: 2 },
        ];
  const firstPeriodName = periods[0]?.name || "First Semester";

  const queries: ParameterizedQuery[] = [
    // Ensure org_settings exists and reflects the institution's real onboarding identity
    {
      text: `
        INSERT INTO public.org_settings (
          school_name, school_address, school_phone, school_email,
          current_session, current_semester, allow_self_registration, registration_open
        )
        SELECT $1, NULLIF($2, ''), NULLIF($3, ''), $4, $5, $6, TRUE, FALSE
        WHERE NOT EXISTS (SELECT 1 FROM public.org_settings);
      `,
      values: [
        app.name,
        app.address ?? "",
        app.phone ?? app.admin_phone ?? "",
        app.admin_email,
        sessionName,
        firstPeriodName,
      ],
    },
    {
      text: `
        UPDATE public.org_settings
        SET
          school_name      = $1,
          school_address   = COALESCE(NULLIF($2, ''), school_address),
          school_phone     = COALESCE(NULLIF($3, ''), school_phone),
          school_email     = $4,
          current_session  = $5,
          current_semester = $6,
          updated_at       = NOW();
      `,
      values: [
        app.name,
        app.address ?? "",
        app.phone ?? app.admin_phone ?? "",
        app.admin_email,
        sessionName,
        firstPeriodName,
      ],
    },
    // Set active session cleanly alongside any canonical baseline session
    {
      text: `UPDATE public.academic_sessions SET is_current = FALSE WHERE start_year <> $1;`,
      values: [nowYear],
    },
    {
      text: `
        INSERT INTO public.academic_sessions (name, start_year, end_year, is_current)
        VALUES ($1, $2, $3, TRUE)
        ON CONFLICT (start_year, end_year) DO UPDATE SET name = EXCLUDED.name, is_current = TRUE;
      `,
      values: [sessionName, nowYear, nextYear],
    },
  ];

  for (let i = 0; i < periods.length; i++) {
    const pName = periods[i]?.name?.trim();
    if (!pName) continue;
    queries.push({
      text: `
        INSERT INTO public.semesters (session_id, name, is_current, is_open)
        SELECT id, $1, $2, FALSE FROM public.academic_sessions WHERE start_year = $3 LIMIT 1
        ON CONFLICT (session_id, name) DO UPDATE SET is_current = EXCLUDED.is_current;
      `,
      values: [pName, i === 0, nowYear],
    });
  }

  // Seed initial grading system from selected template (safely clamped within 0..5)
  const gradingRows =
    template && Array.isArray(template.grading_seed) && template.grading_seed.length > 0
      ? template.grading_seed
      : [];

  for (const band of gradingRows) {
    const clampedGp = Math.max(0, Math.min(5, Number(band.gp ?? 0)));
    queries.push({
      text: `
        INSERT INTO public.grading_system (grade, min_score, max_score, grade_point, remark)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (grade) DO UPDATE SET
          min_score   = EXCLUDED.min_score,
          max_score   = EXCLUDED.max_score,
          grade_point = EXCLUDED.grade_point,
          remark      = EXCLUDED.remark;
      `,
      values: [band.grade, band.min, band.max, clampedGp, band.remark ?? ""],
    });
  }

  return queries;
}
