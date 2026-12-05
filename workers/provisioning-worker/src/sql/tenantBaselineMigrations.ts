/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Canonical Versioned Tenant Migration Loader & Parameterized Seeder.
 *
 * Single Source of Truth Policy:
 *   Newly provisioned institutions execute the EXACT canonical Phase 0 & Phase 2
 *   tenant baseline, security & global academic structure scripts in the repository:
 *     1. `0000_tenant_canonical_baseline`
 *        -> `gmis-app/supabase/tenant-setup.sql`
 *     2. `0001_tenant_phase0_security_and_parity`
 *        -> `gmis-app/supabase/migrations/phase0/0001_tenant_phase0_security_and_parity.sql`
 *     3. `0003_tenant_phase2_global_academic_structure`
 *        -> `gmis-app/supabase/migrations/phase2/0003_tenant_phase2_global_academic_structure.sql`
 *     4. `0004_tenant_security_hardening`
 *        -> `gmis-app/supabase/migrations/security/0004_tenant_security_hardening.sql`
 *
 *   For containerized builds, `npm run build` / Docker COPY mirrors those exact
 *   files under `canonical-sql/` without any hand-maintained SQL duplication.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ApplicationDetail, TemplateSeedData } from "../types.js";
import type { MigrationScript, ParameterizedQuery } from "../adapters/postgresRunner.js";

export const TENANT_SCHEMA_VERSION = "0017_tenant_signup_cleanup";

const STAGE_DEFAULT_MAP: Record<string, { label: string; ageTier: "early_childhood" | "child" | "teen" | "adult" }> = {
  nursery: { label: "Nursery / Early Years", ageTier: "early_childhood" },
  primary: { label: "Primary / Elementary", ageTier: "child" },
  junior_secondary: { label: "Junior Secondary (JSS)", ageTier: "teen" },
  senior_secondary: { label: "Senior Secondary (SSS)", ageTier: "teen" },
  secondary: { label: "Secondary", ageTier: "teen" },
  maternelle: { label: "Maternelle", ageTier: "early_childhood" },
  primaire: { label: "Primaire (CI–CM2)", ageTier: "child" },
  college: { label: "Collège (6e–3e)", ageTier: "teen" },
  lycee: { label: "Lycée (2nde–Tle)", ageTier: "teen" },
  eyfs: { label: "Early Years (EYFS)", ageTier: "early_childhood" },
  sixth_form: { label: "Sixth Form (KS5)", ageTier: "teen" },
  prek: { label: "Pre-Kindergarten", ageTier: "early_childhood" },
  elementary: { label: "Elementary (Grades K–5)", ageTier: "child" },
  middle: { label: "Middle School (Grades 6–8)", ageTier: "teen" },
  high: { label: "High School (Grades 9–12)", ageTier: "teen" },
  undergraduate: { label: "Undergraduate", ageTier: "adult" },
  postgraduate: { label: "Postgraduate", ageTier: "adult" },
  nd: { label: "National Diploma (ND)", ageTier: "adult" },
  hnd: { label: "Higher National Diploma (HND)", ageTier: "adult" },
  nce: { label: "Nigeria Certificate in Education", ageTier: "adult" },
  vocational: { label: "Vocational & Trade Certification", ageTier: "adult" },
  professional: { label: "Professional / Executive", ageTier: "adult" },
  custom: { label: "Custom Educational Stage", ageTier: "adult" },
};

function inferStageKeyForLevel(
  levelName: string,
  stageKeys: string[],
): string {
  const lower = levelName.toLowerCase();
  const findAny = (candidates: string[]) => candidates.find((c) => stageKeys.includes(c));

  if (/^(kg|nursery|creche|playgroup|reception|eyfs|pre-?k|maternelle)/i.test(lower)) {
    return findAny(["nursery", "eyfs", "prek", "maternelle"]) ?? stageKeys[0];
  }
  if (/^(primary|kindergarten|grade [1-5]\b|year [1-6]\b|ci\b|cp\b|ce[12]|cm[12])/i.test(lower)) {
    return findAny(["primary", "elementary", "primaire"]) ?? stageKeys[0];
  }
  if (/^(jss|middle|grade [6-8]\b|year [7-9]\b|6ème|6eme|5ème|5eme|4ème|4eme|3ème|3eme)/i.test(lower)) {
    return findAny(["junior_secondary", "middle", "secondary", "college"]) ?? stageKeys[0];
  }
  if (/^(ss[s ]?[1-3]|grade (9|10|11|12)\b|year (10|11)\b|2nde|1ère|1ere|terminale)/i.test(lower)) {
    return findAny(["senior_secondary", "high", "secondary", "lycee"]) ?? stageKeys[0];
  }
  if (/^year (12|13)\b/i.test(lower)) {
    return findAny(["sixth_form", "senior_secondary"]) ?? stageKeys[0];
  }
  if (/^hnd/i.test(lower)) return findAny(["hnd"]) ?? stageKeys[0];
  if (/^nd/i.test(lower)) return findAny(["nd"]) ?? stageKeys[0];
  if (/^(masters|doctorate|pg)/i.test(lower)) return findAny(["postgraduate"]) ?? stageKeys[0];
  return stageKeys[0];
}

function inferCategoryKey(app: ApplicationDetail, template: TemplateSeedData | null): string {
  if (app.category_key && app.category_key.trim()) return app.category_key.trim();
  const k = template?.key || "";
  if (k.includes("polytechnic")) return "polytechnic";
  if (k.includes("coe")) return "college_of_education";
  if (k.includes("vocational")) return "vocational";
  if (k.includes("k12") || k.includes("uk-national") || k.includes("us-k12")) {
    return app.selected_stages.length === 1 ? app.selected_stages[0] : "combined_k12";
  }
  if (app.selected_stages.some((s) => ["nursery", "primary", "junior_secondary", "senior_secondary", "primaire", "college", "lycee", "elementary", "middle", "high"].includes(s))) {
    return app.selected_stages.length === 1 ? app.selected_stages[0] : "combined_k12";
  }
  return "university";
}

function resolveCanonicalFile(relativeFromSupabaseDir: string, overrideDir?: string): string {
  const candidates: string[] = [];

  if (overrideDir) {
    candidates.push(resolve(overrideDir, relativeFromSupabaseDir));
  }
  if (process.env.GMIS_TENANT_SQL_DIR) {
    candidates.push(resolve(process.env.GMIS_TENANT_SQL_DIR, relativeFromSupabaseDir));
  }

  const here = dirname(fileURLToPath(import.meta.url));
  candidates.push(resolve(here, "..", "..", "canonical-sql", relativeFromSupabaseDir));
  candidates.push(resolve(here, "..", "..", "..", "canonical-sql", relativeFromSupabaseDir));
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

/**
 * Ordered tenant migrations applied to every newly provisioned school.
 * To add one: append it here (version = file name without .sql). The Dockerfile
 * copies the whole migrations/ folder, so no other worker change is needed.
 */
export const TENANT_MIGRATION_FILES: ReadonlyArray<{ version: string; path: string; description: string }> = [
  { version: "0000_tenant_canonical_baseline", path: "tenant-setup.sql",
    description: "GMIS canonical tenant schema baseline (gmis-app/supabase/tenant-setup.sql)" },
  { version: "0001_tenant_phase0_security_and_parity", path: "migrations/phase0/0001_tenant_phase0_security_and_parity.sql",
    description: "GMIS Phase 0 tenant RLS isolation, secret isolation, payment RPCs & schema parity" },
  { version: "0003_tenant_phase2_global_academic_structure", path: "migrations/phase2/0003_tenant_phase2_global_academic_structure.sql",
    description: "GMIS Phase 2 global 5-layer academic structure, multi-stage calendars & adaptive i18n/terminology" },
  { version: "0004_tenant_security_hardening", path: "migrations/security/0004_tenant_security_hardening.sql",
    description: "GMIS tenant security hardening: RPC rate limits, active-student writes, RPC-only voting, QR code isolation, storage ownership" },
  { version: "0006_tenant_phase2_completion", path: "migrations/phase2/0006_tenant_phase2_completion.sql",
    description: "GMIS Phase 2 completion: caller helpers, progression links, assign_student_enrollment" },
  { version: "0007_tenant_grading_engine", path: "migrations/phase3/0007_tenant_grading_engine.sql",
    description: "GMIS Phase 3a grading engine: scales, bands, distinctions, blueprints, scores, server-side rollup" },
  { version: "0008_tenant_report_cards_progression", path: "migrations/phase3/0008_tenant_report_cards_progression.sql",
    description: "GMIS Phase 3b report cards (snapshot, comments, opt-in ranks) and rule-based progression with audit log" },
  { version: "0009_tenant_k12_operations", path: "migrations/phase4/0009_tenant_k12_operations.sql",
    description: "GMIS Phase 4 K-12 operations: rooms, timetable conflicts, capacity, assignments, staff attendance" },
  { version: "0010_tenant_guardians_safety", path: "migrations/phase5/0010_tenant_guardians_safety.sql",
    description: "GMIS Phase 5 multi-guardian links, verified codes, safety profiles, guardian-teacher messages, age-safe rules" },
  { version: "0011_tenant_daily_attendance_biometric", path: "migrations/phase6/0011_tenant_daily_attendance_biometric.sql",
    description: "GMIS Phase 6a daily/late attendance with guardian notices and HMAC biometric bridge (no templates)" },
  { version: "0012_tenant_multi_gateway_billing", path: "migrations/phase6/0012_tenant_multi_gateway_billing.sql",
    description: "GMIS Phase 6b multi-gateway billing: Paystack, Flutterwave, Stripe, bank transfer with proof review" },
  { version: "0014_tenant_registration_operations", path: "migrations/phase8/0014_tenant_registration_operations.sql",
    description: "GMIS registration operations: windows, course rules, adviser approval, approval chains, ledger, degree progress" },
  { version: "0016_tenant_group_summary", path: "migrations/phase7/0016_tenant_group_summary.sql",
    description: "GMIS Phase 7 service-only school summary for multi-school groups (counts and totals, no personal data)" },
  { version: "0017_tenant_signup_cleanup", path: "migrations/security/0017_tenant_signup_cleanup.sql",
    description: "GMIS authenticated-only cleanup for rejected, unlinked student signups" },
];

export function loadCanonicalTenantMigrations(overrideSupabaseDir?: string): MigrationScript[] {
  return TENANT_MIGRATION_FILES.map((m) => ({
    version: m.version,
    description: m.description,
    sql: readFileSync(resolveCanonicalFile(m.path, overrideSupabaseDir), "utf8"),
  }));
}

export function buildTenantSeedQueries(
  app: ApplicationDetail,
  template: TemplateSeedData | null,
): ParameterizedQuery[] {
  const nowYear = new Date().getUTCFullYear();
  const nextYear = nowYear + 1;
  const sessionName = `${nowYear}/${nextYear}`;
  const categoryKey = inferCategoryKey(app, template);
  const terminology = JSON.stringify(template?.terminology_seed ?? {});

  const stagesSeed =
    template && Array.isArray(template.stages_seed) && template.stages_seed.length > 0
      ? template.stages_seed
      : (app.selected_stages?.length ? app.selected_stages : ["undergraduate"]).map((k) => ({
          key: k,
          label: STAGE_DEFAULT_MAP[k]?.label ?? k,
          age_tier: STAGE_DEFAULT_MAP[k]?.ageTier ?? "adult",
        }));

  // Respect institution's selected stages while keeping template labels/age_tiers
  const selectedSet = new Set(app.selected_stages?.length ? app.selected_stages : stagesSeed.map((s) => s.key));
  const activeStages = stagesSeed.filter((s) => selectedSet.has(s.key));
  const resolvedStages = activeStages.length > 0 ? activeStages : stagesSeed;
  const stageKeys = resolvedStages.map((s) => s.key);

  const periods =
    template && Array.isArray(template.periods_seed) && template.periods_seed.length > 0
      ? template.periods_seed
      : [
          { name: "First Semester", type: "semester", order: 1 },
          { name: "Second Semester", type: "semester", order: 2 },
        ];
  const firstPeriodName = periods[0]?.name || "First Semester";

  const queries: ParameterizedQuery[] = [
    // Preserve exact param indices $1..$4 for test compatibility; populate Phase 2 config columns
    {
      text: `
        INSERT INTO public.org_settings (
          school_name, school_address, school_phone, school_email,
          current_session, current_semester, allow_self_registration, registration_open,
          institution_category, enabled_stages, country_code, currency_code, currency_minor_units,
          locale, timezone, default_language, date_format, terminology_overrides
        )
        SELECT $1, NULLIF($2, ''), NULLIF($3, ''), $4, $5, $6, TRUE, FALSE,
               $7, $8::text[], $9, $10, $11, $12, $13, $14, $15, $16::jsonb
        WHERE NOT EXISTS (SELECT 1 FROM public.org_settings);
      `,
      values: [
        app.name,
        app.address ?? "",
        app.phone ?? app.admin_phone ?? "",
        app.admin_email,
        sessionName,
        firstPeriodName,
        categoryKey,
        stageKeys,
        app.country_code,
        app.currency_code,
        app.currency_minor_units,
        app.locale,
        app.timezone,
        app.default_language,
        app.date_format,
        terminology,
      ],
    },
    {
      text: `
        UPDATE public.org_settings
        SET
          school_name           = $1,
          school_address        = COALESCE(NULLIF($2, ''), school_address),
          school_phone          = COALESCE(NULLIF($3, ''), school_phone),
          school_email          = $4,
          current_session       = $5,
          current_semester      = $6,
          institution_category  = $7,
          enabled_stages        = $8::text[],
          country_code          = $9,
          currency_code         = $10,
          currency_minor_units  = $11,
          locale                = $12,
          timezone              = $13,
          default_language      = $14,
          date_format           = $15,
          terminology_overrides = COALESCE(terminology_overrides, '{}'::jsonb) || $16::jsonb,
          updated_at            = NOW();
      `,
      values: [
        app.name,
        app.address ?? "",
        app.phone ?? app.admin_phone ?? "",
        app.admin_email,
        sessionName,
        firstPeriodName,
        categoryKey,
        stageKeys,
        app.country_code,
        app.currency_code,
        app.currency_minor_units,
        app.locale,
        app.timezone,
        app.default_language,
        app.date_format,
        terminology,
      ],
    },
    {
      text: `UPDATE public.academic_sessions SET is_current = FALSE WHERE start_year <> $1;`,
      values: [nowYear],
    },
    {
      text: `
        INSERT INTO public.academic_sessions (name, start_year, end_year, cycle_type, is_current)
        VALUES ($1, $2, $3, 'academic_year', TRUE)
        ON CONFLICT (start_year, end_year) DO UPDATE SET name = EXCLUDED.name, is_current = TRUE;
      `,
      values: [sessionName, nowYear, nextYear],
    },
  ];

  // Seed Layer 2a: Education Stages
  for (let i = 0; i < resolvedStages.length; i++) {
    const st = resolvedStages[i];
    const meta = STAGE_DEFAULT_MAP[st.key];
    queries.push({
      text: `
        INSERT INTO public.education_stages (stage_key, name, age_tier, sort_order, is_active)
        VALUES ($1, $2, $3, $4, TRUE)
        ON CONFLICT (stage_key) DO UPDATE SET
          name       = EXCLUDED.name,
          age_tier   = EXCLUDED.age_tier,
          sort_order = EXCLUDED.sort_order,
          is_active  = TRUE;
      `,
      values: [
        st.key,
        st.label || meta?.label || st.key,
        st.age_tier || meta?.ageTier || "adult",
        i + 1,
      ],
    });
  }

  // Seed Layer 2b: Academic Levels
  const levelsSeed = template?.levels_seed ?? [];
  for (let i = 0; i < levelsSeed.length; i++) {
    const rawName = String(levelsSeed[i] ?? "").trim();
    if (!rawName) continue;
    const targetStageKey = inferStageKeyForLevel(rawName, stageKeys);
    const code = rawName.replace(/\s+/g, " ").slice(0, 32);
    queries.push({
      text: `
        INSERT INTO public.academic_levels (stage_id, level_code, name, sequence_order, is_active)
        SELECT s.id, $2, $3, $4, TRUE
        FROM public.education_stages s
        WHERE s.stage_key = $1
        ON CONFLICT (stage_id, level_code) DO UPDATE SET
          name           = EXCLUDED.name,
          sequence_order = EXCLUDED.sequence_order,
          is_active      = TRUE;
      `,
      values: [targetStageKey, code, rawName, i + 1],
    });
  }

  // Seed Layer 3: Academic Divisions
  const divisionsSeed = template?.divisions_seed ?? [];
  for (let i = 0; i < divisionsSeed.length; i++) {
    const div = divisionsSeed[i];
    const name = div?.name?.trim();
    if (!name) continue;
    queries.push({
      text: `
        INSERT INTO public.academic_divisions (division_type, code, name, sort_order, is_active)
        VALUES ($1, NULLIF($2, ''), $3, $4, TRUE)
        ON CONFLICT DO NOTHING;
      `,
      values: [div.level?.trim() || "section", div.code?.trim() || "", name, i + 1],
    });
  }

  // Seed Periods (Semesters / Terms / Trimesters) using scoped uniqueness
  for (let i = 0; i < periods.length; i++) {
    const pName = periods[i]?.name?.trim();
    if (!pName) continue;
    const pType = periods[i]?.type?.trim() || "term";
    const pOrder = periods[i]?.order ?? i + 1;
    queries.push({
      text: `
        INSERT INTO public.semesters (session_id, name, period_type, sequence_order, is_current, is_open, is_published)
        SELECT id, $1, $2, $3, $4, FALSE, TRUE
        FROM public.academic_sessions
        WHERE start_year = $5
        LIMIT 1
        ON CONFLICT DO NOTHING;
      `,
      values: [pName, pType, pOrder, i === 0, nowYear],
    });
  }

  // Seed Grading System from template (supports 0..100 scales)
  const gradingRows =
    template && Array.isArray(template.grading_seed) && template.grading_seed.length > 0
      ? template.grading_seed
      : [];

  for (const band of gradingRows) {
    const clampedGp = Math.max(0, Math.min(100, Number(band.gp ?? 0)));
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
