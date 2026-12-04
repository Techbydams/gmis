/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */

-- Rollback for 0012 (multi-gateway billing). Keeps payment rows and their
-- new columns (data is never dropped); restores the 0010-era function and
-- the old checks as NOT VALID so existing stripe/bank_transfer rows survive.

BEGIN;

DROP POLICY IF EXISTS "payment_proofs_read"   ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_write"  ON storage.objects;
DROP POLICY IF EXISTS "payment_proofs_delete" ON storage.objects;
DROP FUNCTION IF EXISTS public.can_access_payment_proof(TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.review_bank_transfer(UUID, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.submit_bank_transfer_proof(UUID, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.initiate_student_payment(
  p_student_id UUID, p_fee_structure_id UUID, p_gateway TEXT DEFAULT 'paystack'
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_catalog
AS $$
DECLARE
  v_uid UUID := auth.uid(); v_fee RECORD; v_ref TEXT; v_id UUID;
  v_gw TEXT := lower(trim(COALESCE(p_gateway, 'paystack'))); v_currency CHAR(3);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF NOT (
    EXISTS (SELECT 1 FROM public.students s WHERE s.id = p_student_id AND (s.supabase_uid = v_uid OR public.is_ward_student_with(s.id, 'payments')))
    OR EXISTS (SELECT 1 FROM public.admin_users a WHERE a.supabase_uid = v_uid AND a.is_active = TRUE)
  ) THEN
    RAISE EXCEPTION 'Unauthorized payment initiation for target student' USING ERRCODE = '42501';
  END IF;
  SELECT f.id, f.fee_type_id, f.amount, f.session, f.semester INTO v_fee
  FROM public.fee_structure f WHERE f.id = p_fee_structure_id AND f.is_active = TRUE;
  IF v_fee.id IS NULL OR v_fee.amount IS NULL OR v_fee.amount <= 0 THEN
    RAISE EXCEPTION 'Active positive fee item not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT COALESCE(NULLIF(upper(trim(o.currency_code)), ''), 'NGN')::CHAR(3) INTO v_currency FROM public.org_settings o LIMIT 1;
  v_currency := COALESCE(v_currency, 'NGN');
  v_ref := 'GMIS-' || UPPER(REPLACE(gen_random_uuid()::TEXT, '-', ''));
  INSERT INTO public.student_payments (student_id, fee_type_id, fee_structure_id, amount, reference, status, session, semester, gateway, currency_code)
  VALUES (p_student_id, v_fee.fee_type_id, v_fee.id, v_fee.amount, v_ref, 'pending', v_fee.session, v_fee.semester, v_gw, v_currency)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id, 'reference', v_ref, 'amount', v_fee.amount, 'currency_code', v_currency, 'gateway', v_gw, 'status', 'pending');
END;
$$;
REVOKE ALL ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.initiate_student_payment(UUID, UUID, TEXT) TO authenticated, service_role;
DROP FUNCTION IF EXISTS public.can_pay_for_student(UUID);

ALTER TABLE public.payment_verification_logs DROP CONSTRAINT IF EXISTS payment_verification_logs_caller_kind_check;
ALTER TABLE public.payment_verification_logs ADD CONSTRAINT payment_verification_logs_caller_kind_check
  CHECK (caller_kind IN ('jwt','webhook')) NOT VALID;
ALTER TABLE public.student_payments DROP CONSTRAINT IF EXISTS student_payments_status_check;
ALTER TABLE public.student_payments ADD CONSTRAINT student_payments_status_check
  CHECK (status IN ('pending','success','failed','refunded')) NOT VALID;
ALTER TABLE public.student_payments DROP CONSTRAINT IF EXISTS student_payments_gateway_check;
ALTER TABLE public.student_payments ADD CONSTRAINT student_payments_gateway_check
  CHECK (gateway IN ('paystack','flutterwave','remita','interswitch','squad','custom')) NOT VALID;
ALTER TABLE public.payment_gateways DROP CONSTRAINT IF EXISTS payment_gateways_gateway_check;
ALTER TABLE public.payment_gateways ADD CONSTRAINT payment_gateways_gateway_check
  CHECK (gateway IN ('paystack','flutterwave','remita','interswitch','squad','custom')) NOT VALID;
DROP INDEX IF EXISTS public.idx_student_payments_review;

COMMIT;
