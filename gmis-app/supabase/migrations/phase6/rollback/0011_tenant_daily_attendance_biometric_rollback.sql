-- GMIS 0011 rollback. DELETES daily attendance rows (course_id IS NULL) and all biometric data.
BEGIN;
DROP FUNCTION IF EXISTS public.ingest_biometric_event(UUID, TEXT, TIMESTAMPTZ);
DROP FUNCTION IF EXISTS public.register_biometric_device(TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.mark_daily_attendance(UUID, DATE, JSONB);
DROP FUNCTION IF EXISTS public.notify_ward_guardians(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.school_local_now();
DROP TABLE IF EXISTS public.biometric_attendance_logs;
DROP TABLE IF EXISTS public.biometric_enrollments;
DROP TABLE IF EXISTS public.biometric_device_secrets;
DROP TABLE IF EXISTS public.biometric_devices;
DROP POLICY IF EXISTS teacher_read_section_daily_attendance ON public.attendance_records;
DELETE FROM public.attendance_records WHERE course_id IS NULL;
DROP INDEX IF EXISTS public.attendance_daily_one_per_day;
DROP INDEX IF EXISTS public.attendance_daily_section_idx;
ALTER TABLE public.attendance_records
  DROP CONSTRAINT IF EXISTS attendance_session_needs_course,
  DROP CONSTRAINT IF EXISTS attendance_source_check,
  DROP CONSTRAINT IF EXISTS attendance_scope_check,
  DROP COLUMN IF EXISTS biometric_device_id,
  DROP COLUMN IF EXISTS marked_by,
  DROP COLUMN IF EXISTS checked_out_at,
  DROP COLUMN IF EXISTS checked_in_at,
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS class_section_id,
  DROP COLUMN IF EXISTS attendance_scope;
ALTER TABLE public.attendance_records ALTER COLUMN course_id SET NOT NULL;
ALTER TABLE public.org_settings DROP COLUMN IF EXISTS daily_attendance_cutoff;
COMMIT;
