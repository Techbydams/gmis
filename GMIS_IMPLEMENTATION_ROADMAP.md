# GMIS Global Expansion Implementation Roadmap (`GMIS_IMPLEMENTATION_ROADMAP.md`) — v2.1

**Date:** 2026-11-25 (Refined Roadmap v2.1 — Cross-Document Aligned)  
**Execution Principle:** Production safety & strict non-weakening security remediation first (Expanded Phase 0), early internationalization (Phases 1–2), validated Provisioning Worker architecture, and non-destructive migrations protecting live university production (`estamuniversity.gmis.app`).

---

## Status — 2026-12-04

Working branch: **`develop`**.

| Phase | Status |
| :--- | :--- |
| 0 | Done. |
| 1 | Done. |
| 2 | Done. Migrations `0003` and `0006`; School Structure screen, terminology and localization, terms, placement, adaptive signup. |
| 3 | Done. Migrations `0007` (grading engine) and `0008` (report cards and promotions); Grading Studio, score entry, PDFs, promotions. AC-3.1 to AC-3.4 are covered by `verify_0007` / `verify_0008` and `lib/grading/engine.test.ts`. |
| 4 | Done. Migration `0009`: allocations, rooms, timetable conflicts, capacity, assignments, staff register. AC-4.1 to AC-4.4 are covered by `verify_0009`. |
| Security hardening | `0004` and `0005`. |
| 5–6 | Planned. |
| 7 | Multi-school groups designed (`GMIS_MULTI_SCHOOL_GROUPS.md`). |

All of the above is **verified on staging only** (full `run_integrated_staging.ps1` run plus the worker with a real Postgres lifecycle). Production rollout is pending, via `migrations/phase0/RUNBOOK.md`.

---

## Dependency Graph Overview

```
Phase 0 (EXPANDED): Security Remediation, RLS Isolation, Schema Parity & Production-Safety Gates
   │
   ├──► Phase 1: Global Onboarding, Multi-Level Categories, Platform Vault & Provisioning Worker
   │       │
   │       └──► Phase 2: Early i18n Runtime + 5-Layer Global Academic Structure & Calendars
   │               │
   │               ├──► Phase 3: Multi-Scale Assessment, Grading, Progression & Report Cards
   │               │       │
   │               │       └──► Phase 4: Primary & Secondary Operational Modules
   │               │
   │               └──► Phase 5: Multi-Guardian Portal, Safety Profiles & Age-Safe Dashboards
   │
   └──► Phase 6: Hybrid Attendance (Daily + Biometric Bridge) & Multi-Gateway Billing
```

---

## Phase 0 (EXPANDED) — Security Remediation, RLS Isolation, Schema Parity & Production Safety

- **Objective:** Close every verified security gap and code/schema mismatch on a dedicated feature branch (`fix/phase-0-security-stabilization`) without weakening any existing RLS policies or breaking ESTAM tertiary workflows, establishing a synchronized, version-tracked baseline across Platform DB (`arbgvtpjcvfcckepdhef`) and Tenant DB (`lwcwfofplegdgdsvwbus` / `tenant-setup.sql`).
- **Scope Guard:** Implement Phase 0 **ONLY**. Do NOT begin Phase 1 or global academic restructuring until Phase 0 acceptance criteria (`AC-0.1` through `AC-0.9`) pass independent verification.

### Mandatory Production-Safety Execution Protocol (Phase 0 Gate)
No live database (`arbgvtpjcvfcckepdhef` or `lwcwfofplegdgdsvwbus`) may be mutated until all six safety controls are completed and documented:
1. **Live Schema & RLS Audit:** Inspect actual live tables, columns, triggers, functions (`prosecdef` / `proconfig`), and active RLS policies on both `arbgvtpjcvfcckepdhef` and `lwcwfofplegdgdsvwbus` vs. repository SQL scripts (`platform-security-fixes.sql`, `tenant-setup.sql`).
2. **Verified Pre-Migration Backups:** Capture and verify full logical dumps / snapshots and table row-count baselines before running any DDL/DML migration.
3. **Staging / Isolated Database Clone:** Apply and validate all migrations on an isolated staging project or local/branched database clone first—never test unverified DDL directly against production.
4. **Transactional Migration Dry Runs:** Execute each numbered forward migration (`0001_...` .. `000N_...`) inside transactional dry-run blocks and verify re-run idempotency (`0` errors).
5. **Documented Rollback SQL Scripts:** Maintain a paired `rollback/*.sql` script and explicit restore procedure for every Phase 0 migration before deployment.
6. **Pre- & Post-Migration ESTAM Regression Testing:** Execute full Student, Lecturer, Admin, and Parent workflow tests (plus negative RLS attack tests) **before** and **after** migration on staging and live environments.

### 8 Prioritized Security & Sync Workstreams
1. **Parent RLS Isolation:** Add explicit `FOR SELECT` RLS policies checking `parent_supabase_uid = auth.uid()` across `students`, `results` (`AND published = TRUE`), `attendance_records`, and `student_payments`; fix `parent/results.tsx`, `payments.tsx`, and `attendance.tsx` no-op `onLogout` callbacks and `parent/payments.tsx` column mismatch (`reference`).
2. **Lecturer Access Restrictions:** Split `admin_all_students` (`tenant-setup.sql:925`) so Admins retain `FOR ALL` while Lecturers receive `FOR SELECT` **scoped strictly to students enrolled in their assigned courses** (`semester_registrations` + `courses.lecturer_id`). Add lecturer `INSERT/UPDATE` RLS on `attendance_records` scoped strictly to owned courses (`lecturer/attendance.tsx:182`). Restrict `lecturer_manage_results` to owned courses with `is_locked = FALSE AND published = FALSE` and enforce `is_active = TRUE`.
3. **Student Record Protection & Hardened `SECURITY DEFINER` RPCs:**
   - Ensure every `SECURITY DEFINER` RPC explicitly enforces caller authorization, `SET search_path = public, pg_catalog`, `REVOKE ALL FROM PUBLIC`, and minimal `GRANT EXECUTE`.
   - Create `record_qr_attendance(p_qr_id, p_course_id, p_class_date, p_device_id)` RPC so students cannot directly `UPDATE qr_codes` (`qr-attendance.tsx:358`).
   - Update `forgot-password.tsx:97` to call `lookup_student_by_matric(p_matric)` RPC (returning email only) instead of direct `students` query.
   - Create canonical **`claim_institution_account(p_role TEXT)`** RPC for `setup.tsx` (`admin`, `lecturer`, `parent`, and bulk-imported `student`) requiring `auth.uid() IS NOT NULL`, confirmed `auth.users.email_confirmed_at IS NOT NULL`, `lower(email)` match against unclaimed `supabase_uid IS NULL` (`parent_supabase_uid IS NULL`) records, and strict whitelist `('admin','lecturer','parent','student')`—never elevating privileges or opening raw `SELECT`/`UPDATE` RLS.
   - Escape HTML outputs in `transcript.tsx`, `course-form.tsx`, and `payments.tsx` (XSS remediation `V-08`).
4. **Registration Authorization:** Tighten `admins_can_insert` in `tenant-setup.sql:985` to require active `super_admin` (`role = 'super_admin' AND is_active = TRUE`) or `service_role`. Enforce `register_student` binds `auth.uid()` and forces `status = 'pending'`. Update `find-school.tsx:134` and `register.tsx:312` to query `org_public` view and `check_slug_available(p_slug)` RPC instead of revoked `organizations`. Reconcile conflicting `organization_documents` RLS (`platform-security-fixes.sql` vs `fix-org-registration-storage.sql`).
5. **Feature-Toggle Security:** Hydrate `TenantContext.tenant.features` from Master DB (`get_tenant_features(p_org_id)`) and enforce route/nav gating in `AppShell`, `Sidebar`, `BottomNav`, and `more.tsx`. Prevent school admins from bypassing platform entitlements in `admin/settings.tsx` (separate platform entitlements from campus `disabled_modules`).
6. **Tenant Database Schema Synchronization:** Reconcile `tenant-setup.sql` with live dependencies (`register_student`, `lookup_student_by_matric`, `claim_institution_account`, `record_qr_attendance`, `initiate_student_payment`, `course_materials`, `rejected` status, `academic_calendar.is_published`, `results.score` trigger, `student_payments.fee_structure_id`), introduce `schema_migrations`, and fix `student/transcript.tsx` (`faculties` join via `departments`) & `student/timetable.tsx`.
7. **Tamper-Proof Payment Creation, Verification & Secret Isolation:**
   - Remove `student_manage_own_payments FOR ALL` on `student_payments`; allow students/guardians `FOR SELECT` **ONLY** (zero client `INSERT`/`UPDATE`/`DELETE`).
   - Create **`initiate_student_payment(p_student_id, p_fee_structure_id, p_gateway)`** `SECURITY DEFINER` RPC deriving authoritative `amount > 0` and `currency_code` on the server and generating CSPRNG `reference` with `status = 'pending'`.
   - Deploy `verify-payment` Edge Function to verify Paystack API/webhook `amount`, `currency`, `reference`, and `'success'` state server-side using secrets stored in server-only `payment_gateway_secrets` / Vault (removing `paystack_secret_key` and gateway secrets from client-readable `org_settings_public` / `payment_gateways_public`).
8. **Platform Administrator Permissions:** Move platform auth guard into `app/(platform)/_layout.tsx` (before dashboard renders), add explicit active `platform_admins` `FOR SELECT, UPDATE` policy on `organizations`, migrate `organizations.supabase_service_key` into Supabase Vault, and enforce `audit_logs` insertion on all platform mutations.
- **Acceptance Criteria:** `GMIS_ACCEPTANCE_CRITERIA.md` § Phase 0 (`AC-0.1` through `AC-0.9`).

---

## Phase 1 — Global Onboarding, Multi-Level Categories & Automated Provisioning Worker

- **Objective:** Enable global multi-category/multi-level school applications, configurable platform templates, Vault-protected credentials, and idempotent automated Supabase provisioning via a **Control-Plane Edge Dispatcher + Dedicated Secure Provisioning Worker**.
- **Features:**
  - Global `app/register.tsx`: country, currency, timezone, primary language, category (`institution_categories`), multi-stage selector (`Nursery`, `Primary`, `JSS`, `SSS`, `UG`, `PG`, etc. inside **one institution**), configurable doc uploads via `submit_institution_application()` RPC, and removal of discarded Step 2 password (replaced by post-provisioning Admin Onboarding Invite).
  - **11-State** `institution_applications` state machine (`draft → submitted → under_review → info_required → approved → provisioning → provisioned → active ↔ suspended`, plus `rejected` and `provision_failed → provisioning` retry).
  - **Split Provisioning Architecture:**
    - `provision-institution` Edge Function (Control Plane): verifies `platform_admins` JWT and `application.status IN ('approved', 'provision_failed')`, locks `provisioning_jobs` (`UNIQUE(application_id)`), and signs dispatch via `PROVISIONING_WORKER_SIGNING_SECRET` returning `202 Accepted`.
    - **Dedicated Secure Provisioning Worker** (Node.js 22 LTS + `pg`): holds `SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, `SUPABASE_DEFAULT_REGION`, `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`, `PROVISIONING_EMAIL_API_KEY`; checks `provisioning_jobs.supabase_project_ref` & `GET /v1/projects` (`gmis-{slug}`) before create (zero duplicate projects); encrypts `db_pass` & `service_role` in Platform Vault; connects to tenant Postgres via IPv4 Supavisor Session Pooler (`5432`) with strict TLS (`rejectUnauthorized: true`, asserting `ssl_is_used() = TRUE`); runs transactional SHA-256 `schema_migrations` across `managed_create` and `byo_verified` modes; tracks `completed_steps[]` + `heartbeat_at` for crash/interrupt recovery.
  - Platform Admin Console (`/(platform)/dashboard.tsx`) upgrades: review + `"Request Info"`, `"Provision Portal"` + `"Retry Provisioning"`, live `provisioning_logs`, template manager, and `tenant_health_checks`.
- **Affected Files / Modules:** `app/register.tsx`, `app/(platform)/dashboard.tsx`, `app/(platform)/_layout.tsx`, new `lib/phase1/*`, new `components/platform/*`, new `gmis-app/supabase/migrations/phase1/0002_platform_phase1_onboarding_and_provisioning.sql`, new `supabase/functions/provision-institution/index.ts`, new `workers/provisioning-worker/` (Node.js 22 LTS service), `PHASE1_PHASE0_DEPENDENCIES.md`.
- **Dependencies:** Phase 0 (`AC-0.1`–`AC-0.9`); canonical secrets configured (`SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, `SUPABASE_DEFAULT_REGION`, `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`, `PROVISIONING_WORKER_URL`, `PROVISIONING_WORKER_SIGNING_SECRET`, `PROVISIONING_EMAIL_API_KEY`); Vault enabled on Platform DB.
- **Testing Requirements:** Provisioning Worker TLS Postgres test, simulated interrupt + kill-and-resume test (`provision_failed → active`, zero duplicate projects), unapproved `403` test, BYO-Supabase verification test (automated suite in `workers/provisioning-worker/test/worker.test.ts` and `supabase/functions/provision-institution/handler.test.ts`).

---

## Phase 2 — Early Internationalization Runtime & 5-Layer Global Academic Structure

- **Objective:** Implement institution-level internationalization (currencies, timezones, languages, date/number formats) and the 5-layer global academic structure supporting multi-stage schools, universities, polytechnics, colleges of education, and vocational institutes with zero country-specific branches.
- **Features:**
  - **Early i18n/l10n Engine (`lib/i18n/` & `lib/formatters.ts`):** `LocalizationProvider`, `useT()`, `useTerminology()`, `formatCurrency()` (0-decimal `XOF` and 2-decimal `NGN`/`USD`/`GBP`), `formatDate()` (timezone-aware), `formatNumber()`, English/French initial locale dictionaries.
  - **5-Layer Academic Setup (`academic.tsx` & new `classes` / `programmes` views):** Manage `education_stages`, `academic_levels`, `academic_divisions` (Faculty/Dept/Section), `academic_programmes` + `programme_curricula`, and `class_sections` (with `uq_class_sections_cohort` unique index, seat capacities, homeroom teachers).
  - **Configurable Calendars & Unified Learning Units:** Extend `academic_sessions` (`end_year >= start_year`), `semesters` (`period_type`, `sequence_order`, `stage_id`), and `courses` (`unit_type`, `enrollment_mode`).
  - **Dynamic Navigation & Terminology:** Config-driven `Sidebar.tsx`/`BottomNav.tsx` and onboarding inputs.
- **Database Changes:** Tenant DB Waves 1–5 (`GMIS_DATABASE_EVOLUTION.md`), strictly maintaining non-medical `students` schema (`preferred_language` only) and topological FK order.
- **Dependencies:** Phase 0 & Phase 1.

---

## Phase 3 — Configurable Assessment, Multi-Scale Grading, Progression & Report Cards

- **Objective:** Replace fixed 40/60 + 5.0 GPA logic with per-stage/per-subject grading scales, weighted continuous assessment blueprints, configurable promotion rules, and cross-platform PDF report cards.
- **Features:** `grading_scales`, `grading_scale_bands` (including `show_class_rank`), `assessment_blueprints`, `assessment_components`, `assessment_scores`, rule-based `student_progression_rules`/`logs`, `report_cards`/`report_card_items`, XSS-escaped cross-platform PDF exports (`expo-print` + Web print/PDF).
- **Dependencies:** Phase 2.

---

## Phase 4 — Primary & Secondary Operational Modules

- **Objective:** Deliver full K-12 daily operations without duplicating portals: Class & Arm capacity management, `teaching_allocations` & `staff_attendance_records`, `assignments` + `assignment_submissions`, and `rooms` + timetable conflict prevention across single and CSV bulk entry.
- **Dependencies:** Phase 2 & Phase 3.

---

## Phase 5 — Multi-Guardian Portal, Safety Profiles & Age-Safe Experience

- **Objective:** Full M:N Guardian ecosystem and K-12 child safety boundaries.
- **Features:** `guardians`, `student_guardians` (5 permission flags), `claim_guardian_with_token(p_token)` `SECURITY DEFINER` RPC, restricted `student_safety_profiles` (`medical_notes`, `allergies`, `blood_group`, `emergency_contacts` — completely separated from `students`), `guardian_teacher_messages`, and per-stage `age_tier` RLS + UI blocking of `social_posts`/`elections` for minors.
- **Dependencies:** Phase 3 & Phase 4.

---

## Phase 6 — Hybrid Attendance (Daily + Hardware Biometric Bridge) & Multi-Gateway Billing

- **Objective:** Daily homeroom & cutoff late attendance (`nullable course_id`, partial unique indexes), privacy-preserving hardware biometric webhook (`biometric_devices`, `biometric_enrollments` with opaque `hardware_user_ref`, zero raw templates, `ingest-biometric-attendance` HMAC Edge Function), and global payment gateways via `initiate_student_payment` + `verify-payment` using `currency_minor_units`.
- **Dependencies:** Phase 0, Phase 2, Phase 4, Phase 5.
