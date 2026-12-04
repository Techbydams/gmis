/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0014. Removes the registration engine, approval chains and
-- their data (windows, rules, term registrations, requests). Course
-- registrations in semester_registrations are kept.

BEGIN;

DROP POLICY IF EXISTS "request_documents_read"  ON storage.objects;
DROP POLICY IF EXISTS "request_documents_write" ON storage.objects;
DROP TRIGGER IF EXISTS t_guard_semester_registrations ON public.semester_registrations;

DROP FUNCTION IF EXISTS public.get_degree_progress(UUID);
DROP FUNCTION IF EXISTS public.get_student_ledger(UUID);
DROP FUNCTION IF EXISTS public.can_access_request_document(TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.decide_approval_step(UUID, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.withdraw_approval_request(UUID);
DROP FUNCTION IF EXISTS public.submit_approval_request(TEXT, TEXT, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.verify_course_form(TEXT);
DROP FUNCTION IF EXISTS public.decide_term_registration(UUID, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.save_course_registration(TEXT, TEXT, UUID[], BOOLEAN);
DROP FUNCTION IF EXISTS public.check_course_set(UUID, TEXT, TEXT, UUID[]);
DROP FUNCTION IF EXISTS public.get_registration_context(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.student_passed_course(UUID, UUID);
DROP FUNCTION IF EXISTS public.fee_clearance(UUID, TEXT);
DROP FUNCTION IF EXISTS public.rule_for_student(UUID);
DROP FUNCTION IF EXISTS public.guard_semester_registrations();

DROP TABLE IF EXISTS public.approval_steps;
DROP TABLE IF EXISTS public.approval_requests;
DROP TABLE IF EXISTS public.approval_chains;
DROP TABLE IF EXISTS public.student_term_registrations;
DROP POLICY IF EXISTS adviser_read_students ON public.students;
DROP POLICY IF EXISTS adviser_read_regs ON public.semester_registrations;
DROP FUNCTION IF EXISTS public.is_adviser_of(UUID);
DROP TABLE IF EXISTS public.academic_advisers;
DROP TABLE IF EXISTS public.course_prerequisites;
DROP TABLE IF EXISTS public.registration_rules;
DROP FUNCTION IF EXISTS public.open_window(TEXT, TEXT, TEXT, TEXT);
DROP TABLE IF EXISTS public.academic_windows;
DROP FUNCTION IF EXISTS public.current_student_id();
DROP FUNCTION IF EXISTS public.norm_period(TEXT);
ALTER TABLE public.org_settings DROP COLUMN IF EXISTS enforce_registration_rules;

COMMIT;
