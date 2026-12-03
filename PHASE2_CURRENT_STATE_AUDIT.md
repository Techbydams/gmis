# GMIS Phase 2 — Current State Audit & Phase 0/1 Dependency Reconciliation

**Date:** 2026-11-27  
**Branch:** `feat/phase-2-global-academic-structure` (branched from `integration/phase-0-phase-1` commit `a5749ef`)  
**Workspace:** `c:\Users\DAMS TECHNOLOGIES\Documents\GMIS-integration`

---

## 1. Executive Summary

Phase 0 (Security Stabilization & Live Schema Parity) and Phase 1 (Global Institution Onboarding, Categorization, Dedicated TLS Provisioning Worker & Platform Admin Flows) are integrated and verified on PostgreSQL 18 staging + TypeScript checks (`integration/phase-0-phase-1`, commit `a5749ef`).

Phase 2 transforms tenant databases and the `gmis-app` client from a Nigeria-centric, university-hardcoded academic portal into a global, multi-sector, multi-stage institution platform without breaking ESTAM University or weakening any Phase 0/1 security boundary.

This audit maps every existing Phase 0/1 contract, identifies concrete schema/runtime/UI gaps, and defines exact compatibility rules before any Phase 2 code or SQL is written.

---

## 2. Phase 0 & Phase 1 Interfaces Verified & Reused

### 2.1 Platform Master Database (`arbgvtpjcvfcckepdhef` / `0002_platform_phase1_onboarding_and_provisioning.sql`)

| Existing Object | Purpose | Phase 2 Reuse / Integration |
|---|---|---|
| `public.institution_categories` | Layer 1 Institution Sectors (`combined_k12`, `nursery`, `primary`, `junior_secondary`, `senior_secondary`, `university`, `polytechnic`, `college_of_education`, `vocational`, `professional`, `other`) | **Authoritative Layer 1 source.** Reused on Platform DB; mirrored cleanly into tenant `org_settings.institution_category` during provisioning & runtime `useInstitutionConfig()`. |
| `public.academic_structure_templates` | 9 pre-seeded global blueprints (`ng-university`, `ng-polytechnic`, `ng-coe`, `ng-k12-multilevel`, `bj-francophone-k12`, `uk-national`, `us-k12`, `vocational-institute`, `global-university`) holding `stages_seed`, `levels_seed`, `divisions_seed`, `periods_seed`, `grading_seed`, `blueprints_seed`, `terminology_seed`, `default_features`. | **Primary seed source.** Extended into provisioning worker `buildTenantSeedQueries()` AND mirrored into tenant-local `tenant_structure_presets` / RPC (`instantiate_academic_template`) so tenant admins can re-apply or customize presets without cross-DB privilege issues. |
| `public.organizations` & `public.org_public` view | Already stores `category_id`, `enabled_stages`, `country_code`, `currency_code`, `currency_minor_units`, `locale`, `timezone`, `default_language`, `date_format` (`security_invoker = false`, `SELECT` granted to `anon, authenticated, service_role`). | Extend `TenantContext.tsx` `select()` projection on `org_public` (currently omits localization/category/stages columns) and merge with tenant `org_settings_public`. |
| `public.org_feature_toggles` & `public.features` | Authoritative Master entitlement controls (`applicable_sectors`, `is_entitlement_gated`, `default_enabled`). | `TenantContext` + `lib/features.ts` remain single source of truth; Phase 2 stage/age-tier filtering only narrows *after* entitlement checks and never bypasses disabled modules. |

### 2.2 Tenant Database (`lwcwfofplegdgdsvwbus` / `0001_tenant_phase0_security_and_parity.sql`)

| Existing Object | Current Phase 0 Contract | Phase 2 Impact |
|---|---|---|
| `public.org_settings` & `public.org_settings_public` | View (`security_invoker = false`) currently projects `id, school_name, school_logo, school_address, school_phone, school_email, current_session, current_semester, allow_self_registration, registration_open, require_fee_before_reg, id_card_template, paystack_public_key, disabled_modules, updated_at`. | **Append** global config columns (`institution_category`, `enabled_stages`, `country_code`, `currency_code`, `currency_minor_units`, `locale`, `timezone`, `default_language`, `date_format`, `terminology_overrides`, `config`) to `org_settings` and strictly **append** to the end of `org_settings_public` so PostgreSQL `CREATE OR REPLACE VIEW` preserves live view column ordering. |
| `public.faculties` & `public.departments` | Public `SELECT` (active departments + faculties for signup/login); active-admin-only writes. | Retain intact for ESTAM backward compatibility; add nullable `division_id UUID REFERENCES public.academic_divisions(id) ON DELETE SET NULL`, backfill all existing `faculties`/`departments` into `academic_divisions` (depth 0 & depth 1), and add non-destructive sync triggers so legacy UI/API queries keep working alongside hierarchical `academic_divisions`. |
| `public.academic_sessions` & `public.semesters` | `academic_sessions` enforces `CHECK (end_year > start_year)`; `semesters` enforces `UNIQUE(session_id, name)` and contains `session_id, name, start_date, end_date, is_open, is_current`. RLS: active-admin write, authenticated read (or check `0001` read policy). | Drop strict `end_year > start_year` in favor of `end_year >= start_year` (single-calendar-year schools, e.g. US/calendar-year systems); evolve `semesters` (canonical period table per `GMIS_DATABASE_EVOLUTION.md` §4) with `period_type`, `sequence_order`, `stage_id`, `class_section_id`, `reg_open_at`, `reg_close_at`, `exam_start_date`, `exam_end_date`, `is_published`, plus validation triggers rejecting inverted dates and same-scope overlapping/duplicate periods while allowing independent stage timelines. |
| `public.courses` & `guard_course_lecturer_update()` | Enforces `courses_level_check` (`'100'..'600'`), `courses_semester_check` (`'first' | 'second' | 'both'`), `credit_units INT NOT NULL DEFAULT 3`. Guard trigger blocks non-admin modifications to `course_code, course_name, credit_units, department_id, level, semester, lecturer_id, session, is_active, published`. | **Unified Learning Unit model:** Evolve `courses` (no separate `subjects` table). Drop `courses_level_check` & `courses_semester_check`; set `credit_units` default `0`; add `unit_type`, `enrollment_mode` (`'cohort_assigned' | 'self_registration'`), `stage_id`, `level_id`, `division_id`, `programme_id`, `is_compulsory`, `subject_category`, `subject_combination`, `prerequisites`. Update `guard_course_lecturer_update()` so lecturers cannot mutate Phase 2 taxonomy/enrollment columns either. |
| `public.students`, `guard_student_self_update()`, `lookup_student_by_matric(TEXT)`, `register_student(...)` | `students` has `matric_number VARCHAR NOT NULL`, `students_level_check` (`'100'..'600'`), `students_mode_of_entry_check`. `guard_student_self_update()` blocks student self-updates to academic/status/balance columns. `lookup_student_by_matric(TEXT)` matches `matric_number`. `register_student(...)` validates `auth.uid()` / recent `auth.users` insert and creates `pending` student. | **Privacy invariant:** ZERO medical/allergies/emergency fields on `students` (reserved for Phase 4 `student_safety_profiles`). Add `admission_number VARCHAR UNIQUE`, generated `student_identifier` (`COALESCE(matric_number, admission_number)`), nullable `matric_number` (`DROP NOT NULL`), `stage_id`, `level_id`, `division_id`, `programme_id`, `class_section_id`, `preferred_language`. Drop `students_level_check` & `students_mode_of_entry_check`. Update `guard_student_self_update()` to lock `admission_number`, `stage_id`, `level_id`, `division_id`, `programme_id`, `class_section_id`. Extend `lookup_student_by_matric(TEXT)` to match `matric_number` OR `admission_number`. Extend `register_student(...)` cleanly using defaulted optional params (`DEFAULT NULL`) so all existing 12-arg callers remain 100% compatible. |
| `public.payment_gateways` / `public.payment_gateway_secrets` / `public.student_payments` / `initiate_student_payment` / `verify-payment` | Authoritative server-side fee lookup + Paystack/gateway verification. | **Untouchable security invariant.** Phase 2 only localizes UI presentation (`formatCurrency`, `toMinorUnits`/`fromMinorUnits`) and respects institution `currency_code` / `currency_minor_units`; zero changes to verification logic or payment RLS. |

---

## 3. Gaps Identified in Codebase vs. Phase 2 Requirements

### 3.1 Database & Provisioning Worker Gaps
1. **No 5-layer tenant academic hierarchy tables yet:** Missing `education_stages`, `academic_levels`, `academic_divisions`, `academic_programmes`, `programme_curricula`, `class_sections` (`uq_class_sections_cohort`), `student_enrollments`, `teaching_allocations`, and `student_preferred_language` / localization columns in `org_settings`.
2. **Legacy Nigerian University `CHECK` constraints block non-university tenants:** `students_level_check` (`100`–`600`), `courses_level_check` (`100`–`600`), `courses_semester_check` (`first`/`second`/`both`), `students_mode_of_entry_check` (`UTME`/`DE`/`Transfer`), `academic_sessions_years_check` (`end_year > start_year`), and `grading_system_point_check` (`grade_point 0..5`) block K-12, Benin trimesters, US 4.0/letter grades, UK Year 1–13, and single-year sessions.
3. **Worker omits Phase 2 migration & rich template seeding:** `workers/provisioning-worker/src/sql/tenantBaselineMigrations.ts` only loads `0000_tenant_canonical_baseline` + `0001_tenant_phase0_security_and_parity`; `workers/provisioning-worker/Dockerfile` only copies those two files; `provisionPipeline.ts` only seeds `org_settings` (without localization/terminology/category), `academic_sessions`, `semesters` (without `period_type`/`sequence_order`/`stage_id`), and `grading_system` (ignoring `stages_seed`, `levels_seed`, `divisions_seed`, `terminology_seed`).
4. **Hardcoded `'NGN'` in `initiate_student_payment()`:** `0001_tenant_phase0_security_and_parity.sql` line 1656 inserts hardcoded `'NGN'`. Phase 2 must read `COALESCE(o.currency_code, 'NGN')` from `org_settings` cleanly (while keeping server-side `fee_structure.amount` authoritative).

### 3.2 Internationalization, Formatting & Terminology Gaps (`gmis-app/`)
1. **Hardcoded currency (`₦` / `formatNaira`) across portals:** Present in `(admin)/fees.tsx`, `(admin)/paystack.tsx`, `(student)/payments.tsx`, `(parent)/payments.tsx`, `(parent)/dashboard.tsx`, and `lib/helpers.ts`. (0-decimal currencies like Benin `XOF` would render incorrectly with `₦` and 2 decimal assumptions.)
2. **Hardcoded dates/locales (`en-NG`, `en-GB`):** Direct `toLocaleDateString("en-NG")` / `toLocaleDateString("en-GB")` calls exist in `(admin)/approvals.tsx`, `(admin)/elections.tsx`, `(lecturer)/attendance.tsx`, `(lecturer)/handouts.tsx`, `(parent)/attendance.tsx`, `(parent)/calendar.tsx`, `(parent)/payments.tsx`, `(student)/dashboard.tsx`, `(student)/notifications.tsx`, `(student)/payments.tsx`, `(student)/profile.tsx`, `(student)/transcript.tsx`, `(student)/course-form.tsx`, `(student)/voting.tsx`, and `lib/helpers.ts`.
3. **No multi-language translation system (`en` / `fr`) or terminology engine:** `AppShell`, `Sidebar`, `BottomNav`, dashboards, `signup.tsx`, `login.tsx`, `students.tsx`, `bulk-import.tsx`, `courses.tsx`, `academic.tsx`, `sessions.tsx` hardcode `"Matric Number"`, `"Faculty"`, `"Department"`, `"Level"`, `"Semester"`, `"Courses"`, `"Lecturer"`, `"SUG Elections"`.
4. **Rigid Signup & Student Forms:** `signup.tsx` (`LEVELS = ["100", "200", "300", "400", "500"]`, `ENTRY_MODES = ["UTME", "DE", "Transfer"]`, mandatory `matricNo`, mandatory `department_id` & `level`) and `(admin)/students.tsx` / `(admin)/bulk-import.tsx` / `(admin)/idcards.tsx` assume Nigerian universities.

### 3.3 Security Guardrails Checked
- **Pre-auth read vs PII protection:** `education_stages`, `academic_levels`, `academic_divisions`, `academic_programmes`, and `org_settings_public` may be read pre-auth (`anon`) ONLY for non-PII active institutional taxonomy during signup/login. `class_sections`, `programme_curricula`, `student_enrollments`, and `teaching_allocations` MUST NOT be readable by `anon`; only active admins, assigned teachers (`teaching_allocations`/courses), enrolled students, and linked parents may read them per role.
- **`semesters` / `academic_sessions` RLS consistency:** Preserve admin write restriction and authenticated read (do NOT expose private draft schedule metadata to `anon`).

---

## 4. Compatibility Matrix & Decisions

1. **ESTAM Regression Guarantee:** When `institution_category = 'university'`, `country_code = 'NG'`, `currency_code = 'NGN'`, `locale = 'en-NG'`, `terminology_overrides = {}`:
   - UI renders `₦`, `DD/MM/YYYY`, `"Student"`, `"Lecturer"`, `"Course"`, `"Faculty"`, `"Department"`, `"Semester"`, `"Matric Number"`.
   - `100`–`500` levels and existing faculties/departments/courses/results/payments continue working with zero manual data repair.
2. **Legacy Views & Tables Preserved:** Do NOT rename or drop `faculties`, `departments`, `courses`, `semesters`, `academic_sessions`, `students`, or `lecturers`. Link & extend them non-destructively.
3. **No Medical Data on `students`:** Confirmed `students` remains strictly academic/identity/contact + `preferred_language`.
4. **Frozen `gmis/` Directory Untouched:** Zero edits under `gmis/`.
5. **Design System Compliance:** Every modified/new TSX file strictly uses `theme/tokens.ts`, `styles/shared.ts`, `<Text>`, `<Icon>`, and `useTheme()`.
