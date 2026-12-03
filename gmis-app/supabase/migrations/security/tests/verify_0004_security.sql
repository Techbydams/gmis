-- ============================================================
-- GMIS 0004 — tenant security hardening verification
-- Run on a staging tenant DB after 0001 + 0003 + 0004.
-- Uses real roles (anon / authenticated) + auth.uid() GUCs.
-- Every test runs in its own transaction and rolls back.
-- ============================================================
\set ON_ERROR_STOP on

-- ── Fixtures (committed) ───────────────────────────────────
BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0040000-0000-4000-8000-000000000001', 'v4.active@test.edu',  NOW(), NOW()),
  ('a0040000-0000-4000-8000-000000000002', 'v4.pending@test.edu', NOW(), NOW()),
  ('a0040000-0000-4000-8000-000000000003', 'v4.other@test.edu',   NOW(), NOW()),
  ('a0040000-0000-4000-8000-000000000011', 'v4.lec1@test.edu',    NOW(), NOW()),
  ('a0040000-0000-4000-8000-000000000012', 'v4.lec2@test.edu',    NOW(), NOW())
ON CONFLICT (id) DO NOTHING;

INSERT INTO departments (id, name, code) VALUES
  ('d0040000-0000-4000-8000-000000000001', 'V4 Dept One', 'V4D1'),
  ('d0040000-0000-4000-8000-000000000002', 'V4 Dept Two', 'V4D2')
ON CONFLICT DO NOTHING;

INSERT INTO lecturers (id, supabase_uid, email, full_name, staff_id, is_active) VALUES
  ('c0040000-0000-4000-8000-000000000011', 'a0040000-0000-4000-8000-000000000011', 'v4.lec1@test.edu', 'V4 Lec One', 'V4/L1', TRUE),
  ('c0040000-0000-4000-8000-000000000012', 'a0040000-0000-4000-8000-000000000012', 'v4.lec2@test.edu', 'V4 Lec Two', 'V4/L2', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO students (id, supabase_uid, matric_number, email, first_name, last_name, level, status, department_id, email_verified) VALUES
  ('b0040000-0000-4000-8000-000000000001', 'a0040000-0000-4000-8000-000000000001', 'V4/2026/001', 'v4.active@test.edu',  'V4', 'Active',  '100', 'active',  'd0040000-0000-4000-8000-000000000001', TRUE),
  ('b0040000-0000-4000-8000-000000000002', 'a0040000-0000-4000-8000-000000000002', 'V4/2026/002', 'v4.pending@test.edu', 'V4', 'Pending', '100', 'pending', 'd0040000-0000-4000-8000-000000000001', TRUE),
  ('b0040000-0000-4000-8000-000000000003', 'a0040000-0000-4000-8000-000000000003', 'V4/2026/003', 'v4.other@test.edu',   'V4', 'Other',   '100', 'active',  'd0040000-0000-4000-8000-000000000002', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO courses (id, course_code, course_name, credit_units, semester, lecturer_id, is_active, session) VALUES
  ('e0040000-0000-4000-8000-000000000001', 'V4C 101', 'V4 Course One', 3, 'first', 'c0040000-0000-4000-8000-000000000011', TRUE, '2026/2027'),
  ('e0040000-0000-4000-8000-000000000002', 'V4C 102', 'V4 Course Two', 3, 'first', 'c0040000-0000-4000-8000-000000000012', TRUE, '2026/2027')
ON CONFLICT DO NOTHING;

INSERT INTO semester_registrations (student_id, course_id, session, semester, status)
SELECT 'b0040000-0000-4000-8000-000000000001', 'e0040000-0000-4000-8000-000000000001', '2026/2027', 'first', 'registered'
WHERE NOT EXISTS (SELECT 1 FROM semester_registrations WHERE student_id = 'b0040000-0000-4000-8000-000000000001' AND course_id = 'e0040000-0000-4000-8000-000000000001');

INSERT INTO qr_codes (id, course_id, lecturer_id, class_date, expires_at, is_active) VALUES
  ('abcdef00-0000-4000-8000-000000000001', 'e0040000-0000-4000-8000-000000000001', 'c0040000-0000-4000-8000-000000000011', CURRENT_DATE, NOW() + INTERVAL '30 minutes', TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO elections (id, title, position, start_date, end_date, status, scope, department_id) VALUES
  ('f0040000-0000-4000-8000-000000000001', 'V4 Dept Rep', 'Rep', NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 day', 'active', 'departmental', 'd0040000-0000-4000-8000-000000000001'),
  ('f0040000-0000-4000-8000-000000000002', 'V4 Draft',    'Rep', NOW() - INTERVAL '1 day', NOW() + INTERVAL '1 day', 'draft',  'sug',          NULL)
ON CONFLICT DO NOTHING;

INSERT INTO election_candidates (id, election_id, student_id, full_name, nomination_status) VALUES
  ('f1040000-0000-4000-8000-000000000001', 'f0040000-0000-4000-8000-000000000001', 'b0040000-0000-4000-8000-000000000001', 'V4 Active', 'approved'),
  ('f1040000-0000-4000-8000-000000000002', 'f0040000-0000-4000-8000-000000000002', 'b0040000-0000-4000-8000-000000000003', 'V4 Other',  'approved')
ON CONFLICT DO NOTHING;

INSERT INTO chat_messages (id, sender_id, receiver_id, message, is_read) VALUES
  ('c4a70000-0000-4000-8000-000000000001', 'c0040000-0000-4000-8000-000000000011', 'b0040000-0000-4000-8000-000000000001', 'hello', FALSE)
ON CONFLICT DO NOTHING;
COMMIT;

-- T1: pending student cannot register for a course
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000002', true);
DO $$ BEGIN
  INSERT INTO semester_registrations (student_id, course_id, session, semester, status)
  VALUES ('b0040000-0000-4000-8000-000000000002', 'e0040000-0000-4000-8000-000000000002', '2026/2027', 'first', 'registered');
  RAISE EXCEPTION 'T1 FAILED: pending student registered a course';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'T1 PASS pending student blocked from course registration';
END $$;
ROLLBACK;

-- T2: active student can still register (no regression)
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
INSERT INTO semester_registrations (student_id, course_id, session, semester, status)
VALUES ('b0040000-0000-4000-8000-000000000001', 'e0040000-0000-4000-8000-000000000002', '2026/2027', 'first', 'registered');
DO $$ BEGIN RAISE NOTICE 'T2 PASS active student can register'; END $$;
ROLLBACK;

-- T3: direct vote INSERT is denied
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  INSERT INTO election_votes (election_id, candidate_id, voter_id)
  VALUES ('f0040000-0000-4000-8000-000000000001', 'f1040000-0000-4000-8000-000000000001', 'b0040000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'T3 FAILED: direct vote insert allowed';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'T3 PASS direct vote insert denied';
END $$;
ROLLBACK;

-- T4: eligible vote succeeds once, second attempt rejected
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
DO $$
DECLARE r1 JSONB; r2 JSONB;
BEGIN
  r1 := public.cast_election_vote('f0040000-0000-4000-8000-000000000001', 'f1040000-0000-4000-8000-000000000001');
  r2 := public.cast_election_vote('f0040000-0000-4000-8000-000000000001', 'f1040000-0000-4000-8000-000000000001');
  IF (r1->>'success')::BOOLEAN IS NOT TRUE OR r2->>'error' <> 'already_voted' THEN
    RAISE EXCEPTION 'T4 FAILED: % / %', r1, r2;
  END IF;
  RAISE NOTICE 'T4 PASS vote once, double vote rejected';
END $$;
ROLLBACK;

-- T5: pending student, other department, draft election, wrong candidate are all rejected
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000002', true);
  r := public.cast_election_vote('f0040000-0000-4000-8000-000000000001', 'f1040000-0000-4000-8000-000000000001');
  IF r->>'error' <> 'not_eligible' THEN RAISE EXCEPTION 'T5a FAILED pending: %', r; END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000003', true);
  r := public.cast_election_vote('f0040000-0000-4000-8000-000000000001', 'f1040000-0000-4000-8000-000000000001');
  IF r->>'error' <> 'not_eligible' THEN RAISE EXCEPTION 'T5b FAILED other dept: %', r; END IF;

  r := public.cast_election_vote('f0040000-0000-4000-8000-000000000002', 'f1040000-0000-4000-8000-000000000002');
  IF r->>'error' <> 'election_closed' THEN RAISE EXCEPTION 'T5c FAILED draft: %', r; END IF;

  PERFORM set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
  r := public.cast_election_vote('f0040000-0000-4000-8000-000000000001', 'f1040000-0000-4000-8000-000000000002');
  IF r->>'error' <> 'invalid_candidate' THEN RAISE EXCEPTION 'T5d FAILED cross-ballot candidate: %', r; END IF;
  RAISE NOTICE 'T5 PASS ineligible votes rejected (pending, department, draft, candidate)';
END $$;
ROLLBACK;

-- T6: students can no longer list QR codes
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
DO $$ BEGIN
  IF (SELECT count(*) FROM qr_codes) <> 0 THEN RAISE EXCEPTION 'T6 FAILED: student can read qr_codes'; END IF;
  RAISE NOTICE 'T6 PASS qr_codes hidden from students';
END $$;
ROLLBACK;

-- T7: resolve_attendance_code works for registered student only
BEGIN;
SET LOCAL ROLE authenticated;
DO $$ BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
  IF (SELECT count(*) FROM public.resolve_attendance_code('ABCDEF')) <> 1 THEN RAISE EXCEPTION 'T7a FAILED: registered student cannot resolve code'; END IF;
  PERFORM set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000003', true);
  IF (SELECT count(*) FROM public.resolve_attendance_code('ABCDEF')) <> 0 THEN RAISE EXCEPTION 'T7b FAILED: unregistered student resolved code'; END IF;
  RAISE NOTICE 'T7 PASS attendance code resolution scoped to registered students';
END $$;
ROLLBACK;

-- T8: avatar ownership
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000012', true);
DO $$ BEGIN
  INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'profiles/lecturers/v4/c0040000-0000-4000-8000-000000000011.jpg');
  RAISE EXCEPTION 'T8 FAILED: lecturer overwrote another lecturer avatar';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'profiles/lecturers/v4/c0040000-0000-4000-8000-000000000012.jpg');
DO $$ BEGIN RAISE NOTICE 'T8 PASS avatars writable only by owner'; END $$;
ROLLBACK;

-- T9: course material ownership
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000012', true);
DO $$ BEGIN
  INSERT INTO storage.objects (bucket_id, name) VALUES ('course-materials', 'handouts/v4/e0040000-0000-4000-8000-000000000001/x.pdf');
  RAISE EXCEPTION 'T9 FAILED: lecturer wrote handout to a course they do not teach';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
INSERT INTO storage.objects (bucket_id, name) VALUES ('course-materials', 'handouts/v4/e0040000-0000-4000-8000-000000000002/x.pdf');
DO $$ BEGIN RAISE NOTICE 'T9 PASS handouts writable only by the course lecturer'; END $$;
ROLLBACK;

-- T10: chat receiver may mark read but not rewrite the message
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'a0040000-0000-4000-8000-000000000001', true);
UPDATE chat_messages SET is_read = TRUE WHERE id = 'c4a70000-0000-4000-8000-000000000001';
DO $$ BEGIN
  UPDATE chat_messages SET message = 'forged' WHERE id = 'c4a70000-0000-4000-8000-000000000001';
  RAISE EXCEPTION 'T10 FAILED: receiver rewrote message body';
EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'T10 PASS chat body immutable for receiver';
END $$;
ROLLBACK;

-- T11: matric lookup is rate limited per IP (120 / 10 min)
BEGIN;
SET LOCAL ROLE anon;
SELECT set_config('request.headers', '{"cf-connecting-ip":"203.0.113.77"}', true);
DO $$
DECLARE i INT;
BEGIN
  FOR i IN 1..120 LOOP PERFORM * FROM public.lookup_student_by_matric('V4/2026/001'); END LOOP;
  BEGIN
    PERFORM * FROM public.lookup_student_by_matric('V4/2026/001');
    RAISE EXCEPTION 'T11 FAILED: 121st lookup allowed';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'rate_limited%' THEN RAISE; END IF;
  END;
  RAISE NOTICE 'T11 PASS matric lookup rate limited';
END $$;
ROLLBACK;

-- T12: anon still gets the email for a valid matric (login path intact)
BEGIN;
SET LOCAL ROLE anon;
SELECT set_config('request.headers', '{"cf-connecting-ip":"203.0.113.78"}', true);
DO $$ BEGIN
  IF (SELECT email FROM public.lookup_student_by_matric('v4/2026/001')) <> 'v4.active@test.edu' THEN
    RAISE EXCEPTION 'T12 FAILED: matric login lookup broken';
  END IF;
  RAISE NOTICE 'T12 PASS matric login lookup still works';
END $$;
ROLLBACK;

-- Cleanup rate-limit counters created by fixtures runs
DELETE FROM public.rpc_rate_limits WHERE subject LIKE '203.0.113.%';
