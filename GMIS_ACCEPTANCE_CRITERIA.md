# GMIS Global Expansion Acceptance Criteria (`GMIS_ACCEPTANCE_CRITERIA.md`) — v2.1

**Date:** 2026-11-25 (Refined Acceptance Criteria v2.1 — Cross-Document Aligned)  
**Rule:** Every security correction, database invariant, production-safety gate, and functional capability requires positive verification AND negative RLS/authorization testing before sign-off.

---

## Global Non-Regression Gates (Every Phase)

1. `node --max-old-space-size=4096 ./node_modules/typescript/bin/tsc --noEmit` exits `0` in `gmis-app/`.
2. `npx expo export -p web` builds cleanly with zero hydration/bundle crashes.
3. Frozen reference app (`gmis/`) remains 100% unmodified (`git diff --name-only gmis/` is empty).
4. Existing university portal (`estamuniversity.gmis.app` / `lwcwfofplegdgdsvwbus`) passes full regression across Student, Lecturer, Admin, and Parent login, signup, course registration, results, CGPA, QR attendance, and clearance.
5. Strict compliance with `theme/tokens.ts`, `styles/shared.ts`, `<Text>`, `<Icon>`, and zero raw hex/magic spacing/emojis.

---

## Phase 0 — Expanded Security, Schema Parity & Production-Safety Criteria

| ID | Area | Measurable Pass / Fail Acceptance Criteria |
| :--- | :--- | :--- |
| **AC-0.1** | **Parent RLS Isolation** | (a) Authenticated Parent A reads `students`, published `results`, `attendance_records`, and `student_payments` ONLY for linked ward(s) (`parent_supabase_uid = auth.uid()`).<br>(b) Negative test: Parent A receives `0` rows when querying Student B (`parent_supabase_uid != auth.uid()`), `42501`/permission denied on any `INSERT`/`UPDATE`/`DELETE` to `results` or `students`, and `0` rows on `results WHERE published = FALSE`.<br>(c) Sign-out button on every parent screen clears session and navigates to `/(tenant)/login`. |
| **AC-0.2** | **Lecturer Access Restrictions** | (a) Active Lecturer A reads `students` ONLY for students enrolled in courses assigned to Lecturer A (`0` rows for unrelated departments/students).<br>(b) Negative test: Lecturer A receives `42501` on `INSERT`/`UPDATE`/`DELETE` to `students`, cannot edit `results` where `is_locked = TRUE` or `published = TRUE` or `course_id` belongs to Lecturer B, and receives `0` rows if `lecturers.is_active = FALSE`.<br>(c) Active Lecturer A successfully saves manual `attendance_records` ONLY for their own assigned courses. |
| **AC-0.3** | **Student Protection & Safe RPCs** | (a) `qr-attendance.tsx` marks attendance and increments `qr_codes.used_count` exclusively via `record_qr_attendance()` RPC; direct REST `UPDATE` on `qr_codes` by a student returns `42501`.<br>(b) `forgot-password.tsx` and `AuthContext.signInWithMatric` resolve matric numbers via `lookup_student_by_matric()` RPC (returning email only) while unauthenticated `SELECT` on `students` returns `0` rows / permission denied.<br>(c) `setup.tsx` (`admin`, `lecturer`, `parent`, `student`) links `supabase_uid` strictly via **`claim_institution_account(p_role TEXT)`**; calling with `email_confirmed_at IS NULL`, mismatched email, invalid role, or already-claimed record is rejected (`403`/`P0001`).<br>(d) `escapeHtml()` neutralizes `<script>alert(1)</script>` payloads across `transcript.tsx`, `course-form.tsx`, and `payments.tsx`. |
| **AC-0.4** | **Registration Authorization** | (a) Authenticated student attempting `INSERT INTO admin_users` directly via REST is rejected by tightened `admins_can_insert` policy (restricted to active `super_admin` or `service_role`).<br>(b) `register_student` RPC binds `auth.uid()` and rejects `'active'` status spoofing (forces `'pending'`).<br>(c) `find-school.tsx` and `register.tsx` succeed via `org_public`, `check_slug_available()`, and `submit_institution_application()` while `anon` `SELECT` on `organizations` remains revoked; `submit_institution_application()` forces `status = 'submitted'`. |
| **AC-0.5** | **Feature-Toggle Security** | (a) Toggling a feature off in Master DB (`org_feature_toggles`) hides its nav item & blocks direct route access in tenant portal after `TenantContext` hydration via `get_tenant_features()`.<br>(b) School admins can disable campus modules (`org_settings.disabled_modules`) but cannot re-enable any feature disabled at Master DB entitlement level. |
| **AC-0.6** | **Schema Parity & `SECURITY DEFINER` Audit** | (a) Running `tenant-setup.sql` on an empty Postgres/Supabase clone creates all tables, `schema_migrations`, `payment_gateway_secrets`, `course_materials`, `register_student`, `lookup_student_by_matric`, `claim_institution_account`, `record_qr_attendance`, `initiate_student_payment`, `rejected` status, `academic_calendar.is_published`, `results` score trigger, and hardened RLS policies with `0` SQL errors.<br>(b) Audit query across `pg_proc` (`prosecdef = true`) verifies **100%** of `SECURITY DEFINER` functions in `public` set `search_path=public, pg_catalog`, revoke `EXECUTE` from `PUBLIC`, and pass negative caller-authorization tests. |
| **AC-0.7** | **Tamper-Proof Payments & Secret Isolation** | (a) Negative fabrication tests: Authenticated student/guardian REST `INSERT` AND `UPDATE` on `student_payments` are **both rejected (`42501`)** by RLS.<br>(b) `initiate_student_payment()` ignores any tampered client price, verifies student/guardian ownership, derives authoritative `fee_structure.amount > 0` & `currency_code`, and inserts `'pending'` with CSPRNG `reference`.<br>(c) `verify-payment` Edge Function verifies gateway `status`, exact minor-unit amount, and `currency_code` server-side before atomically updating `'pending' → 'success'` (replay attempts rejected).<br>(d) Authenticated student/lecturer REST `SELECT` on `org_settings_public`, `payment_gateways_public`, or `payment_gateway_secrets` exposes zero secret keys (`paystack_secret_key`, `secret_key`, `webhook_secret`). |
| **AC-0.8** | **Platform Admin Permissions** | (a) Unauthenticated request to `/(platform)/dashboard` redirects inside `_layout.tsx` before mounting dashboard UI.<br>(b) Non-admin authenticated user on Master DB receives `0` rows / `403` on `organizations` `SELECT`/`UPDATE`, `platform_admins`, `audit_logs`, and `org_payments`.<br>(c) All platform approve/reject/lock/toggle actions insert `audit_logs` records; `supabase_service_key` is stored via Vault and excluded from client responses. |
| **AC-0.9** | **Production-Safety Verification Gate** | Before & after applying Phase 0 DB migrations: (a) Live schema & RLS snapshot verified on `arbgvtpjcvfcckepdhef` & `lwcwfofplegdgdsvwbus`; (b) Pre-migration logical backups & row-count checksums captured and verified restorable; (c) Full migration + negative RLS suite executed cleanly on isolated staging/clone DB; (d) Transactional dry run (`0` errors) + idempotency re-run pass; (e) Paired `rollback/*.sql` scripts tested and documented; (f) Pre-migration and Post-migration ESTAM workflows pass 100% across all 4 portals. |

---

## Phase 1 — Global Onboarding & Provisioning Worker Criteria

| ID | Verification Check | Pass Criteria |
| :--- | :--- | :--- |
| **AC-1.1** | Multi-level application & 11-state lifecycle | `app/register.tsx` captures country, currency, timezone, primary language, category, and **multiple educational stages** (e.g., `Nursery + Primary + JSS + SSS`) via `submit_institution_application()` without collecting a discarded admin password; `institution_applications.status` enforces the 11-state machine including `provision_failed`. |
| **AC-1.2** | Approval-gated dispatcher & worker HMAC auth | Invoking `provision-institution` Edge Function when `application.status NOT IN ('approved','provision_failed')` OR without active `platform_admins` JWT returns `403` and creates zero Supabase resources; calling the Provisioning Worker without valid `PROVISIONING_WORKER_SIGNING_SECRET` HMAC signature returns `401`. |
| **AC-1.3** | Worker TLS Postgres, interrupt recovery & zero duplicate projects | Dedicated Provisioning Worker connects to fresh tenant DB via IPv4 Supavisor Session Pooler (`5432`) with strict TLS (`rejectUnauthorized: true`, `ssl_is_used() = TRUE`) and executes transactional `schema_migrations`. Simulating an unexpected abort mid-provisioning transitions to `provision_failed`/`failed`; clicking `"Retry Provisioning"` adopts existing `supabase_project_ref` (`GET /v1/projects`), creates **zero duplicate Supabase projects**, retrieves Vault `db_pass`, finishes remaining migrations/seeds, invites `super_admin`, sets `institution_applications.status = 'active'` and `organizations.status = 'approved'`. |
| **AC-1.4** | BYO & Managed parity & Secret Isolation | Both `managed_create` and `byo_verified` modes execute identical `schema_migrations` and sync `organizations.schema_version`. Canonical secrets (`SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, `SUPABASE_DEFAULT_REGION`, `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`, `PROVISIONING_WORKER_SIGNING_SECRET`, `PROVISIONING_EMAIL_API_KEY`) never leak into client bundles or logs. |

---

## Phase 2 — Early i18n & 5-Layer Global Academic Structure Criteria

| ID | Verification Check | Pass Criteria |
| :--- | :--- | :--- |
| **AC-2.1** | Zero-branch i18n | Configuring tenants as (a) Nigeria (`NGN`, `en-NG`, `Africa/Lagos`, `en`), (b) Benin Republic (`XOF` 0-decimal, `fr-BJ`, `Africa/Porto-Novo`, `fr`), (c) UK (`GBP`, `en-GB`, `Europe/London`, `en`), and (d) US (`USD`, `en-US`, `America/New_York`, `en`) formats all fees, gateway minor units (`XOF * 1`, `NGN * 100`), dates, and numbers accurately from `org_settings`. |
| **AC-2.2** | Multi-stage single tenant | One combined school runs `Nursery 1–3`, `Primary 1–6`, `JSS 1–3`, and `SS 1–3` inside **one tenant DB**, with separate stage calendars/age-tiers and distinct `class_sections` (`Primary 4A`, `SS 2 Science B`). |
| **AC-2.3** | 5-Layer taxonomy & Valid Indexes | Verified top-to-bottom Wave 1–6 DDL creation passes with `0` FK ordering errors; `class_sections` cohort uniqueness enforced via `uq_class_sections_cohort` unique index (blocking duplicate `Primary 4` / `Primary 4a` per session/level); `students` contains zero medical/emergency columns (strictly isolated in `student_safety_profiles`). |
| **AC-2.4** | Unified learning units | Single `courses` table serves K-12 cohort-assigned subjects (`credit_units = 0`) and University elective self-registered courses (`credit_units = 3`) without duplicate tables. |

---

## Phase 3 — Assessment, Grading, Progression & Report Cards Criteria

| ID | Verification Check | Pass Criteria |
| :--- | :--- | :--- |
| **AC-3.1** | Multi-scale accuracy | Exact automated test passes for 5.0 GPA, 4.0 GPA, Percentage, French 20-point scale, Competency Rubric (`Exceeding/Meeting/Emerging`), and Pass/Fail scales. |
| **AC-3.2** | Stage-scoped blueprints | Within one multi-level school, Nursery uses observation rubrics while Primary/Secondary use weighted `HW 10% + Test 20% + Midterm 20% + Exam 50%` blueprints rolling up automatically to `results`. |
| **AC-3.3** | Progression engine | Rule-based promotion preview accurately classifies `promoted`, `repeated`, `probation`, `transferred`, and `graduated` across stages/levels and records `student_progression_logs`. |
| **AC-3.4** | Cross-platform PDFs | Report cards and transcripts generate valid printable/downloadable PDFs on Web, iOS, and Android, honoring `show_class_rank = false` and escaping HTML special characters. |

---

## Phase 4 — Primary & Secondary Operational Modules Criteria

| ID | Verification Check | Pass Criteria |
| :--- | :--- | :--- |
| **AC-4.1** | Class & Arm capacities | Capacity enforcement prevents exceeding `class_sections.capacity` without explicit override; homeroom teacher views their assigned class roster. |
| **AC-4.2** | Teacher least-privilege | Teacher A assigned to `Primary 4A` receives `0` rows when querying `students`, `assignments`, or `assessment_scores` in `Primary 5B`. |
| **AC-4.3** | Assignments workflow | Create → Submit → Grade → Parent view lifecycle passes end-to-end. |
| **AC-4.4** | Timetable conflict check | Overlapping bookings on the same `room_id`, `lecturer_id`, or `class_section_id` are blocked in both single-entry and CSV bulk import. |

---

## Phase 5 — Multi-Guardian Portal & Child Safety Criteria

| ID | Verification Check | Pass Criteria |
| :--- | :--- | :--- |
| **AC-5.1** | M:N Guardians & Verified Onboarding | One guardian monitors children in Nursery, Primary, and Secondary from one dashboard; two guardians verified via `claim_guardian_with_token()` independently monitor the same child. |
| **AC-5.2** | Permission-scoped RLS | Setting `can_view_fees = FALSE` blocks `student_payments` queries for that guardian at DB RLS level while retaining `can_view_academics`. |
| **AC-5.3** | Age-tier & Safety Isolation | `early_childhood` and `child` stage accounts cannot read or post to `social_posts` or `elections` (enforced in UI + RLS), and `student_safety_profiles` (`medical_notes`, `allergies`, `emergency_contacts`) returns rows ONLY to active admins, assigned `homeroom_teacher_id`, and verified `is_primary`/`is_emergency_contact` guardians. |

---

## Phase 6 — Hybrid Attendance, Biometric Bridge & Multi-Gateway Billing Criteria

| ID | Verification Check | Pass Criteria |
| :--- | :--- | :--- |
| **AC-6.1** | Daily & late attendance | Class teacher marks morning daily attendance (`nullable course_id`) for an entire `class_section_id`; late arrivals past `daily_attendance_cutoff` trigger `'late'` status and guardian notification. |
| **AC-6.2** | Biometric bridge security | Valid HMAC-SHA256 hardware payload records attendance (`< 2s`); invalid signatures, stale timestamps (`> 5m`), or unmapped `hardware_user_ref` return `401/404`. Zero raw fingerprint images/templates exist in DB. |
| **AC-6.3** | Multi-gateway server verification | Paystack, Flutterwave, and Stripe/bank receipt checkouts initiate strictly via `initiate_student_payment()` (`amount > 0` from `fee_structure`), convert using `currency_minor_units`, and transition `student_payments.status` strictly inside `verify-payment` Edge Function. |
