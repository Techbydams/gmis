# GMIS Global Expansion Security Review (`GMIS_SECURITY_REVIEW.md`) — v2.1

**Date:** 2026-11-25 (Refined Security Review v2.1 — Cross-Document Aligned)  
**Core Mandate:** Do **not** weaken existing RLS policies to make features work. Fix broken flows using hardened `SECURITY DEFINER` RPCs, Edge Functions, a Dedicated Provisioning Worker, Vault secrets, and strictly scoped least-privilege policies.

---

## 1. Phase 0 Prioritized Security Remediation Matrix

### 1.1 Parent RLS Isolation
- **Current Defect:** `tenant-setup.sql` enables RLS on `students`, `results`, `attendance_records`, and `student_payments` with **zero policies** allowing `parent_supabase_uid = auth.uid()` access. `parent/payments.tsx` queries columns (`payment_reference`, `fee_structure`) that mismatch `tenant-setup.sql`. `parent/results.tsx`, `payments.tsx`, and `attendance.tsx` pass no-op `onLogout={async () => {}}`.
- **Non-Weakening Remediation:**
  - Phase 0: Add explicit `FOR SELECT` policies checking `students.parent_supabase_uid = auth.uid()` on `students`, `results` (`AND published = TRUE`), `attendance_records`, and `student_payments` (never direct `INSERT`/`UPDATE`/`DELETE`).
  - Phase 5: Migrate policy predicate cleanly to `student_guardians` join verifying `guardian.supabase_uid = auth.uid()` AND per-resource boolean flags (`can_view_academics`, `can_view_attendance`, `can_view_fees`).

### 1.2 Lecturer Access Restrictions
- **Current Defect:** `tenant-setup.sql:925` (`admin_all_students`) grants **every active lecturer unrestricted `FOR ALL` (SELECT, INSERT, UPDATE, DELETE) across all students** in the institution! Simultaneously, `lecturer/attendance.tsx:182` fails manual attendance writes because `attendance_records` lacks lecturer `INSERT/UPDATE` policies.
- **Non-Weakening Remediation:**
  - **Split `admin_all_students` immediately:** Active `admin_users` (`is_active = TRUE`) retain `FOR ALL`. Active `lecturers` (`is_active = TRUE`) get `FOR SELECT` **strictly scoped** to students enrolled (`semester_registrations` or Phase 2 `student_enrollments`) in courses or classes assigned to that lecturer (`courses.lecturer_id` / Phase 2 `teaching_allocations`).
  - Add lecturer `INSERT/UPDATE` policies on `attendance_records` **scoped solely to `course_id` (or `class_section_id`) owned by that active lecturer**.
  - Tighten `lecturer_manage_results` to verify `course_id` ownership, `lecturers.is_active = TRUE`, `is_locked = FALSE`, and `published = FALSE` (lecturers cannot overwrite admin-published or locked grades).
  - Enforce `is_active = TRUE` checks across all `admin_users` and `lecturers` RLS subqueries.

### 1.3 Student Record Protection & Safe Activation RPCs
- **Current Defects:**
  - `setup.tsx` (`?role=admin|lecturer|parent`) executes direct pre-auth `SELECT` and post-`signUp` `UPDATE` against `admin_users`, `lecturers`, and `students`—failing under RLS and unsafe if opened.
  - `forgot-password.tsx:97` queries `students` directly unauthenticated.
  - `qr-attendance.tsx:358` attempts client-side `UPDATE` on `qr_codes.used_count`.
  - `admin/students.tsx` & `bulk-import.tsx` insert students with `supabase_uid = null` and no safe student claim flow.
- **Non-Weakening Remediation:**
  - Keep `SELECT` and `UPDATE` strictly locked on `students`, `lecturers`, `admin_users`, and `qr_codes`.
  - Implement hardened `SECURITY DEFINER` RPCs (all obeying § 1.9 governance):
    - `lookup_student_by_matric(p_matric TEXT)`: returns only the student's `email` string (no name, GPA, phone, or PII). Used by `AuthContext.signInWithMatric` and `forgot-password.tsx`.
    - `record_qr_attendance(p_qr_id UUID, p_course_id UUID, p_class_date DATE, p_device_id TEXT)`: validates `auth.uid()` belongs to an active student enrolled in `p_course_id`, validates active non-expired `qr_codes`, enforces device/student uniqueness, inserts/updates `attendance_records`, and increments `qr_codes.used_count` atomically.
    - **`claim_institution_account(p_role TEXT) RETURNS JSONB`**: Requires `auth.uid() IS NOT NULL` AND **verified email confirmation in `auth.users` (`email_confirmed_at IS NOT NULL`)** AND `lower(auth.users.email) = lower(target.email)`. Strictly restricts `p_role` to `('admin','lecturer','parent','student')`; links ONLY pre-registered unclaimed rows (`supabase_uid IS NULL`, or `parent_supabase_uid IS NULL` for `'parent'`) that are active/not rejected; never inserts new records or elevates roles.

### 1.4 Registration Authorization
- **Current Defects:**
  - `tenant-setup.sql:985` has `admins_can_insert WITH CHECK (auth.uid() IS NOT NULL)` (any authenticated student could insert an `admin_users` row!).
  - `find-school.tsx:134` & `register.tsx:312` query `organizations` directly despite `REVOKE SELECT ON organizations`.
  - `register.tsx` collects and discards admin `password` on Step 2; `platform-security-fixes.sql:145` conflicts with `fix-org-registration-storage.sql:63` on `organization_documents`.
- **Non-Weakening Remediation:**
  - Restrict `admin_users` `INSERT` strictly to active `super_admin` (`role = 'super_admin' AND is_active = TRUE`) or `service_role`.
  - Enforce `register_student` binds `supabase_uid = auth.uid()` and forces `status = 'pending'`.
  - Route `find-school.tsx` through `org_public` view, `register.tsx` slug check through `check_slug_available(p_slug)` RPC, and application insert through `submit_institution_application()` RPC.
  - Remove password collection from `register.tsx`; issue a single-use password-setup invite after provisioning succeeds.

### 1.5 Feature-Toggle Security
- **Current Defects:** `TenantContext.tsx:98` hardcodes `features: []`; `admin/settings.tsx:52,101` queries/updates `org_feature_toggles` on the tenant DB (wrong DB + would allow school admins to turn on unpaid SaaS entitlements).
- **Non-Weakening Remediation:**
  - Keep **Master Entitlements** (`org_feature_toggles` on Platform DB) editable ONLY by active `platform_admins`. Hydrate `TenantContext` solely via `get_tenant_features(p_org_id)` (`approved` orgs only).
  - Store optional **Campus Preferences** (`disabled_modules TEXT[]`) in Tenant DB `org_settings`, enforcing `effectiveFeature = platformAllowed && !schoolDisabled`.
  - Enforce age-tier restrictions (`social_posts`, `elections`) both in navigation and inside Tenant DB RLS policies.

### 1.6 Tenant Database Schema Synchronization & Production Safety
- **Risk:** Live dev tenant (`lwcwfofplegdgdsvwbus`) and `tenant-setup.sql` have drifted (`register_student`, `lookup_student_by_matric`, `course_materials`, `rejected` status, `academic_calendar.is_published`).
- **Control:** Introduce `public.schema_migrations` inside every tenant DB and `organizations.schema_version` on Master DB. Mandate the 6-point Production-Safety gate before touching live production: live schema/RLS audit, verified backups, staging/clone test, transactional dry run, paired rollback scripts, and pre/post ESTAM regression verification.

### 1.7 Tamper-Proof Payment Creation, Verification & Secret Isolation
- **Current Critical Defects:**
  - `tenant-setup.sql:953` grants `student_manage_own_payments FOR ALL`, letting any student execute `INSERT` with arbitrary fake `amount`/`student_id`/`reference` OR execute `UPDATE student_payments SET status = 'success'` directly via REST (`student/payments.tsx:116` currently updates from browser JS!).
  - `tenant-setup.sql:915` (`auth_read_org_settings`) lets any authenticated student `SELECT *` from `org_settings`, exposing `org_settings.paystack_secret_key`!
  - `admin/payment-gateway.tsx` reads `payment_gateways.credentials` JSONB (`secret_key`, `webhook_secret`) to the frontend.
- **Non-Weakening Remediation:**
  - **Zero Direct Client Writes on `student_payments`:** Drop `student_manage_own_payments FOR ALL`. Grant students and guardians **`FOR SELECT` ONLY** (own/ward records). Grant **NO `INSERT`, `UPDATE`, or `DELETE` policy** to students or guardians.
  - **Server-Priced Payment Initiation (`initiate_student_payment` RPC):** Checkout calls `initiate_student_payment(p_student_id, p_fee_structure_id, p_gateway)` (`SECURITY DEFINER`), which validates caller ownership of `p_student_id`, fetches authoritative `fee_structure.amount > 0` and `org_settings.currency_code` on the database server (ignoring any client price), generates CSPRNG `reference`, and inserts `status = 'pending'`.
  - **Atomic Gateway Verification (`verify-payment` Edge Function):** Verifies Paystack/gateway response & signed webhooks server-side, confirming `gateway.status === 'success'`, exact expected minor-unit amount (`Math.round(payment.amount * 10 ** currency_minor_units)`), and exact `currency_code` + `reference` before atomically updating `WHERE id = $1 AND status = 'pending'` to `'success'`.
  - **Secret Isolation:** Move `paystack_secret_key` and gateway secrets into Vault-backed `payment_gateway_secrets` (zero RLS grants to `anon`/`authenticated`); expose non-secret fields via `org_settings_public` / `payment_gateways_public`.

### 1.8 Platform Administrator Permissions, Provisioning Boundary & Vault Isolation
- **Current Defects:** `platform-security-fixes.sql` revokes `SELECT ON organizations`, has no `platform_admins` `SELECT` policy for reviewing non-approved `organizations`, stores `supabase_service_key` in plaintext on `organizations`, and checks platform auth inside `dashboard.tsx` rather than `_layout.tsx`.
- **Non-Weakening Remediation:**
  - Enforce platform auth gate inside `app/(platform)/_layout.tsx`.
  - Add explicit RLS policy on `organizations` granting `FOR SELECT, UPDATE` strictly to active `platform_admins` (`is_active = TRUE`).
  - Move `supabase_service_key` and tenant `db_pass` into **Supabase Vault** (`vault_service_key_id`, `vault_db_pass_id`).
  - **Split Control/Data Provisioning Trust Boundary:** `provision-institution` Edge Function validates `platform_admins` JWT and `application.status IN ('approved','provision_failed')`, locks `provisioning_jobs` (`UNIQUE(application_id)`), and signs dispatch payloads via `PROVISIONING_WORKER_SIGNING_SECRET`. Only the Dedicated Provisioning Worker holds `SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, and `PROVISIONING_EMAIL_API_KEY`, verifies TLS (`rejectUnauthorized: true`, `ssl_is_used() = TRUE`) to Supavisor Session Pooler (`5432`), checks existing projects (`gmis-{slug}`) before create (preventing duplicates), and logs all transitions to `audit_logs` & `provisioning_logs`.

### 1.9 `SECURITY DEFINER` Function Governance
Every `SECURITY DEFINER` function in GMIS (`check_slug_available`, `submit_institution_application`, `get_tenant_features`, `provision_org_features`, `lookup_student_by_matric`, `register_student`, `claim_institution_account`, `record_qr_attendance`, `initiate_student_payment`, `calculate_gpa`, `claim_guardian_with_token`) MUST comply with four mandatory invariants:
1. **Restricted Search Path:** `SET search_path = public, pg_catalog` in the function header (prevents search-path shadowing / object hijacking).
2. **Explicit Authorization & Input Validation:** Verify `auth.uid()`, role/active flags, email confirmation (`auth.users.email_confirmed_at`), or ownership inside the function body before any table mutation or read.
3. **Revoked Public Access:** `REVOKE ALL ON FUNCTION <sig> FROM PUBLIC;` followed by `GRANT EXECUTE ON FUNCTION <sig> TO <minimum_role>;`.
4. **Minimal Data Projection:** Never return secret columns, `supabase_service_key`, or unrelated PII rows.

---

## 2. Global Expansion Security Controls (Phases 1–6)

1. **Multi-Stage Child Safety & Minors Privacy (GDPR-K / COPPA / NDPR):**
   - Per-stage `age_tier` disables `social_posts` and `elections` for `early_childhood` and `child` tiers inside both UI and RLS.
   - Sensitive medical/emergency records (`medical_notes`, `allergies`, `blood_group`, `emergency_contacts`) **are never stored on `students`**; they reside exclusively in `student_safety_profiles`, accessible strictly to active `admin_users`, assigned `homeroom_teacher_id`, and verified `is_primary`/`is_emergency_contact` guardians.
   - Report card rankings (`class_position`) suppressed unless `grading_scales.show_class_rank = TRUE`.
2. **Multi-Guardian Authorization:**
   - Linking requires admin assignment or `claim_guardian_with_token(p_token)` verified hash; RLS checks `student_guardians` permission booleans per resource.
3. **Biometric Privacy:**
   - Hardware-side template matching only; GMIS stores opaque `hardware_user_ref` IDs—zero raw biometric templates/images.
   - `ingest-biometric-attendance` enforces `X-Device-ID`, `±300s` timestamp replay window, and constant-time HMAC-SHA256 verification.
4. **XSS & CSP Hardening:**
   - Apply strict `escapeHtml()` to all generated HTML/PDF outputs (`report_cards`, `transcript`, `course-form`, `receipts`) and sanitize user-submitted text in chat/social/messages.
   - Extend `vercel.json` CSP selectively per active gateway SDK.
