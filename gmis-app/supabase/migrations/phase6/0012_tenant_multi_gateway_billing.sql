/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- ============================================================
-- 0012 — Phase 6b: multi-gateway billing
-- Applies after 0011. Idempotent and additive.
--
--  * Gateways: paystack, flutterwave, stripe (hosted checkout) and
--    bank_transfer (offline: learner uploads proof, admin approves).
--    A school enables any mix; learners choose among enabled ones.
--  * initiate_student_payment(): the chosen gateway must be enabled and, when
--    the gateway lists currencies (public_config.currencies), support the
--    school currency. Legacy schools with no gateway rows keep Paystack.
--  * student_payments: status 'under_review' + proof/review columns,
--    checkout_ref (hosted-checkout session id, written by the server only).
--  * submit_bank_transfer_proof() (owner) / review_bank_transfer() (admin).
--  * Private bucket payment-proofs: {student_id}/{payment_id}/{file}.
--  * Clients still only SELECT student_payments. Card gateways are marked
--    paid only by the verify-payment Edge Function.
-- ============================================================

BEGIN;

-- ── Allowed values ──────────────────────────────────────────
ALTER TABLE public.payment_gateways DROP CONSTRAINT IF EXISTS payment_gateways_gateway_check;
ALTER TABLE public.payment_gateways ADD CONSTRAINT payment_gateways_gateway_check
  CHECK (gateway IN ('paystack','flutterwave','stripe','bank_transfer','remita','interswitch','squad','custom'));

ALTER TABLE public.student_payments DROP CONSTRAINT IF EXISTS student_payments_gateway_check;
ALTER TABLE public.student_payments ADD CONSTRAINT student_payments_gateway_check
  CHECK (gateway IN ('paystack','flutterwave','stripe','bank_transfer','remita','interswitch','squad','custom')) NOT VALID;

ALTER TABLE public.student_payments DROP CONSTRAINT IF EXISTS student_payments_status_check;
ALTER TABLE public.student_payments ADD CONSTRAINT student_payments_status_check
  CHECK (status IN ('pending','under_review','success','failed','refunded'));

ALTER TABLE public.student_payments
  ADD COLUMN IF NOT EXISTS checkout_ref  VARCHAR(255),
  ADD COLUMN IF NOT EXISTS proof_path    TEXT,
  ADD COLUMN IF NOT EXISTS payer_note    VARCHAR(500),
  ADD COLUMN IF NOT EXISTS reviewed_by   UUID,
  ADD COLUMN IF NOT EXISTS reviewed_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_note   VARCHAR(500);

CREATE INDEX IF NOT EXISTS idx_student_payments_review
  ON public.student_payments(status) WHERE status = 'under_review';

ALTER TABLE public.payment_verification_logs DROP CONSTRAINT IF EXISTS payment_verification_logs_caller_kind_check;
ALTER TABLE public.payment_verification_logs ADD CONSTRAINT payment_verification_logs_caller_kind_check
  CHECK (caller_kind IN ('jwt','webhook','admin'));

-- ── Payment owner helper ────────────────────────────────────
-- The learner themself, or a verified guardian allowed to pay.
CREATE OR REPLACE FUNCTION public.can_pay_for_student(p_student_id UUID)
  RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND s.supabase_uid = auth.uid())
    OR public.is_ward_student_with(p_student_id, 'payments')
  );
$$;
REVOKE ALL ON FUNCTION public.can_pay_for_student(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_pay_for_student(UUID) TO authenticated, service_role;

-- ── initiate_student_payment: enabled-gateway + currency check ──
CREATE OR REPLACE FUNCTION public.initiate_student_payment(
  p_student_id       UUID,
  p_fee_structure_id UUID,
  p_gateway          TEXT DEFAULT 'paystack'
)
  RETURNS JSONB
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid      UUID := auth.uid();
  v_fee      RECORD;
  v_ref      TEXT;
  v_id       UUID;
  v_gw       TEXT := lower(trim(COALESCE(p_gateway, 'paystack')));
  v_currency CHAR(3);
  v_row      RECORD;
  v_any_rows BOOLEAN;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.can_pay_for_student(p_student_id) OR public.is_active_admin()) THEN
    RAISE EXCEPTION 'Unauthorized payment initiation for target student' USING ERRCODE = '42501';
  END IF;
  PERFORM public.enforce_rate_limit('initiate_payment', v_uid::TEXT, 30, 3600);

  SELECT f.id, f.fee_type_id, f.amount, f.session, f.semester INTO v_fee
  FROM public.fee_structure f
  WHERE f.id = p_fee_structure_id AND f.is_active = TRUE;
  IF v_fee.id IS NULL OR v_fee.amount IS NULL OR v_fee.amount <= 0 THEN
    RAISE EXCEPTION 'Active positive fee item not found' USING ERRCODE = 'P0002';
  END IF;

  SELECT COALESCE(NULLIF(upper(trim(o.currency_code)), ''), 'NGN')::CHAR(3) INTO v_currency
  FROM public.org_settings o LIMIT 1;
  v_currency := COALESCE(v_currency, 'NGN');

  -- Gateway must be enabled. Legacy schools (no gateway rows at all) keep Paystack.
  SELECT EXISTS (SELECT 1 FROM public.payment_gateways) INTO v_any_rows;
  SELECT g.gateway, g.is_enabled, g.credentials INTO v_row FROM public.payment_gateways g WHERE g.gateway = v_gw;
  IF v_row.gateway IS NULL THEN
    IF v_any_rows OR v_gw <> 'paystack' THEN
      RAISE EXCEPTION 'gateway_unavailable: % is not enabled for this school', v_gw USING ERRCODE = '22023';
    END IF;
  ELSIF NOT v_row.is_enabled THEN
    RAISE EXCEPTION 'gateway_unavailable: % is not enabled for this school', v_gw USING ERRCODE = '22023';
  ELSIF jsonb_typeof(v_row.credentials->'currencies') = 'array'
        AND jsonb_array_length(v_row.credentials->'currencies') > 0
        AND NOT (v_row.credentials->'currencies') ? v_currency::TEXT THEN
    RAISE EXCEPTION 'gateway_unavailable: % does not accept %', v_gw, v_currency USING ERRCODE = '22023';
  END IF;

  v_ref := 'GMIS-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''));

  INSERT INTO public.student_payments (
    student_id, fee_type_id, fee_structure_id, amount,
    reference, status, session, semester, gateway, currency_code
  ) VALUES (
    p_student_id, v_fee.fee_type_id, v_fee.id, v_fee.amount,
    v_ref, 'pending', v_fee.session, v_fee.semester, v_gw, v_currency
  ) RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id', v_id, 'reference', v_ref, 'amount', v_fee.amount,
    'currency_code', v_currency, 'gateway', v_gw, 'status', 'pending'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) TO authenticated, service_role;

-- ── Bank transfer: proof upload + admin review ──────────────
CREATE OR REPLACE FUNCTION public.submit_bank_transfer_proof(p_payment_id UUID, p_proof_path TEXT, p_note TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_p RECORD;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT id, student_id, status, gateway INTO v_p FROM public.student_payments WHERE id = p_payment_id FOR UPDATE;
  IF v_p.id IS NULL OR NOT public.can_pay_for_student(v_p.student_id) THEN
    RAISE EXCEPTION 'Payment not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_p.gateway <> 'bank_transfer' THEN
    RAISE EXCEPTION 'Only bank transfer payments take a proof of payment' USING ERRCODE = '22023';
  END IF;
  IF v_p.status NOT IN ('pending','under_review') THEN
    RAISE EXCEPTION 'This payment is already %', v_p.status USING ERRCODE = '22023';
  END IF;
  IF p_proof_path IS NULL OR p_proof_path NOT LIKE v_p.student_id::TEXT || '/' || v_p.id::TEXT || '/%' THEN
    RAISE EXCEPTION 'Proof must be uploaded to this payment''s folder' USING ERRCODE = '22023';
  END IF;
  IF to_regclass('storage.objects') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'payment-proofs' AND o.name = p_proof_path
  ) THEN
    RAISE EXCEPTION 'Proof file not found' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.student_payments
  SET status = 'under_review', proof_path = p_proof_path,
      payer_note = NULLIF(left(trim(COALESCE(p_note, '')), 500), ''),
      reviewed_by = NULL, reviewed_at = NULL, review_note = NULL
  WHERE id = v_p.id;
  RETURN jsonb_build_object('id', v_p.id, 'status', 'under_review');
END $$;
REVOKE ALL ON FUNCTION public.submit_bank_transfer_proof(UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_bank_transfer_proof(UUID, TEXT, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.review_bank_transfer(p_payment_id UUID, p_approve BOOLEAN, p_note TEXT DEFAULT NULL)
  RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_p      RECORD;
  v_status TEXT := CASE WHEN p_approve THEN 'success' ELSE 'failed' END;
BEGIN
  IF NOT public.is_active_admin() THEN
    RAISE EXCEPTION 'Only active institution admins may review transfers' USING ERRCODE = '42501';
  END IF;
  IF NOT p_approve AND length(trim(COALESCE(p_note, ''))) = 0 THEN
    RAISE EXCEPTION 'Give a reason when rejecting a transfer' USING ERRCODE = '22023';
  END IF;
  SELECT id, reference, amount, currency_code, status, gateway INTO v_p
  FROM public.student_payments WHERE id = p_payment_id FOR UPDATE;
  IF v_p.id IS NULL OR v_p.gateway <> 'bank_transfer' THEN
    RAISE EXCEPTION 'Bank transfer payment not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_p.status <> 'under_review' THEN
    RAISE EXCEPTION 'Only transfers under review can be decided (this one is %)', v_p.status USING ERRCODE = '22023';
  END IF;

  UPDATE public.student_payments
  SET status = v_status,
      paid_at = CASE WHEN p_approve THEN NOW() ELSE paid_at END,
      verified_at = CASE WHEN p_approve THEN NOW() ELSE verified_at END,
      reviewed_by = auth.uid(), reviewed_at = NOW(),
      review_note = NULLIF(left(trim(COALESCE(p_note, '')), 500), '')
  WHERE id = v_p.id;

  INSERT INTO public.payment_verification_logs (payment_id, reference, gateway, gateway_status, currency_code, caller_kind, outcome, detail)
  VALUES (v_p.id, v_p.reference, 'bank_transfer', v_status, v_p.currency_code, 'admin',
          CASE WHEN p_approve THEN 'verified' ELSE 'rejected' END,
          left('Reviewed by admin ' || auth.uid()::TEXT || COALESCE(': ' || p_note, ''), 500));
  RETURN jsonb_build_object('id', v_p.id, 'status', v_status);
END $$;
REVOKE ALL ON FUNCTION public.review_bank_transfer(UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_bank_transfer(UUID, BOOLEAN, TEXT) TO authenticated, service_role;

-- ── Private proof bucket: {student_id}/{payment_id}/{file} ──
CREATE OR REPLACE FUNCTION public.can_access_payment_proof(p_name TEXT, p_write BOOLEAN)
  RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = public, pg_catalog
AS $$
DECLARE
  v_parts TEXT[] := string_to_array(COALESCE(p_name, ''), '/');
  v_sid   UUID;
  v_pid   UUID;
  v_p     RECORD;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(array_length(v_parts, 1), 0) <> 3 THEN RETURN FALSE; END IF;
  BEGIN v_sid := v_parts[1]::UUID; v_pid := v_parts[2]::UUID; EXCEPTION WHEN OTHERS THEN RETURN FALSE; END;
  SELECT id, student_id, status, gateway INTO v_p FROM public.student_payments WHERE id = v_pid AND student_id = v_sid;
  IF v_p.id IS NULL OR v_p.gateway <> 'bank_transfer' THEN RETURN FALSE; END IF;
  IF NOT p_write AND public.is_active_admin() THEN RETURN TRUE; END IF;
  IF NOT public.can_pay_for_student(v_sid) THEN RETURN FALSE; END IF;
  RETURN NOT p_write OR v_p.status IN ('pending','under_review');
END $$;
REVOKE ALL ON FUNCTION public.can_access_payment_proof(TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_payment_proof(TEXT, BOOLEAN) TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    VALUES ('payment-proofs', 'payment-proofs', FALSE, 5242880,
            ARRAY['application/pdf','image/jpeg','image/png','image/webp'])
    ON CONFLICT (id) DO NOTHING;
    DROP POLICY IF EXISTS "payment_proofs_read"   ON storage.objects;
    DROP POLICY IF EXISTS "payment_proofs_write"  ON storage.objects;
    DROP POLICY IF EXISTS "payment_proofs_delete" ON storage.objects;
    CREATE POLICY "payment_proofs_read" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'payment-proofs' AND public.can_access_payment_proof(name, FALSE));
    CREATE POLICY "payment_proofs_write" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'payment-proofs' AND public.can_access_payment_proof(name, TRUE));
    CREATE POLICY "payment_proofs_delete" ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'payment-proofs' AND public.can_access_payment_proof(name, TRUE));
  END IF;
END $$;

COMMIT;
