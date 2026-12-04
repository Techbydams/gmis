-- GMIS 0011 verification (staging tenant after 0001 … 0011)
-- AC-6.1 daily & late attendance + guardian notice · AC-6.2 biometric bridge data rules
-- (HMAC, timestamp and 401/404 checks live in the Edge Function; see its tests.)
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0110000-0000-4000-8000-000000000001', 'v11.admin@test.edu', NOW(), NOW()),
  ('a0110000-0000-4000-8000-000000000002', 'v11.home@test.edu',  NOW(), NOW()),
  ('a0110000-0000-4000-8000-000000000003', 'v11.other@test.edu', NOW(), NOW()),
  ('a0110000-0000-4000-8000-000000000021', 'v11.parent@test.edu', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('aa110000-0000-4000-8000-000000000001', 'a0110000-0000-4000-8000-000000000001', 'v11.admin@test.edu', 'V11 Admin', 'super_admin', TRUE) ON CONFLICT DO NOTHING;
INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('cb110000-0000-4000-8000-000000000001', 'a0110000-0000-4000-8000-000000000002', 'v11.home@test.edu',  'Home T',  'V11/H', TRUE),
  ('cb110000-0000-4000-8000-000000000002', 'a0110000-0000-4000-8000-000000000003', 'v11.other@test.edu', 'Other T', 'V11/O', TRUE)
ON CONFLICT DO NOTHING;
INSERT INTO academic_sessions (id, name, start_year, end_year, is_current) VALUES
  ('5eb00000-0000-4000-8000-000000000001', 'V11 2080/2081', 2080, 2081, FALSE) ON CONFLICT DO NOTHING;
INSERT INTO education_stages (id, stage_key, name, age_tier, sort_order) VALUES
  ('57b00000-0000-4000-8000-000000000001', 'v11_primary', 'V11 Primary', 'child', 1) ON CONFLICT DO NOTHING;
INSERT INTO academic_levels (id, stage_id, level_code, name, sequence_order) VALUES
  ('17b00000-0000-4000-8000-000000000001', '57b00000-0000-4000-8000-000000000001', 'V11P2', 'Primary 2', 2) ON CONFLICT DO NOTHING;
INSERT INTO class_sections (id, academic_session_id, stage_id, level_id, section_code, name, capacity, homeroom_teacher_id) VALUES
  ('c5b00000-0000-4000-8000-000000000001', '5eb00000-0000-4000-8000-000000000001', '57b00000-0000-4000-8000-000000000001',
   '17b00000-0000-4000-8000-000000000001', 'V11P2A', 'Primary 2A', 30, 'cb110000-0000-4000-8000-000000000001') ON CONFLICT DO NOTHING;
INSERT INTO students (id, admission_number, email, first_name, last_name, status, email_verified, stage_id, level_id, class_section_id, parent_supabase_uid) VALUES
  ('bb110000-0000-4000-8000-000000000001', 'V11-001', 'v11.a@test.edu', 'Ada', 'Two', 'active', TRUE,
   '57b00000-0000-4000-8000-000000000001', '17b00000-0000-4000-8000-000000000001', 'c5b00000-0000-4000-8000-000000000001', NULL),
  ('bb110000-0000-4000-8000-000000000002', 'V11-002', 'v11.b@test.edu', 'Bola', 'Two', 'active', TRUE,
   '57b00000-0000-4000-8000-000000000001', '17b00000-0000-4000-8000-000000000001', 'c5b00000-0000-4000-8000-000000000001',
   'a0110000-0000-4000-8000-000000000021'),
  ('bb110000-0000-4000-8000-000000000003', 'V11-003', 'v11.c@test.edu', 'Chi', 'Elsewhere', 'active', TRUE, NULL, NULL, NULL, NULL)
ON CONFLICT DO NOTHING;
-- re-runnable
DELETE FROM attendance_records WHERE student_id IN ('bb110000-0000-4000-8000-000000000001', 'bb110000-0000-4000-8000-000000000002');
DELETE FROM notifications WHERE user_id = 'a0110000-0000-4000-8000-000000000021';
DELETE FROM biometric_enrollments WHERE hardware_user_ref LIKE 'V11-%';
COMMIT;

-- ── T1 AC-6.1 daily register ─────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB; n INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0110000-0000-4000-8000-000000000003', true);
  BEGIN PERFORM public.mark_daily_attendance('c5b00000-0000-4000-8000-000000000001', CURRENT_DATE,
          '[{"student_id":"bb110000-0000-4000-8000-000000000001","status":"present"}]');
        RAISE EXCEPTION 'T1 FAILED other teacher marked the register';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0110000-0000-4000-8000-000000000002', true);
  r := public.mark_daily_attendance('c5b00000-0000-4000-8000-000000000001', CURRENT_DATE - 1,
        '[{"student_id":"bb110000-0000-4000-8000-000000000001","status":"present"},
          {"student_id":"bb110000-0000-4000-8000-000000000002","status":"late"}]');
  IF (r->>'saved')::INT <> 2 OR (r->>'notified')::INT <> 1 THEN RAISE EXCEPTION 'T1 FAILED result %', r; END IF;
  -- re-marking is an update, not a duplicate
  r := public.mark_daily_attendance('c5b00000-0000-4000-8000-000000000001', CURRENT_DATE - 1,
        '[{"student_id":"bb110000-0000-4000-8000-000000000002","status":"late"}]');
  IF (r->>'notified')::INT <> 0 THEN RAISE EXCEPTION 'T1 FAILED duplicate notice'; END IF;
  SELECT count(*) INTO n FROM public.attendance_records WHERE class_section_id = 'c5b00000-0000-4000-8000-000000000001' AND attendance_scope = 'daily';
  IF n <> 2 THEN RAISE EXCEPTION 'T1 FAILED teacher sees % daily rows', n; END IF;

  BEGIN PERFORM public.mark_daily_attendance('c5b00000-0000-4000-8000-000000000001', CURRENT_DATE + 2,
          '[{"student_id":"bb110000-0000-4000-8000-000000000001","status":"present"}]');
        RAISE EXCEPTION 'T1 FAILED future date accepted';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM LIKE 'T1 FAILED%' THEN RAISE; END IF; END;
  BEGIN PERFORM public.mark_daily_attendance('c5b00000-0000-4000-8000-000000000001', CURRENT_DATE - 1,
          '[{"student_id":"bb110000-0000-4000-8000-000000000003","status":"present"}]');
        RAISE EXCEPTION 'T1 FAILED learner outside the class accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0110000-0000-4000-8000-000000000021', true);
  SELECT count(*) INTO n FROM public.notifications WHERE title = 'Arrived late';
  IF n <> 1 THEN RAISE EXCEPTION 'T1 FAILED guardian notices = %', n; END IF;
  SELECT count(*) INTO n FROM public.attendance_records WHERE student_id = 'bb110000-0000-4000-8000-000000000002' AND status = 'late';
  IF n <> 1 THEN RAISE EXCEPTION 'T1 FAILED guardian cannot see late row'; END IF;
END $$;
ROLLBACK;

-- ── T2 AC-6.2 biometric events ───────────────────────────────
BEGIN;
DO $$
DECLARE d JSONB; dev UUID; o TEXT; n INT; t0 TIMESTAMPTZ := date_trunc('day', NOW()) + INTERVAL '10 hours';
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0110000-0000-4000-8000-000000000001', true);
  d := public.register_biometric_device('V11 Gate', 'Main gate');
  dev := (d->>'device_id')::UUID;
  IF length(d->>'secret') < 48 THEN RAISE EXCEPTION 'T2 FAILED weak secret'; END IF;
  INSERT INTO biometric_enrollments (student_id, hardware_user_ref) VALUES
    ('bb110000-0000-4000-8000-000000000001', 'V11-R1'), ('bb110000-0000-4000-8000-000000000002', 'V11-R2');
  UPDATE org_settings SET timezone = 'UTC', daily_attendance_cutoff = '11:00';

  o := public.ingest_biometric_event(dev, 'V11-R1', t0)->>'outcome';                         IF o <> 'checked_in'  THEN RAISE EXCEPTION 'T2 FAILED %', o; END IF;
  o := public.ingest_biometric_event(dev, 'V11-R1', t0 + INTERVAL '1 minute')->>'outcome';   IF o <> 'duplicate'   THEN RAISE EXCEPTION 'T2 FAILED dup %', o; END IF;
  o := public.ingest_biometric_event(dev, 'V11-R1', t0 + INTERVAL '6 hours')->>'outcome';    IF o <> 'checked_out' THEN RAISE EXCEPTION 'T2 FAILED out %', o; END IF;
  o := public.ingest_biometric_event(dev, 'V11-R2', t0 + INTERVAL '2 hours')->>'outcome';    IF o <> 'late'        THEN RAISE EXCEPTION 'T2 FAILED late %', o; END IF;
  o := public.ingest_biometric_event(dev, 'NOPE-1', t0)->>'outcome';                         IF o <> 'unmapped'    THEN RAISE EXCEPTION 'T2 FAILED unmapped %', o; END IF;
  UPDATE biometric_devices SET is_active = FALSE WHERE id = dev;
  o := public.ingest_biometric_event(dev, 'V11-R1', t0)->>'outcome';                         IF o <> 'inactive_device' THEN RAISE EXCEPTION 'T2 FAILED inactive %', o; END IF;

  SELECT count(*) INTO n FROM notifications WHERE user_id = 'a0110000-0000-4000-8000-000000000021' AND title = 'Arrived late';
  IF n <> 1 THEN RAISE EXCEPTION 'T2 FAILED late notice = %', n; END IF;
  SELECT count(*) INTO n FROM attendance_records WHERE source = 'biometric' AND student_id IN ('bb110000-0000-4000-8000-000000000001', 'bb110000-0000-4000-8000-000000000002');
  IF n <> 2 THEN RAISE EXCEPTION 'T2 FAILED biometric rows = %', n; END IF;
END $$;
ROLLBACK;

-- ── T3 secrets and no biometric templates ────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0110000-0000-4000-8000-000000000001', true);
DO $$
DECLARE bad TEXT;
BEGIN
  BEGIN PERFORM 1 FROM public.biometric_device_secrets; RAISE EXCEPTION 'T3 FAILED admin read device secrets';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.ingest_biometric_event(gen_random_uuid(), 'X', NOW()); RAISE EXCEPTION 'T3 FAILED client called ingest';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SELECT string_agg(table_name || '.' || column_name, ', ') INTO bad FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name LIKE 'biometric%'
     AND (data_type = 'bytea' OR column_name ~* '(template|image|fingerprint|minutiae|photo)');
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'T3 FAILED biometric payload columns: %', bad; END IF;
  RAISE NOTICE 'verify_0011: ALL PASS';
END $$;
ROLLBACK;
