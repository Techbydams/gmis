/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

/**
 * Tenant Baseline DDL & Template Seeding Queries for Newly Provisioned Institutions.
 *
 * NOTE: Before Phase 1 merges into `expo-migration`, sync `BASELINE_PHASE0_SQL`
 * directly with OpenCode's finalized Phase 0 `tenant-setup.sql` + `0001_tenant_*.sql`
 * artifact. Every table/trigger/RPC defined here honours the v2.1 Phase 0 Security Contract.
 */

import type { ApplicationDetail, TemplateSeedData } from "../types.js";
import type { MigrationScript, ParameterizedQuery } from "../adapters/postgresRunner.js";

export const TENANT_SCHEMA_VERSION = "0001_tenant_phase0_contract";

const BASELINE_PHASE0_SQL = `
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.academic_sessions (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       VARCHAR NOT NULL,
  start_year INT NOT NULL,
  end_year   INT NOT NULL,
  is_current BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT academic_sessions_years_check CHECK (end_year >= start_year),
  CONSTRAINT academic_sessions_start_year_end_year_key UNIQUE (start_year, end_year)
);

CREATE TABLE IF NOT EXISTS public.semesters (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  session_id UUID NOT NULL REFERENCES public.academic_sessions(id) ON DELETE CASCADE,
  name       VARCHAR NOT NULL,
  start_date DATE,
  end_date   DATE,
  is_open    BOOLEAN DEFAULT FALSE,
  is_current BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT semesters_session_id_name_key UNIQUE (session_id, name)
);

CREATE TABLE IF NOT EXISTS public.faculties (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       VARCHAR NOT NULL,
  code       VARCHAR NOT NULL UNIQUE,
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.departments (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name       VARCHAR NOT NULL,
  code       VARCHAR NOT NULL UNIQUE,
  faculty_id UUID REFERENCES public.faculties(id) ON DELETE SET NULL,
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.grading_system (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  grade       VARCHAR NOT NULL UNIQUE,
  min_score   NUMERIC NOT NULL,
  max_score   NUMERIC NOT NULL,
  grade_point NUMERIC NOT NULL,
  remark      VARCHAR,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT grading_system_range_check CHECK (max_score >= min_score),
  CONSTRAINT grading_system_score_check CHECK (min_score >= 0 AND max_score <= 100),
  CONSTRAINT grading_system_point_check CHECK (grade_point >= 0 AND grade_point <= 5)
);

CREATE TABLE IF NOT EXISTS public.admin_users (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  supabase_uid        UUID UNIQUE,
  email               VARCHAR NOT NULL UNIQUE,
  full_name           VARCHAR NOT NULL,
  role                VARCHAR NOT NULL DEFAULT 'admin',
  is_active           BOOLEAN DEFAULT TRUE,
  profile_picture_url TEXT,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  CONSTRAINT admin_users_role_check CHECK (role = ANY (ARRAY['super_admin','admin','registrar','bursary']))
);

CREATE TABLE IF NOT EXISTS public.org_settings (
  id                      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_name             VARCHAR,
  school_logo             VARCHAR,
  school_address          TEXT,
  school_phone            VARCHAR,
  school_email            VARCHAR,
  current_session         VARCHAR,
  current_semester        VARCHAR,
  allow_self_registration BOOLEAN DEFAULT TRUE,
  registration_open       BOOLEAN DEFAULT FALSE,
  require_fee_before_reg  BOOLEAN DEFAULT FALSE,
  id_card_template        TEXT,
  paystack_public_key     VARCHAR,
  updated_at              TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payment_gateways (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  gateway     VARCHAR NOT NULL UNIQUE,
  is_enabled  BOOLEAN DEFAULT FALSE,
  is_default  BOOLEAN DEFAULT FALSE,
  test_mode   BOOLEAN DEFAULT TRUE,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- Server-only gateway secret storage (RLS enabled, ZERO anon/authenticated policies)
CREATE TABLE IF NOT EXISTS public.payment_gateway_secrets (
  gateway_id               UUID PRIMARY KEY REFERENCES public.payment_gateways(id) ON DELETE CASCADE,
  vault_secret_id          UUID,
  secret_payload_encrypted TEXT,
  updated_at               TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.admin_users             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_settings            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_gateways        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_gateway_secrets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS admins_read_self ON public.admin_users;
CREATE POLICY admins_read_self ON public.admin_users
  FOR SELECT USING (supabase_uid = auth.uid());

DROP POLICY IF EXISTS admins_can_insert ON public.admin_users;
CREATE POLICY admins_can_insert ON public.admin_users
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.admin_users a
      WHERE a.supabase_uid = auth.uid()
        AND a.role = 'super_admin'
        AND a.is_active = TRUE
    )
  );

DROP POLICY IF EXISTS auth_read_org_settings ON public.org_settings;
CREATE POLICY auth_read_org_settings ON public.org_settings
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS admin_write_org_settings ON public.org_settings;
CREATE POLICY admin_write_org_settings ON public.org_settings
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.admin_users a
      WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE
    )
  );

CREATE OR REPLACE FUNCTION public.claim_institution_account(p_role TEXT)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid        UUID;
  v_email      TEXT;
  v_confirmed  TIMESTAMPTZ;
  v_target_id  UUID;
BEGIN
  v_uid := auth.uid();
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  SELECT email, email_confirmed_at INTO v_email, v_confirmed
  FROM auth.users WHERE id = v_uid;

  IF v_email IS NULL OR v_confirmed IS NULL THEN
    RAISE EXCEPTION 'Email confirmation required before claiming account' USING ERRCODE = '42501';
  END IF;

  IF lower(trim(COALESCE(p_role, ''))) <> 'admin' THEN
    RAISE EXCEPTION 'Role % claim handled after full portal sync', p_role USING ERRCODE = '22023';
  END IF;

  UPDATE public.admin_users
  SET supabase_uid = v_uid
  WHERE lower(email) = lower(v_email)
    AND supabase_uid IS NULL
    AND is_active = TRUE
  RETURNING id INTO v_target_id;

  IF v_target_id IS NULL THEN
    RAISE EXCEPTION 'No unclaimed active record matched verified email' USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object('claimed', TRUE, 'role', 'admin', 'record_id', v_target_id);
END;
$$;

REVOKE ALL ON FUNCTION public.claim_institution_account(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_institution_account(TEXT) TO authenticated;
`;

export const TENANT_BASELINE_MIGRATIONS: MigrationScript[] = [
  {
    version: TENANT_SCHEMA_VERSION,
    description: "GMIS Phase 0 canonical tenant contract baseline + hardened claim RPC",
    sql: BASELINE_PHASE0_SQL,
  },
];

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
    // Idempotent single-row org_settings initialization (strictly matched to existing tenant columns)
    {
      text: `
        INSERT INTO public.org_settings (
          school_name, school_address, school_phone, school_email,
          current_session, current_semester, allow_self_registration, registration_open
        )
        SELECT $1, $2, $3, $4, $5, $6, TRUE, FALSE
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
    // Idempotent initial academic session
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
        ON CONFLICT (session_id, name) DO NOTHING;
      `,
      values: [pName, i === 0, nowYear],
    });
  }

  // Seed initial grading system from selected template (safely clamped within 0..5)
  const gradingRows =
    template && Array.isArray(template.grading_seed) && template.grading_seed.length > 0
      ? template.grading_seed
      : [
          { grade: "A", min: 70, max: 100, gp: 5.0, remark: "Excellent" },
          { grade: "B", min: 60, max: 69, gp: 4.0, remark: "Good" },
          { grade: "C", min: 50, max: 59, gp: 3.0, remark: "Average" },
          { grade: "D", min: 45, max: 49, gp: 2.0, remark: "Pass" },
          { grade: "F", min: 0, max: 44, gp: 0.0, remark: "Fail" },
        ];

  for (const band of gradingRows) {
    const clampedGp = Math.max(0, Math.min(5, Number(band.gp ?? 0)));
    queries.push({
      text: `
        INSERT INTO public.grading_system (grade, min_score, max_score, grade_point, remark)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (grade) DO NOTHING;
      `,
      values: [band.grade, band.min, band.max, clampedGp, band.remark ?? ""],
    });
  }

  return queries;
}
