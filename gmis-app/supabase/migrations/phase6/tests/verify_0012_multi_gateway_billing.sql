-- GMIS 0012 verification (staging tenant after 0001 … 0012)
-- AC-6.3 multi-gateway billing: enabled-gateway rule, currency rule,
-- bank-transfer proof → admin review, no client writes, proof bucket isolation.
\set ON_ERROR_STOP on

BEGIN;
INSERT INTO auth.users (id, email, email_confirmed_at, created_at) VALUES
  ('a0120000-0000-4000-8000-000000000001', 'v12.admin@test.edu', NOW(), NOW()),
  ('a0120000-0000-4000-8000-000000000002', 'v12.pupil@test.edu', NOW(), NOW()),
  ('a0120000-0000-4000-8000-000000000003', 'v12.other@test.edu', NOW(), NOW())
ON CONFLICT (id) DO NOTHING;
INSERT INTO admin_users (id, supabase_uid, email, full_name, role, is_active) VALUES
  ('aa120000-0000-4000-8000-000000000001', 'a0120000-0000-4000-8000-000000000001', 'v12.admin@test.edu', 'V12 Admin', 'super_admin', TRUE) ON CONFLICT DO NOTHING;
INSERT INTO students (id, admission_number, email, first_name, last_name, status, email_verified, supabase_uid) VALUES
  ('bb120000-0000-4000-8000-000000000001', 'V12-001', 'v12.pupil@test.edu', 'Pay', 'Er', 'active', TRUE, 'a0120000-0000-4000-8000-000000000002'),
  ('bb120000-0000-4000-8000-000000000002', 'V12-002', 'v12.other@test.edu', 'Oth', 'Er', 'active', TRUE, 'a0120000-0000-4000-8000-000000000003')
ON CONFLICT DO NOTHING;
INSERT INTO fee_types (id, name) VALUES ('fe120000-0000-4000-8000-000000000001', 'V12 Tuition') ON CONFLICT DO NOTHING;
INSERT INTO fee_structure (id, fee_type_id, name, amount, session, is_active) VALUES
  ('f5120000-0000-4000-8000-000000000001', 'fe120000-0000-4000-8000-000000000001', 'V12 Tuition', 1500.00, 'V12', TRUE) ON CONFLICT DO NOTHING;
DELETE FROM payment_verification_logs WHERE reference IN (SELECT reference FROM student_payments WHERE student_id IN ('bb120000-0000-4000-8000-000000000001','bb120000-0000-4000-8000-000000000002'));
DELETE FROM student_payments WHERE student_id IN ('bb120000-0000-4000-8000-000000000001','bb120000-0000-4000-8000-000000000002');
DELETE FROM storage.objects WHERE bucket_id = 'payment-proofs' AND name LIKE 'bb120000-%';
DELETE FROM rpc_rate_limits WHERE subject IN ('a0120000-0000-4000-8000-000000000002','a0120000-0000-4000-8000-000000000003');
-- gateways for this test: stripe on (any currency), flutterwave on but USD only, bank transfer on, paystack off
DELETE FROM payment_gateways WHERE gateway IN ('stripe','flutterwave','bank_transfer','paystack');
INSERT INTO payment_gateways (gateway, is_enabled, credentials) VALUES
  ('stripe', TRUE, '{}'), ('flutterwave', TRUE, '{"currencies":["ZZZ"]}'),
  ('bank_transfer', TRUE, '{"instructions":"Pay into the school account"}'), ('paystack', FALSE, '{}');
COMMIT;

-- ── T1 enabled-gateway + currency rules ─────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0120000-0000-4000-8000-000000000002', true);
  r := public.initiate_student_payment('bb120000-0000-4000-8000-000000000001', 'f5120000-0000-4000-8000-000000000001', 'stripe');
  IF r->>'gateway' <> 'stripe' OR (r->>'amount')::NUMERIC <> 1500 THEN RAISE EXCEPTION 'T1 FAILED stripe init %', r; END IF;
  BEGIN PERFORM public.initiate_student_payment('bb120000-0000-4000-8000-000000000001', 'f5120000-0000-4000-8000-000000000001', 'paystack');
        RAISE EXCEPTION 'T1 FAILED disabled gateway accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.initiate_student_payment('bb120000-0000-4000-8000-000000000001', 'f5120000-0000-4000-8000-000000000001', 'flutterwave');
        RAISE EXCEPTION 'T1 FAILED unsupported currency accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.initiate_student_payment('bb120000-0000-4000-8000-000000000001', 'f5120000-0000-4000-8000-000000000001', 'remita');
        RAISE EXCEPTION 'T1 FAILED unconfigured gateway accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- another learner cannot pay "for" this one
  PERFORM set_config('request.jwt.claim.sub', 'a0120000-0000-4000-8000-000000000003', true);
  BEGIN PERFORM public.initiate_student_payment('bb120000-0000-4000-8000-000000000001', 'f5120000-0000-4000-8000-000000000001', 'stripe');
        RAISE EXCEPTION 'T1 FAILED foreign learner initiated';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  -- clients never write payments directly
  BEGIN UPDATE public.student_payments SET status = 'success' WHERE student_id = 'bb120000-0000-4000-8000-000000000001';
        RAISE EXCEPTION 'T1 FAILED client updated a payment';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
COMMIT;

-- ── T2 bank transfer: proof → review ────────────────────────
BEGIN;
SET LOCAL ROLE authenticated;
DO $$
DECLARE r JSONB; v_pid UUID; v_path TEXT; n INT;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', 'a0120000-0000-4000-8000-000000000002', true);
  r := public.initiate_student_payment('bb120000-0000-4000-8000-000000000001', 'f5120000-0000-4000-8000-000000000001', 'bank_transfer');
  v_pid := (r->>'id')::UUID;
  v_path := 'bb120000-0000-4000-8000-000000000001/' || v_pid || '/receipt.pdf';
  PERFORM set_config('gmis.v12_pid', v_pid::TEXT, false);

  IF NOT public.can_access_payment_proof(v_path, TRUE) THEN RAISE EXCEPTION 'T2 FAILED owner cannot upload proof'; END IF;
  IF public.can_access_payment_proof('bb120000-0000-4000-8000-000000000002/' || v_pid || '/x.pdf', TRUE) THEN
    RAISE EXCEPTION 'T2 FAILED proof path for another learner accepted'; END IF;
  INSERT INTO storage.objects (bucket_id, name) VALUES ('payment-proofs', v_path);

  BEGIN PERFORM public.submit_bank_transfer_proof(v_pid, 'elsewhere/' || v_pid || '/r.pdf', NULL);
        RAISE EXCEPTION 'T2 FAILED proof outside folder accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.submit_bank_transfer_proof(v_pid, v_path, 'Paid at branch');
  IF r->>'status' <> 'under_review' THEN RAISE EXCEPTION 'T2 FAILED submit %', r; END IF;
  BEGIN PERFORM public.review_bank_transfer(v_pid, TRUE, NULL);
        RAISE EXCEPTION 'T2 FAILED learner approved own transfer';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0120000-0000-4000-8000-000000000003', true);
  IF public.can_access_payment_proof(v_path, FALSE) THEN RAISE EXCEPTION 'T2 FAILED other learner reads proof'; END IF;
  SELECT count(*) INTO n FROM public.student_payments WHERE id = v_pid;
  IF n <> 0 THEN RAISE EXCEPTION 'T2 FAILED other learner sees the payment'; END IF;
  BEGIN PERFORM public.submit_bank_transfer_proof(v_pid, v_path, NULL);
        RAISE EXCEPTION 'T2 FAILED other learner submitted proof';
  EXCEPTION WHEN no_data_found THEN NULL; END;

  PERFORM set_config('request.jwt.claim.sub', 'a0120000-0000-4000-8000-000000000001', true);
  IF NOT public.can_access_payment_proof(v_path, FALSE) THEN RAISE EXCEPTION 'T2 FAILED admin cannot read proof'; END IF;
  BEGIN PERFORM public.review_bank_transfer(v_pid, FALSE, '');
        RAISE EXCEPTION 'T2 FAILED rejection without reason';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  r := public.review_bank_transfer(v_pid, TRUE, 'Matched bank statement');
  IF r->>'status' <> 'success' THEN RAISE EXCEPTION 'T2 FAILED approve %', r; END IF;
  BEGIN PERFORM public.review_bank_transfer(v_pid, FALSE, 'again');
        RAISE EXCEPTION 'T2 FAILED decided twice';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $$;
COMMIT;

DO $$
DECLARE n INT; v_pid UUID := current_setting('gmis.v12_pid')::UUID;
BEGIN
  SELECT count(*) INTO n FROM payment_verification_logs WHERE payment_id = v_pid AND caller_kind = 'admin' AND outcome = 'verified';
  IF n <> 1 THEN RAISE EXCEPTION 'T2 FAILED audit rows = %', n; END IF;
  SELECT count(*) INTO n FROM student_payments WHERE id = v_pid AND status = 'success' AND paid_at IS NOT NULL AND reviewed_by IS NOT NULL;
  IF n <> 1 THEN RAISE EXCEPTION 'T2 FAILED payment not finalised'; END IF;
  -- T3 privileges
  IF has_function_privilege('anon', 'public.initiate_student_payment(uuid,uuid,text)', 'execute') THEN RAISE EXCEPTION 'T3 FAILED anon can initiate'; END IF;
  IF has_function_privilege('anon', 'public.review_bank_transfer(uuid,boolean,text)', 'execute') THEN RAISE EXCEPTION 'T3 FAILED anon can review'; END IF;
  IF has_table_privilege('authenticated', 'public.payment_gateway_secrets', 'select') THEN RAISE EXCEPTION 'T3 FAILED secrets readable'; END IF;
  RAISE NOTICE 'verify_0012: ALL PASS';
END $$;

-- cleanup gateway rows this test created
DELETE FROM payment_gateways WHERE gateway IN ('stripe','flutterwave','bank_transfer','paystack') AND credentials->>'has_secret' IS NULL;
