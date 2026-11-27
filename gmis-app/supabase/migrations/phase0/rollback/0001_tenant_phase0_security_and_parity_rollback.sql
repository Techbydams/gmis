-- ============================================================
-- ROLLBACK — 0001_tenant_phase0_security_and_parity.sql
-- Reverses Phase 0 policy & RPC additions safely without dropping
-- existing user/academic records.
--
-- DATA PRESERVATION: all student, lecturer, payment, attendance and
-- academic rows (and their columns) are retained. New columns
-- (fee_structure_id, verified_at, gateway, currency_code,
-- gateway_payload_hash, disabled_modules, is_published) are intentionally
-- NOT dropped — dropping them would destroy payment/feature history.
-- The payment_verification_logs ledger and payment_gateway_secrets table
-- are also retained with all data.
--
-- WARNING: this restores the pre-Phase-0, LESS SECURE policy set (e.g.
-- lecturers regain broad student access). It is a reversal mechanism only.
-- After a rollback, reapply the canonical tenant-setup.sql to restore the
-- hardened baseline before allowing users back in. Never use in production
-- without explicit approval.
-- ============================================================

BEGIN;

DROP FUNCTION IF EXISTS public.save_payment_gateway_config(TEXT, BOOLEAN, BOOLEAN, BOOLEAN, JSONB, JSONB);
DROP FUNCTION IF EXISTS public.initiate_student_payment(UUID, UUID, TEXT);
DROP FUNCTION IF EXISTS public.record_qr_attendance(UUID, UUID, DATE, TEXT);
DROP FUNCTION IF EXISTS public.claim_institution_account(TEXT);

DROP VIEW IF EXISTS public.payment_gateways_public;
DROP VIEW IF EXISTS public.org_settings_public;

DROP TRIGGER IF EXISTS trg_guard_admin_self_update ON public.admin_users;
DROP FUNCTION IF EXISTS public.guard_admin_self_update();

DROP TRIGGER IF EXISTS trg_guard_student_self_update ON public.students;
DROP FUNCTION IF EXISTS public.guard_student_self_update();

DROP TRIGGER IF EXISTS trg_guard_lecturer_self_update ON public.lecturers;
DROP FUNCTION IF EXISTS public.guard_lecturer_self_update();

DROP TRIGGER IF EXISTS trg_guard_course_lecturer_update ON public.courses;
DROP FUNCTION IF EXISTS public.guard_course_lecturer_update();

DROP TRIGGER IF EXISTS trg_guard_notification_read_only_update ON public.notifications;
DROP FUNCTION IF EXISTS public.guard_notification_read_only_update();

DROP TRIGGER IF EXISTS compute_results_score ON public.results;
DROP FUNCTION IF EXISTS public.compute_result_total_score();

-- Restore pre-Phase 0 policy names where needed (preserve secret isolation on payment_gateway_secrets/logs)
DROP POLICY IF EXISTS parent_read_own_wards                 ON public.students;
DROP POLICY IF EXISTS lecturer_read_enrolled_students       ON public.students;
DROP POLICY IF EXISTS student_update_own_profile            ON public.students;
DROP POLICY IF EXISTS admin_all_students                    ON public.students;
CREATE POLICY admin_all_students ON public.students FOR ALL
  USING (
    EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = auth.uid() AND a.is_active = TRUE)
    OR EXISTS (SELECT 1 FROM public.lecturers l WHERE l.supabase_uid = auth.uid() AND l.is_active = TRUE)
  );

DROP POLICY IF EXISTS super_admin_insert_admins ON public.admin_users;
DROP POLICY IF EXISTS admin_read_org_settings   ON public.org_settings;
CREATE POLICY auth_read_org_settings ON public.org_settings FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS lecturer_update_own_profile          ON public.lecturers;
DROP POLICY IF EXISTS lecturer_lock_own_course             ON public.courses;
DROP POLICY IF EXISTS public_read_faculties                ON public.faculties;
DROP POLICY IF EXISTS public_read_active_depts             ON public.departments;
DROP POLICY IF EXISTS admin_read_all_depts                 ON public.departments;
DROP POLICY IF EXISTS auth_read_news                       ON public.news;
DROP POLICY IF EXISTS auth_read_announcements              ON public.announcements;
DROP POLICY IF EXISTS auth_read_fee_structure              ON public.fee_structure;
DROP POLICY IF EXISTS auth_read_candidates                 ON public.election_candidates;
DROP POLICY IF EXISTS student_mark_own_notifications_read  ON public.notifications;
DROP POLICY IF EXISTS admin_manage_notifications           ON public.notifications;
DROP POLICY IF EXISTS lecturer_manage_course_edit_requests ON public.course_edit_requests;
DROP POLICY IF EXISTS admin_manage_edit_requests           ON public.course_edit_requests;
DROP POLICY IF EXISTS student_manage_own_edit_requests     ON public.course_edit_requests;
DROP POLICY IF EXISTS student_update_own_post              ON public.social_posts;
DROP POLICY IF EXISTS admin_manage_announcements           ON public.announcements;
DROP POLICY IF EXISTS admin_manage_exam_timetable          ON public.exam_timetable;
DROP POLICY IF EXISTS admin_manage_academic_sessions       ON public.academic_sessions;
DROP POLICY IF EXISTS admin_manage_semesters               ON public.semesters;
DROP POLICY IF EXISTS admin_manage_course_departments      ON public.course_departments;
DROP POLICY IF EXISTS admin_manage_grading_system          ON public.grading_system;
DROP POLICY IF EXISTS admin_write_fee_types                ON public.fee_types;
DROP POLICY IF EXISTS admin_manage_candidates              ON public.election_candidates;
DROP POLICY IF EXISTS admin_manage_votes                   ON public.election_votes;
DROP POLICY IF EXISTS student_cast_vote                    ON public.election_votes;
DROP POLICY IF EXISTS student_read_own_vote                ON public.election_votes;
DROP POLICY IF EXISTS admin_manage_social_posts            ON public.social_posts;
DROP POLICY IF EXISTS admin_manage_post_comments           ON public.post_comments;
DROP POLICY IF EXISTS auth_read_calendar                   ON public.academic_calendar;
DROP POLICY IF EXISTS admin_manage_academic_calendar       ON public.academic_calendar;

DROP POLICY IF EXISTS parent_read_own_ward_published_results ON public.results;
DROP POLICY IF EXISTS parent_read_own_ward_attendance        ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_read_course_attendance        ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_insert_course_attendance      ON public.attendance_records;
DROP POLICY IF EXISTS lecturer_update_course_attendance      ON public.attendance_records;
DROP POLICY IF EXISTS student_read_own_payments              ON public.student_payments;
DROP POLICY IF EXISTS parent_read_own_ward_payments          ON public.student_payments;

-- RLS-safe boolean helpers (is_own_student, is_ward_student,
-- lecturer_teaches_student, student_sees_lecturer,
-- student_enrolled_in_course) are intentionally RETAINED: several restored
-- policies reference them, and they are strictly less permissive than the
-- original recursive subqueries. Dropping them would break dependencies.

DELETE FROM public.schema_migrations WHERE version = '0001_tenant_phase0_security_and_parity';

COMMIT;
