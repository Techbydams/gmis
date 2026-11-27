-- ============================================================
-- GMIS Phase 0 — RLS / RPC attack tests (tenant staging DB)
-- Run on gmis_tenant_stage after the Phase 0 migration.
-- Uses real database ROLES (anon / authenticated) and auth.uid() GUCs.
-- ============================================================
\set ON_ERROR_STOP on

-- ── FIXTURES (committed; each test transaction rolls back) ──
BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('11111111-1111-4111-8111-111111111111', 'parent.a@estam.edu', NOW(), NOW()),
  ('22222222-2222-4222-8222-222222222222', 'student.a@estam.edu', NOW(), NOW()),
  ('33333333-3333-4333-8333-333333333333', 'student.b@estam.edu', NOW(), NOW()),
  ('44444444-4444-4444-8444-444444444444', 'lecturer.a@estam.edu', NOW(), NOW()),
  ('55555555-5555-4555-8555-555555555555', 'lecturer.b@estam.edu', NOW(), NOW()),
  ('66666666-6666-4666-8666-666666666666', 'admin@estam.edu', NOW(), NOW()),
  ('77777777-7777-4777-8777-777777777777', 'nobody@estam.edu', NOW(), NOW()),
  ('88888888-8888-4888-8888-888888888888', 'unverified@estam.edu', NULL, NOW())
ON CONFLICT (id) DO NOTHING;

INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', '44444444-4444-4444-8444-444444444444', 'lecturer.a@estam.edu', 'Lecturer A', 'STA/001', TRUE),
  ('aaaaaaaa-0000-4000-8000-000000000002', '55555555-5555-4555-8555-555555555555', 'lecturer.b@estam.edu', 'Lecturer B', 'STA/002', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('bbbbbbbb-0000-4000-8000-000000000001', '66666666-6666-4666-8666-666666666666', 'admin@estam.edu', 'Admin', 'super_admin', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO students (id, supabase_uid, matric_number, email, first_name, last_name, level, status, parent_email, parent_supabase_uid, email_verified) VALUES
  ('cccccccc-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'EST/2024/001', 'student.a@estam.edu', 'Student', 'A', '400', 'active', 'parent.a@estam.edu', '11111111-1111-4111-8111-111111111111', TRUE),
  ('cccccccc-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'EST/2024/002', 'student.b@estam.edu', 'Student', 'B', '400', 'active', 'parent.b@estam.edu', NULL, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO courses (id, course_code, course_name, credit_units, semester, lecturer_id, is_active, session) VALUES
  ('dddddddd-0000-4000-8000-000000000001', 'CSC 401', 'Course A', 3, 'first', 'aaaaaaaa-0000-4000-8000-000000000001', TRUE, '2024/2025'),
  ('dddddddd-0000-4000-8000-000000000002', 'CSC 402', 'Course B', 3, 'first', 'aaaaaaaa-0000-4000-8000-000000000002', TRUE, '2024/2025')
ON CONFLICT DO NOTHING;

INSERT INTO semester_registrations (student_id, course_id, session, semester, status)
SELECT v.sid, v.cid, '2024/2025', 'first', 'registered'
FROM (VALUES
  ('cccccccc-0000-4000-8000-000000000001'::uuid, 'dddddddd-0000-4000-8000-000000000001'::uuid),
  ('cccccccc-0000-4000-8000-000000000002'::uuid, 'dddddddd-0000-4000-8000-000000000002'::uuid)
) AS v(sid, cid)
WHERE NOT EXISTS (
  SELECT 1 FROM semester_registrations sr WHERE sr.student_id = v.sid AND sr.course_id = v.cid AND sr.session = '2024/2025' AND sr.semester = 'first'
);

INSERT INTO results (student_id, course_id, session, semester, ca_score, exam_score, score, grade_point, published, is_locked) VALUES
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', '2024/2025', 'first', 30, 50, 80, 4.0, TRUE,  FALSE),
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000002', '2024/2025', 'first', 20, 40, 60, 3.0, FALSE, FALSE),
  ('cccccccc-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002', '2024/2025', 'first', 25, 45, 70, 3.5, TRUE,  TRUE),
  ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', '2024/2025', 'second', 10, 20, 30, 2.0, FALSE, FALSE)
ON CONFLICT DO NOTHING;

INSERT INTO fee_types (id, name) VALUES ('eeeeeeee-0000-4000-8000-000000000001', 'Tuition') ON CONFLICT (id) DO NOTHING;
INSERT INTO fee_structure (id, fee_type_id, name, amount, session, semester, is_active) VALUES
  ('ffffffff-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001', 'Tuition 400L', 500000, '2024/2025', 'first', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO student_payments (id, student_id, fee_type_id, fee_structure_id, amount, reference, status, session, semester, gateway, currency_code) VALUES
  ('99999999-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000001', 500000, 'GMIS-TEST-001', 'pending', '2024/2025', 'first', 'paystack', 'NGN'),
  ('99999999-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000002', 'eeeeeeee-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000001', 500000, 'GMIS-TEST-002', 'pending', '2024/2025', 'first', 'paystack', 'NGN')
ON CONFLICT DO NOTHING;

INSERT INTO qr_codes (id, course_id, lecturer_id, class_date, expires_at, used_count, is_active) VALUES
  ('abcdefab-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', CURRENT_DATE, NOW() + INTERVAL '1 hour', 0, TRUE)
ON CONFLICT DO NOTHING;
COMMIT;

-- ── AC-0.1 Parent isolation ────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT; t TEXT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.students;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.1a: parent sees % students (expected 1)', n; END IF;
  SELECT COUNT(*) INTO n FROM public.students WHERE id = 'cccccccc-0000-4000-8000-000000000002';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.1b: parent sees Student B'; END IF;
  SELECT COUNT(*) INTO n FROM public.results WHERE published = TRUE;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.1c: parent sees % published results (expected 1)', n; END IF;
  SELECT COUNT(*) INTO n FROM public.results WHERE published = FALSE;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.1d: parent sees unpublished results'; END IF;
  SELECT COUNT(*) INTO n FROM public.student_payments;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.1e: parent sees % payments (expected 1)', n; END IF;
  UPDATE public.students SET first_name = 'HACK' WHERE id = 'cccccccc-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.1f: parent UPDATE affected % rows', n; END IF;
  SELECT first_name INTO t FROM public.students WHERE id = 'cccccccc-0000-4000-8000-000000000002';
  IF t = 'HACK' THEN RAISE EXCEPTION 'FAIL AC-0.1f: parent modified Student B'; END IF;
  BEGIN
    INSERT INTO public.results (student_id, course_id, session, semester) VALUES ('cccccccc-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000001','2024/2025','first');
    RAISE EXCEPTION 'FAIL AC-0.1g: parent INSERT results succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS AC-0.1 Parent RLS isolation';
END $$;
ROLLBACK;

-- ── AC-0.2 Lecturer scoping ────────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.students;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.2a: lecturer A sees % students (expected 1)', n; END IF;
  SELECT COUNT(*) INTO n FROM public.students WHERE id = 'cccccccc-0000-4000-8000-000000000002';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.2b: lecturer A sees student B'; END IF;
  BEGIN
    INSERT INTO public.students (matric_number, email, first_name, last_name, level) VALUES ('HACK/1','hack@estam.edu','H','A','400');
    RAISE EXCEPTION 'FAIL AC-0.2c: lecturer INSERT students succeeded';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  UPDATE public.results SET ca_score = 31 WHERE student_id = 'cccccccc-0000-4000-8000-000000000001' AND course_id = 'dddddddd-0000-4000-8000-000000000001' AND semester = 'second';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.2d: lecturer cannot edit own unlocked result'; END IF;
  UPDATE public.results SET ca_score = 99 WHERE student_id = 'cccccccc-0000-4000-8000-000000000002' AND course_id = 'dddddddd-0000-4000-8000-000000000002';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.2e: lecturer edited another lecturer''s result'; END IF;
  UPDATE public.results SET ca_score = 99 WHERE student_id = 'cccccccc-0000-4000-8000-000000000002' AND course_id = 'dddddddd-0000-4000-8000-000000000002' AND is_locked = TRUE;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.2f: lecturer edited a locked result'; END IF;
  BEGIN
    UPDATE public.results SET is_locked = TRUE WHERE student_id = 'cccccccc-0000-4000-8000-000000000001' AND course_id = 'dddddddd-0000-4000-8000-000000000001' AND semester = 'second';
    RAISE EXCEPTION 'FAIL AC-0.2g: lecturer locked a result (WITH CHECK gap)';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  INSERT INTO public.attendance_records (student_id, course_id, class_date, status) VALUES ('cccccccc-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000001',CURRENT_DATE,'present');
  BEGIN
    INSERT INTO public.attendance_records (student_id, course_id, class_date, status) VALUES ('cccccccc-0000-4000-8000-000000000002','dddddddd-0000-4000-8000-000000000002',CURRENT_DATE,'present');
    RAISE EXCEPTION 'FAIL AC-0.2h: lecturer wrote attendance for another lecturer''s course';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS AC-0.2 Lecturer course scoping';
END $$;
ROLLBACK;

-- ── AC-0.2(g) inactive lecturer sees zero rows ─────────────
BEGIN;
UPDATE public.lecturers SET is_active = FALSE WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.students;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.2g: inactive lecturer still sees % students', n; END IF;
  RAISE NOTICE 'PASS AC-0.2g inactive lecturer isolation';
END $$;
ROLLBACK;

-- ── AC-0.3 Student protections / safe RPCs ─────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT; t TEXT; v_res JSONB;
BEGIN
  UPDATE public.qr_codes SET used_count = 99 WHERE id = 'abcdefab-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT used_count INTO n FROM public.qr_codes WHERE id = 'abcdefab-0000-4000-8000-000000000001';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.3a: student changed qr_codes.used_count to %', n; END IF;
  BEGIN
    UPDATE public.student_payments SET status = 'success' WHERE id = '99999999-0000-4000-8000-000000000001';
    GET DIAGNOSTICS n = ROW_COUNT;
    SELECT status INTO t FROM public.student_payments WHERE id = '99999999-0000-4000-8000-000000000001';
    IF n <> 0 OR t <> 'pending' THEN RAISE EXCEPTION 'FAIL AC-0.3b: student changed payment status to %', t; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.student_payments (student_id, amount, reference) VALUES ('cccccccc-0000-4000-8000-000000000001', 1, 'FAKE-1');
    RAISE EXCEPTION 'FAIL AC-0.3c: student inserted a fabricated payment';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO public.admin_users (email, full_name, role) VALUES ('hack@estam.edu','Hack','super_admin');
    RAISE EXCEPTION 'FAIL AC-0.4a: student inserted admin_users';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  -- Positive: server-priced payment initiation ignores client amount.
  SELECT public.initiate_student_payment('cccccccc-0000-4000-8000-000000000001','ffffffff-0000-4000-8000-000000000001','paystack') INTO v_res;
  IF (v_res->>'amount')::NUMERIC <> 500000 OR v_res->>'status' <> 'pending' THEN
    RAISE EXCEPTION 'FAIL AC-0.7b: initiate_student_payment did not use authoritative amount';
  END IF;
  IF v_res->>'gateway' <> 'paystack' OR v_res->>'currency_code' <> 'NGN' THEN
    RAISE EXCEPTION 'FAIL AC-0.7b: gateway/currency not recorded server-side';
  END IF;
  -- Positive QR RPC + replay protection.
  SELECT public.record_qr_attendance('abcdefab-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000001',CURRENT_DATE,'device-A') INTO v_res;
  IF (v_res->>'success')::BOOLEAN IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'FAIL AC-0.3d: QR RPC rejected valid scan: %', v_res; END IF;
  SELECT used_count INTO n FROM public.qr_codes WHERE id = 'abcdefab-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.3e: used_count not incremented atomically'; END IF;
  SELECT public.record_qr_attendance('abcdefab-0000-4000-8000-000000000001','dddddddd-0000-4000-8000-000000000001',CURRENT_DATE,'device-A') INTO v_res;
  IF (v_res->>'already_marked')::BOOLEAN IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'FAIL AC-0.3f: replay not detected'; END IF;
  SELECT used_count INTO n FROM public.qr_codes WHERE id = 'abcdefab-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL AC-0.3g: replay double-incremented used_count'; END IF;
  RAISE NOTICE 'PASS AC-0.3 Student protections and QR RPC';
END $$;
ROLLBACK;

-- ── AC-0.3(b) unauthenticated student lookup ───────────────
BEGIN;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
DO $$
DECLARE n INT; e TEXT;
BEGIN
  BEGIN
    SELECT COUNT(*) INTO n FROM public.students;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.3b: anon can SELECT students'; END IF;
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT email INTO e FROM public.lookup_student_by_matric('EST/2024/001');
  IF e IS DISTINCT FROM 'student.a@estam.edu' THEN RAISE EXCEPTION 'FAIL AC-0.3b: lookup RPC did not return email only'; END IF;
  RAISE NOTICE 'PASS AC-0.3b unauthenticated matric lookup returns email only';
END $$;
ROLLBACK;

-- ── AC-0.3(c) / AC-0.4(b) claim + registration RPCs ─────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '88888888-8888-4888-8888-888888888888', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.claim_institution_account('student');
    RAISE EXCEPTION 'FAIL AC-0.3c: unverified email claimed an account';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS AC-0.3c unverified claim rejected';
END $$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '77777777-7777-4777-8777-777777777777', true);
DO $$
BEGIN
  BEGIN
    PERFORM public.claim_institution_account('superuser');
    RAISE EXCEPTION 'FAIL AC-0.3c: invalid role not rejected';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  RAISE NOTICE 'PASS AC-0.3c invalid claim role rejected';
END $$;
ROLLBACK;

-- ── AC-0.7(d) secret isolation ──────────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
DO $$
DECLARE n INT;
BEGIN
  BEGIN
    PERFORM 1 FROM public.payment_gateway_secrets LIMIT 1;
    RAISE EXCEPTION 'FAIL AC-0.7d: student can read payment_gateway_secrets';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM public.payment_verification_logs LIMIT 1;
    RAISE EXCEPTION 'FAIL AC-0.7d: student can read verification ledger';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  SELECT COUNT(*) INTO n FROM information_schema.columns
   WHERE table_schema='public' AND table_name='org_settings_public'
     AND column_name IN ('paystack_secret_key','secret_key');
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL AC-0.7d: safe view exposes a secret column'; END IF;
  RAISE NOTICE 'PASS AC-0.7d gateway secrets and ledger isolated';
END $$;
ROLLBACK;

-- ── App workflow self-update guards, chat, notifications & inactive lecturer bounds ──
BEGIN;
-- Seed auxiliary fixtures as superuser before dropping privileges
INSERT INTO public.notifications (id, user_id, title, message, type, is_read) VALUES
  ('10101010-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'Fee Reminder', 'Pay tuition soon', 'info', FALSE),
  ('10101010-0000-4000-8000-000000000002', NULL, 'Campus Holiday', 'School closed Friday', 'info', FALSE)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.chat_messages (id, sender_id, course_id, message, is_read) VALUES
  ('20202020-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'Hello CSC 401', FALSE),
  ('20202020-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000002', 'dddddddd-0000-4000-8000-000000000002', 'Secret CSC 402 msg', FALSE)
ON CONFLICT (id) DO NOTHING;

-- Student A test
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT;
BEGIN
  -- Positive: own contact/avatar profile update works
  UPDATE public.students SET phone = '+234800000001', address = 'Campus Rd', first_name = 'Student', profile_photo = 'data:image/png;base64,abc'
  WHERE id = 'cccccccc-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: student cannot update own phone/address'; END IF;

  -- Positive: mark own personal notification is_read = true works
  UPDATE public.notifications SET is_read = TRUE WHERE id = '10101010-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: student cannot mark own notification read'; END IF;

  -- Positive: broadcast notification stays un-mutated by student batch markAllRead
  UPDATE public.notifications SET is_read = TRUE WHERE id IN ('10101010-0000-4000-8000-000000000001', '10101010-0000-4000-8000-000000000002');
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: student mutated broadcast notification (affected %)', n; END IF;

  -- Positive: enrolled course chat read + send works
  SELECT COUNT(*) INTO n FROM public.chat_messages WHERE course_id = 'dddddddd-0000-4000-8000-000000000001';
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: student cannot read enrolled course chat'; END IF;
  INSERT INTO public.chat_messages (sender_id, course_id, message, is_read)
  VALUES ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'Question about lab', FALSE);

  -- Negative: cannot read or inject into unenrolled CSC 402 chat
  SELECT COUNT(*) INTO n FROM public.chat_messages WHERE course_id = 'dddddddd-0000-4000-8000-000000000002';
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: student read unenrolled course chat!'; END IF;
  BEGIN
    INSERT INTO public.chat_messages (sender_id, course_id, message, is_read)
    VALUES ('cccccccc-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000002', 'Spam CSC 402', FALSE);
    RAISE EXCEPTION 'FAIL: student injected message into unenrolled course chat';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Negative: trigger blocks GPA/status/id_card_paid escalation
  BEGIN
    UPDATE public.students SET gpa = 5.0 WHERE id = 'cccccccc-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: student self-modified GPA';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.students SET id_card_paid = TRUE WHERE id = 'cccccccc-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: student self-modified id_card_paid';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.notifications SET title = 'HACKED' WHERE id = '10101010-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: student modified notification title';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- Negative: storage uploads to restricted buckets blocked for students
  IF to_regclass('storage.objects') IS NOT NULL THEN
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('course-materials', 'rogue.pdf');
      RAISE EXCEPTION 'FAIL: student uploaded to course-materials';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('announcements', 'rogue.png');
      RAISE EXCEPTION 'FAIL: student uploaded to announcements';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END IF;

  RAISE NOTICE 'PASS Student self-update guard, chat isolation & storage restrictions';
END $$;
ROLLBACK;

-- Lecturer self-update, course lock guard, and inactive lecturer denial
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT;
BEGIN
  -- Positive: avatar & lock own course
  UPDATE public.lecturers SET profile_picture_url = 'https://cdn.local/avatar.jpg' WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: lecturer cannot update own profile_picture_url'; END IF;

  UPDATE public.courses SET is_locked = TRUE WHERE id = 'dddddddd-0000-4000-8000-000000000001';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL: lecturer cannot lock own course'; END IF;

  -- Negative: cannot tamper credit_units or own is_active flag
  BEGIN
    UPDATE public.courses SET credit_units = 99 WHERE id = 'dddddddd-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: lecturer modified course credit_units';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE public.lecturers SET is_active = FALSE WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
    RAISE EXCEPTION 'FAIL: lecturer modified own is_active';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  RAISE NOTICE 'PASS Lecturer self-update & course lock guards';
END $$;
ROLLBACK;

-- Inactive lecturer denied qr_codes & semester_registrations; anon denied storage writes
BEGIN;
UPDATE public.lecturers SET is_active = FALSE WHERE id = 'aaaaaaaa-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '44444444-4444-4444-8444-444444444444', true);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM public.semester_registrations;
  IF n <> 0 THEN RAISE EXCEPTION 'FAIL: inactive lecturer read % semester_registrations', n; END IF;
  BEGIN
    INSERT INTO public.qr_codes (course_id, lecturer_id, class_date, expires_at, is_active)
    VALUES ('dddddddd-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', CURRENT_DATE, NOW() + INTERVAL '1 hour', TRUE);
    RAISE EXCEPTION 'FAIL: inactive lecturer created QR code';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RAISE NOTICE 'PASS Inactive lecturer denied QR & semester_registrations';
END $$;
ROLLBACK;

BEGIN;
SET LOCAL ROLE anon;
DO $$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'anon.jpg');
      RAISE EXCEPTION 'FAIL: anon uploaded to avatars bucket';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      INSERT INTO storage.objects (bucket_id, name) VALUES ('course-materials', 'anon.pdf');
      RAISE EXCEPTION 'FAIL: anon uploaded to course-materials bucket';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END IF;
  RAISE NOTICE 'PASS Anonymous tenant storage writes denied';
END $$;
ROLLBACK;
