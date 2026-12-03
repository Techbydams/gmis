-- GMIS 0005 — platform hardening verification (run on platform staging after 0001 + 0002 + 0005)
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO storage.buckets (id, name, public) VALUES ('org-documents', 'org-documents', TRUE) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage.objects (bucket_id, name) VALUES ('org-documents', 'v5-test/registration.pdf');
COMMIT;

-- T1: anonymous caller cannot list registration documents
BEGIN;
SET LOCAL ROLE anon;
DO $$ BEGIN
  IF (SELECT count(*) FROM storage.objects WHERE bucket_id = 'org-documents') <> 0 THEN
    RAISE EXCEPTION 'T1 FAILED: anon can list org-documents';
  END IF;
  RAISE NOTICE 'T1 PASS org-documents not listable by anon';
END $$;
ROLLBACK;

-- T2: applicants can still upload (INSERT-only)
BEGIN;
SET LOCAL ROLE anon;
INSERT INTO storage.objects (bucket_id, name) VALUES ('org-documents', 'v5-test/new-upload.pdf');
DO $$ BEGIN RAISE NOTICE 'T2 PASS anon upload still allowed'; END $$;
ROLLBACK;

DELETE FROM storage.objects WHERE bucket_id = 'org-documents' AND name LIKE 'v5-test/%';
