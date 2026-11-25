# GMIS Database Evolution Specification (`GMIS_DATABASE_EVOLUTION.md`) — v2.1

**Date:** 2026-11-25 (Refined Schema v2.1 — Cross-Document Aligned)  
**Target Databases:**
1. **Platform Master DB** (`arbgvtpjcvfcckepdhef`)
2. **Tenant Institutional DBs** (`lwcwfofplegdgdsvwbus` and all newly provisioned environments)

---

## 1. Migration & Compatibility Rules

1. **Non-Destructive `EXPAND → BACKFILL → DUAL-READ/WRITE → CUTOVER`:** Existing tertiary tables (`faculties`, `departments`, `courses`, `semesters`, `grading_system`, `students`, `lecturers`, `results`) remain intact and operational throughout evolution.
2. **Zero Unnecessary Table Duplication:**
   - Do **not** create separate `teachers` vs `lecturers` tables (`lecturers` is generalized with `staff_role`).
   - Do **not** create separate `subjects` vs `courses` tables (`courses` is generalized with `unit_type`, `enrollment_mode`).
   - Do **not** create separate `terms` vs `semesters` tables (`semesters` is generalized with `period_type`, `sequence_order`, `stage_id`).
   - **Do** explicitly separate **Divisions** (`academic_divisions`), **Programmes** (`academic_programmes`), **Classes & Sections** (`class_sections`), and **Sensitive Safety Data** (`student_safety_profiles`, never placed in `students`).

---

## 2. Platform Master Database Evolution (`arbgvtpjcvfcckepdhef`)

### 2.1 Existing Platform Tables — Modified

#### `organizations` (MODIFIED)
- **Add columns:**
  - `category_id UUID REFERENCES institution_categories(id)`
  - `enabled_stages TEXT[] NOT NULL DEFAULT ARRAY['undergraduate']`
  - `country_code CHAR(2) NOT NULL DEFAULT 'NG'`
  - `currency_code CHAR(3) NOT NULL DEFAULT 'NGN'`
  - `currency_minor_units SMALLINT NOT NULL DEFAULT 2`
  - `locale VARCHAR(16) NOT NULL DEFAULT 'en-NG'`
  - `timezone VARCHAR(64) NOT NULL DEFAULT 'Africa/Lagos'`
  - `default_language VARCHAR(16) NOT NULL DEFAULT 'en'`
  - `date_format VARCHAR(24) NOT NULL DEFAULT 'DD/MM/YYYY'`
  - `supabase_project_id VARCHAR`
  - `vault_service_key_id UUID` *(Encrypted reference in `vault.secrets`)*
  - `vault_db_pass_id UUID` *(Encrypted reference in `vault.secrets` for Provisioning Worker migrations)*
  - `hosting_mode VARCHAR NOT NULL DEFAULT 'managed_create' CHECK (hosting_mode IN ('managed_create','byo_verified'))`
  - `schema_version VARCHAR NOT NULL DEFAULT '1.0.0'`
  - `last_health_check_at TIMESTAMPTZ`
  - `last_health_status VARCHAR DEFAULT 'unknown'`
- **Status values:** Retain `('pending','approved','rejected','locked')` on `organizations.status`. Only transition `organizations.status = 'approved'` once provisioning succeeds (`institution_applications.status` reaches `'provisioned'` → `'active'`).
- **Security changes:**
  - Add explicit RLS policy on `organizations` granting `FOR SELECT, UPDATE` strictly to active `platform_admins` (`is_active = TRUE`) so `/(platform)/dashboard.tsx` can review `pending`/`rejected`/`locked` orgs without relaxing `REVOKE SELECT ON organizations FROM anon, authenticated`.
  - Nullify and eventually drop plaintext `supabase_service_key` after Vault backfill (`vault_service_key_id`); exclude Vault columns from client projections.
- **Update `org_public` view (`security_invoker = true` or safe column whitelist):** Expose `id, name, slug, logo_url, supabase_url, supabase_anon_key, status, type, category_id, enabled_stages, state, country, country_code, currency_code, currency_minor_units, locale, timezone, default_language, date_format` (`WHERE status = 'approved'`).

#### `organization_documents` (MODIFIED)
- Drop Nigerian-only `CHECK (document_type IN ('cac', 'nuc', 'letterhead'))` → allow configurable international doc keys (`VARCHAR NOT NULL`).
- Add `application_id UUID REFERENCES institution_applications(id)`, `verified BOOLEAN DEFAULT FALSE`, `verified_by UUID REFERENCES platform_admins(id)`, `verified_at TIMESTAMPTZ`, `notes TEXT`.
- Reconcile conflicting `platform-security-fixes.sql` vs `fix-org-registration-storage.sql` policies so pre-auth uploads succeed safely via validated `org-documents` storage bucket + `submit_institution_application()` linkage.

#### `features` (MODIFIED)
- Add `applicable_sectors TEXT[] DEFAULT ARRAY['all']`, `is_entitlement_gated BOOLEAN DEFAULT TRUE`, `default_enabled BOOLEAN DEFAULT TRUE`, `description TEXT`, `sort_order INT DEFAULT 0`.

### 2.2 New Platform Master Tables & State Machines

| Table | Purpose & Key Columns | Constraints / RLS |
| :--- | :--- | :--- |
| **`institution_categories`** | Configurable classifications (`id UUID PK`, `key VARCHAR UNIQUE`, `label`, `description`, `supports_multi_stage BOOLEAN DEFAULT FALSE`, `default_stages TEXT[]`, `default_template_id UUID`, `required_doc_types JSONB`, `is_active`, `sort_order`). *(Deferred FK on `default_template_id` added after `academic_structure_templates`.)* | Public `SELECT` (`is_active=TRUE`); Platform Admin `ALL`. |
| **`academic_structure_templates`** | Reusable country/sector blueprints (`id UUID PK`, `key VARCHAR UNIQUE`, `name`, `country_code`, `default_currency`, `default_locale`, `default_timezone`, `stages_seed JSONB`, `levels_seed JSONB`, `divisions_seed JSONB`, `periods_seed JSONB`, `grading_seed JSONB`, `blueprints_seed JSONB`, `terminology_seed JSONB`, `default_features TEXT[]`, `is_active`). | Public `SELECT` (`is_active=TRUE`); Platform Admin `ALL`. |
| **`institution_applications`** | Pre-provisioning application workflow (`id UUID PK`, `org_id UUID REFERENCES organizations(id)`, `name`, `proposed_slug VARCHAR`, `category_id FK`, `selected_stages TEXT[]`, `template_id FK`, `country_code`, `region_state`, `currency_code`, `currency_minor_units SMALLINT`, `locale`, `timezone`, `default_language`, `address`, `phone`, `website`, `admin_name`, `admin_email`, `admin_phone`, `status VARCHAR` CHECK IN `('draft','submitted','under_review','info_required','approved','rejected','provisioning','provision_failed','provisioned','active','suspended')`, `info_request_message`, `rejection_reason`, `reviewed_by UUID REFERENCES platform_admins(id)`, `reviewed_at`, `submitted_at`, `created_at`, `updated_at`). | Partial `UNIQUE(proposed_slug) WHERE status NOT IN ('rejected','draft')`; Platform Admin `ALL`; `anon`/`authenticated` `INSERT` allowed ONLY via `submit_institution_application()` RPC. |
| **`application_reviews`** | Immutable review history (`id UUID PK`, `application_id FK ON DELETE CASCADE`, `actor_uid UUID`, `from_status`, `to_status`, `notes TEXT`, `created_at`). | Platform Admin `ALL`. |
| **`provisioning_jobs`** | Idempotent state machine per application (`id UUID PK`, `application_id FK UNIQUE`, `org_id FK`, `idempotency_key VARCHAR UNIQUE`, `hosting_mode`, `status` CHECK IN `('queued','running','waiting_project_ready','completed','failed')`, `current_step VARCHAR`, `completed_steps TEXT[] DEFAULT '{}'`, `supabase_project_ref VARCHAR`, `external_request_id VARCHAR`, `attempt_count INT DEFAULT 0`, `heartbeat_at TIMESTAMPTZ`, `error_message TEXT`, `triggered_by UUID`, `started_at`, `completed_at`). | `UNIQUE(application_id)`; `UNIQUE(idempotency_key)`. Platform Admin `SELECT`; `service_role` writes. |
| **`provisioning_logs`** | Step telemetry (`id UUID PK`, `job_id FK ON DELETE CASCADE`, `step_name`, `level`, `message TEXT`, `metadata JSONB`, `created_at`). | Platform Admin `SELECT`; `service_role` `INSERT`. |
| **`tenant_health_checks`** | Monitoring pings (`id UUID PK`, `org_id FK ON DELETE CASCADE`, `checked_at`, `status`, `latency_ms INT`, `schema_version`, `error TEXT`). | Index `(org_id, checked_at DESC)`. Platform Admin `SELECT`. |

- **Unified State Transition Rules (`institution_applications.status` — 11 States):**
  - `draft` → `submitted`
  - `submitted` → `under_review` | `info_required` | `approved` | `rejected`
  - `under_review` → `info_required` | `approved` | `rejected`
  - `info_required` → `submitted` | `under_review` | `rejected`
  - `approved` → `provisioning` *(only on explicit Platform Admin `"Provision Portal"` click)*
  - `provisioning` → `provisioned` | `provision_failed`
  - `provision_failed` → `provisioning` *(retry adopts existing `provisioning_jobs` row; zero duplicate projects)* | `rejected`
  - `provisioned` → `active` *(sets linked `organizations.status = 'approved'`)*
  - `active` ↔ `suspended`

---

## 3. Tenant Institutional Database Evolution

### 3.1 Phase 0 Parity & Security Remediation (Existing Tenant Schema)
Before any structural expansion, `tenant-setup.sql` (and live tenant `lwcwfofplegdgdsvwbus` after verified backup + staging dry run) receives:
1. **`schema_migrations` table:** `(version VARCHAR PRIMARY KEY, description TEXT NOT NULL, checksum VARCHAR NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`.
2. **`payment_gateway_secrets` table:** `(gateway_id UUID PRIMARY KEY REFERENCES payment_gateways(id) ON DELETE CASCADE, vault_secret_id UUID, secret_payload_encrypted TEXT, updated_at TIMESTAMPTZ DEFAULT NOW())` with **RLS enabled and ZERO policies for `anon`/`authenticated`** (readable exclusively by `service_role` in `verify-payment` Edge Function). Remove/nullify `org_settings.paystack_secret_key` and gateway secrets from client-readable rows, exposing non-secret columns via `org_settings_public` / `payment_gateways_public`.
3. **Missing live objects:** `register_student(...)` RPC, `lookup_student_by_matric(p_matric TEXT)` RPC, `claim_institution_account(p_role TEXT)` RPC, `record_qr_attendance(...)` RPC, `initiate_student_payment(...)` RPC, `course_materials` table, `'rejected'` in `students_status_check`, `academic_calendar.is_published`, `student_payments.fee_structure_id`, `student_payments_amount_positive CHECK (amount > 0)`, and `results` score calculation trigger (`score = COALESCE(ca_score,0) + COALESCE(exam_score,0)`).
4. **Critical RLS Security Fixes (Strict Least-Privilege — Non-Weakening):**
   - `admin_users`: Replace `admins_can_insert WITH CHECK (auth.uid() IS NOT NULL)` with strict active `super_admin` check (`role = 'super_admin' AND is_active = TRUE`).
   - `students`: **Split `admin_all_students`**! Active `admin_users` get `FOR ALL`. Active `lecturers` get `FOR SELECT` **scoped strictly to students enrolled in courses/classes assigned to that lecturer** (`semester_registrations` / `courses.lecturer_id`). Parents get `FOR SELECT` where `parent_supabase_uid = auth.uid()` (migrated to `student_guardians` in Phase 5).
   - `results`: Add parent `FOR SELECT` (`published = TRUE AND student_id IN (owned wards)`); ensure lecturer `FOR ALL` validates course ownership AND `is_locked = FALSE AND published = FALSE`.
   - `attendance_records`: Add lecturer `FOR INSERT, UPDATE` scoped strictly to owned courses (`courses.lecturer_id`); add parent `FOR SELECT` scoped to wards; keep student QR check-in strictly inside `record_qr_attendance()` RPC (zero direct student `UPDATE` on `qr_codes`).
   - **`student_payments` (Anti-Fabrication Hardening):** Drop `student_manage_own_payments FOR ALL`. Grant students & guardians **`FOR SELECT` ONLY** (own/ward records). Grant **NO `INSERT`, `UPDATE`, or `DELETE` policy** to students/guardians on `student_payments`! Checkout initiation must call `initiate_student_payment(p_student_id, p_fee_structure_id, p_gateway)` (`SECURITY DEFINER`), which reads authoritative `fee_structure.amount` + `org_settings.currency_code` and inserts `'pending'` with CSPRNG `reference`. Only `service_role` inside `verify-payment` Edge Function updates `status` from `'pending'` to `'success'` / `'failed'`.
   - **`setup.tsx` Pre-Auth Activation:** Keep `SELECT`/`UPDATE` locked on `admin_users`, `lecturers`, and `students`; execute account claiming solely via `claim_institution_account(p_role TEXT)` after email confirmation.

---

### 3.2 Modified Existing Tenant Tables (Global Structure & i18n — Phases 1–6)

| Existing Table | Additions & Constraint Changes | Backward Compatibility & Privacy Rules |
| :--- | :--- | :--- |
| **`org_settings`** | Add: `institution_category VARCHAR DEFAULT 'university'`, `country_code CHAR(2) DEFAULT 'NG'`, `currency_code CHAR(3) DEFAULT 'NGN'`, `currency_minor_units SMALLINT DEFAULT 2`, `locale VARCHAR(16) DEFAULT 'en-NG'`, `timezone VARCHAR(64) DEFAULT 'Africa/Lagos'`, `default_language VARCHAR(16) DEFAULT 'en'`, `date_format VARCHAR(24) DEFAULT 'DD/MM/YYYY'`, `terminology_overrides JSONB DEFAULT '{}'`, `disabled_modules TEXT[] DEFAULT '{}'`, `daily_attendance_cutoff TIME DEFAULT '08:30:00'`, `enable_biometrics BOOLEAN DEFAULT FALSE`, `enable_rankings BOOLEAN DEFAULT FALSE`, `config JSONB DEFAULT '{}'`. | `paystack_secret_key` removed from client-readable views (`org_settings_public`) and migrated to `payment_gateway_secrets`. |
| **`academic_sessions`** | Add `cycle_type VARCHAR DEFAULT 'annual'`, `is_archived BOOLEAN DEFAULT FALSE`. Relax `CHECK (end_year > start_year)` → `CHECK (end_year >= start_year)`. | Existing `2024/2025` rows remain valid. |
| **`semesters`** *(Academic Periods)* | Add `period_type VARCHAR DEFAULT 'semester'` (`'term'\|'semester'\|'trimester'\|'quarter'\|'module'\|'custom'`), `sequence_order INT DEFAULT 1`, `stage_id UUID REFERENCES education_stages(id)` (`NULL` = institution-wide). | Keeps `semesters` table name; `admin/sessions.tsx` and existing queries continue working seamlessly. |
| **`faculties` & `departments`** | Add `division_id UUID REFERENCES academic_divisions(id)`. | Backfilled and trigger-synced into `academic_divisions` so tertiary queries never break. |
| **`students`** | 1. Drop `students_level_check` (`100..600`) & `students_mode_of_entry_check`.<br>2. Make `matric_number` nullable; add `admission_number VARCHAR UNIQUE` and `student_identifier VARCHAR` (generated `COALESCE(matric_number, admission_number)`).<br>3. Add `stage_id UUID REFERENCES education_stages(id)`, `level_id UUID REFERENCES academic_levels(id)`, `division_id UUID REFERENCES academic_divisions(id)`, `programme_id UUID REFERENCES academic_programmes(id)`, `class_section_id UUID REFERENCES class_sections(id)`.<br>4. Add **only** `preferred_language VARCHAR(16)`. **Do NOT add `medical_notes`, `allergies`, `blood_group`, or `emergency_contacts` to `students`; store all sensitive safety/medical data exclusively in `student_safety_profiles`.** | Existing `matric_number` and `level` (`'100'`) remain populated for university tenants; medical privacy preserved via separate RLS on `student_safety_profiles`. |
| **`lecturers`** *(Unified Educators)* | Add `staff_role VARCHAR DEFAULT 'lecturer'` (`'lecturer'\|'teacher'\|'class_teacher'\|'head_teacher'\|'assistant'`), `employment_type VARCHAR DEFAULT 'full_time'`, `hire_date DATE`, `qualification VARCHAR`, `division_id UUID REFERENCES academic_divisions(id)`, `stage_id UUID REFERENCES education_stages(id)`. | Reuses `lecturers` without creating a redundant `teachers` table. |
| **`courses`** *(Unified Learning Units)* | 1. Drop `courses_level_check` (`100..600`) & `courses_semester_check` (`first/second/third`).<br>2. Change `credit_units` default `0`.<br>3. Add `unit_type VARCHAR DEFAULT 'course'` (`'course'\|'subject'\|'module'`), `stage_id UUID REFERENCES education_stages(id)`, `level_id UUID REFERENCES academic_levels(id)`, `subject_category VARCHAR DEFAULT 'core'`, `enrollment_mode VARCHAR DEFAULT 'self_registration'`, `grading_scale_id UUID REFERENCES grading_scales(id)`, `assessment_blueprint_id UUID REFERENCES assessment_blueprints(id)`. | Preserves existing `course_code`, `course_name`, `department_id`, `lecturer_id`. |
| **`results`** | Add `period_id UUID REFERENCES semesters(id)`, `class_section_id UUID REFERENCES class_sections(id)`, `grading_scale_id UUID REFERENCES grading_scales(id)`, `assessment_breakdown JSONB DEFAULT '{}'`, `max_possible NUMERIC(6,2) DEFAULT 100`, `teacher_remark TEXT`. | Score rollup trigger populates `ca_score`, `exam_score`, `score`, `grade`, `grade_point`. |
| **`timetable`** | Add `class_section_id UUID REFERENCES class_sections(id)`, `room_id UUID REFERENCES rooms(id)`, `period_id UUID REFERENCES semesters(id)`, `is_exam BOOLEAN DEFAULT FALSE`. | Enables class-level timetables + conflict detection. |
| **`attendance_records`** | Make `course_id` **NULLABLE**; add `attendance_scope VARCHAR DEFAULT 'session'` (`'daily'\|'session'`), `class_section_id UUID REFERENCES class_sections(id)`, `source VARCHAR DEFAULT 'manual'` (`'manual'\|'qr'\|'biometric'\|'kiosk'`), `checked_in_at TIMESTAMPTZ`, `checked_out_at TIMESTAMPTZ`, `marked_by UUID`, `biometric_device_id UUID REFERENCES biometric_devices(id)`, `verification_ref VARCHAR`. Replace `UNIQUE(student_id, course_id, class_date)` with two partial unique indexes (`WHERE course_id IS NOT NULL` and `WHERE course_id IS NULL`). | Supports both K-12 daily roll-call and university per-lecture QR attendance. |
| **`grading_system`** | Drop `grading_system_point_check` (`0..5`); add `scale_id UUID REFERENCES grading_scales(id)`; replace `UNIQUE(grade)` with `UNIQUE(scale_id, grade)`. | Seamless compatibility with `grading_scales`. |
| **`announcements`** | Drop `level_100..level_600` CHECK; add `target_stage_id UUID REFERENCES education_stages(id)`, `target_level_id UUID REFERENCES academic_levels(id)`, `target_division_id UUID REFERENCES academic_divisions(id)`, `target_class_section_id UUID REFERENCES class_sections(id)`, `includes_guardians BOOLEAN DEFAULT FALSE`. | Allows targeting Nursery only, Grade 4A, or Parents. |
| **`student_payments`** | Add `currency_code CHAR(3) DEFAULT 'NGN'`, `fee_structure_id UUID REFERENCES fee_structure(id)`, `gateway VARCHAR`, `guardian_id UUID REFERENCES guardians(id)`, `receipt_url TEXT`, `gateway_payload_hash VARCHAR`, `verified_at TIMESTAMPTZ`, `CHECK (amount > 0)`. | Authoritative amount read from `fee_structure` on server RPC; client cannot `INSERT` or forge `'success'`. |

---

### 3.3 New Tenant Tables (Valid PostgreSQL Constraints & Restricted Safety Data)

#### A. 5-Layer Academic Structure Tables
1. **`education_stages`** (`id UUID PK`, `key VARCHAR UNIQUE NOT NULL`, `name VARCHAR NOT NULL`, `age_tier VARCHAR NOT NULL CHECK (age_tier IN ('early_childhood','child','teen','adult'))`, `default_grading_scale_id UUID REFERENCES grading_scales(id)`, `default_blueprint_id UUID` *(deferred FK added after `assessment_blueprints`)*, `terminology_overrides JSONB DEFAULT '{}'`, `sort_order INT NOT NULL`, `is_active BOOLEAN DEFAULT TRUE`, `created_at TIMESTAMPTZ DEFAULT NOW()`).
2. **`academic_levels`** (`id UUID PK`, `stage_id UUID NOT NULL REFERENCES education_stages(id) ON DELETE CASCADE`, `code VARCHAR UNIQUE NOT NULL`, `name VARCHAR NOT NULL`, `sort_order INT NOT NULL`, `next_level_id UUID REFERENCES academic_levels(id)`, `is_terminal BOOLEAN DEFAULT FALSE`, `is_active BOOLEAN DEFAULT TRUE`, `created_at TIMESTAMPTZ DEFAULT NOW()`).
3. **`academic_divisions`** (`id UUID PK`, `parent_id UUID REFERENCES academic_divisions(id) ON DELETE CASCADE`, `stage_id UUID REFERENCES education_stages(id)`, `division_type VARCHAR NOT NULL CHECK (division_type IN ('faculty','school','college','department','section','center','custom'))`, `name VARCHAR NOT NULL`, `code VARCHAR`, `head_staff_id UUID REFERENCES lecturers(id)`, `is_active BOOLEAN DEFAULT TRUE`, `created_at TIMESTAMPTZ DEFAULT NOW()`); partial unique index `CREATE UNIQUE INDEX uq_academic_divisions_code ON public.academic_divisions (code) WHERE code IS NOT NULL;`.
4. **`academic_programmes`** (`id UUID PK`, `division_id UUID REFERENCES academic_divisions(id) ON DELETE SET NULL`, `stage_id UUID NOT NULL REFERENCES education_stages(id)`, `code VARCHAR UNIQUE NOT NULL`, `name VARCHAR NOT NULL`, `award_title VARCHAR`, `duration_cycles INT`, `min_credits_to_graduate NUMERIC(6,2)`, `grading_scale_id UUID REFERENCES grading_scales(id)`, `is_active BOOLEAN DEFAULT TRUE`, `created_at TIMESTAMPTZ DEFAULT NOW()`).
5. **`programme_curricula`** (`id UUID PK`, `programme_id UUID NOT NULL REFERENCES academic_programmes(id) ON DELETE CASCADE`, `level_id UUID REFERENCES academic_levels(id)`, `course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE`, `period_sequence INT`, `is_compulsory BOOLEAN DEFAULT TRUE`, `subject_group VARCHAR`, `UNIQUE(programme_id, level_id, course_id)`).
6. **`class_sections`** (`id UUID PK`, `stage_id UUID NOT NULL REFERENCES education_stages(id)`, `level_id UUID NOT NULL REFERENCES academic_levels(id)`, `division_id UUID REFERENCES academic_divisions(id)`, `programme_id UUID REFERENCES academic_programmes(id)`, `session_id UUID NOT NULL REFERENCES academic_sessions(id)`, `name VARCHAR NOT NULL`, `section_label VARCHAR`, `display_name VARCHAR GENERATED ALWAYS AS (TRIM(name || ' ' || COALESCE(section_label, ''))) STORED`, `capacity INT`, `homeroom_teacher_id UUID REFERENCES lecturers(id)`, `room_id UUID REFERENCES rooms(id)`, `next_class_section_id UUID REFERENCES class_sections(id)`, `is_active BOOLEAN DEFAULT TRUE`, `created_at TIMESTAMPTZ DEFAULT NOW()`).
   - **Valid Expression Uniqueness (Index — NOT table-level constraint):**
     ```sql
     CREATE UNIQUE INDEX uq_class_sections_cohort
       ON public.class_sections (session_id, level_id, LOWER(name), COALESCE(LOWER(section_label), ''));
     ```
7. **`student_enrollments`** (`id UUID PK`, `student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE`, `session_id UUID NOT NULL REFERENCES academic_sessions(id)`, `stage_id UUID NOT NULL REFERENCES education_stages(id)`, `level_id UUID NOT NULL REFERENCES academic_levels(id)`, `division_id UUID REFERENCES academic_divisions(id)`, `programme_id UUID REFERENCES academic_programmes(id)`, `class_section_id UUID REFERENCES class_sections(id)`, `status VARCHAR NOT NULL DEFAULT 'active' CHECK (status IN ('active','promoted','repeated','transferred','graduated','withdrawn'))`, `enrolled_at TIMESTAMPTZ DEFAULT NOW()`, `completed_at TIMESTAMPTZ`, `UNIQUE(student_id, session_id)`).
8. **`teaching_allocations`** (`id UUID PK`, `lecturer_id UUID NOT NULL REFERENCES lecturers(id) ON DELETE CASCADE`, `course_id UUID REFERENCES courses(id) ON DELETE CASCADE`, `class_section_id UUID REFERENCES class_sections(id) ON DELETE CASCADE`, `session_id UUID REFERENCES academic_sessions(id)`, `period_id UUID REFERENCES semesters(id)`, `allocation_role VARCHAR NOT NULL DEFAULT 'subject_teacher' CHECK (allocation_role IN ('class_teacher','subject_teacher','lead_lecturer','co_lecturer'))`, `is_active BOOLEAN DEFAULT TRUE`, `created_at TIMESTAMPTZ DEFAULT NOW()`, `CHECK (course_id IS NOT NULL OR class_section_id IS NOT NULL)`).

#### B. Configurable Grading, Assessment, Progression & Report Cards
9. **`grading_scales` & `grading_scale_bands`** (supports `gpa`, `percentage`, `letter`, `competency`, `pass_fail`, `max_points`, `pass_threshold`, `show_class_rank BOOLEAN DEFAULT FALSE`).
10. **`assessment_blueprints` & `assessment_components`** (weighted CA components: `Homework`, `Quiz`, `Practical`, `Midterm`, `Exam` referencing `grading_scales` & `education_stages`).
11. **`assessment_scores`** (`student_id`, `course_id`, `component_id`, `session`, `semester`, `raw_score`, `max_score`).
12. **`report_cards` & `report_card_items`** (published period snapshots, attendance summaries, comments, opt-in rank, promotion status, PDF URL).
13. **`student_progression_rules` & `student_progression_logs`** (rule-based promotion criteria and immutable audit log).

#### C. K-12 Operations, Multi-Guardian, Safety & Biometrics
14. **`rooms`** (`id UUID PK`, `name`, `code VARCHAR UNIQUE`, `building`, `capacity INT`, `room_type`, `is_active BOOLEAN DEFAULT TRUE`).
15. **`assignments` & `assignment_submissions`**.
16. **`staff_attendance_records`** (references `lecturers(id)`).
17. **`guardians`, `student_guardians`, `guardian_verification_tokens`** (M:N child links, verification token hashes, and 5 permission flags: `can_view_academics`, `can_view_attendance`, `can_view_fees`, `can_make_payments`, `can_message_teachers`, plus `is_primary`, `is_emergency_contact`, `pickup_authorized`).
18. **`student_safety_profiles`** *(Dedicated Restricted Table — Never on `students`)*: `student_id UUID PRIMARY KEY REFERENCES students(id) ON DELETE CASCADE`, `medical_notes TEXT`, `allergies TEXT`, `blood_group VARCHAR`, `emergency_contacts JSONB DEFAULT '[]'`, `updated_at TIMESTAMPTZ DEFAULT NOW()`. Accessible strictly via RLS to active `admin_users`, assigned `homeroom_teacher_id`, and verified `is_primary`/`is_emergency_contact` guardians.
19. **`guardian_teacher_messages`** (`guardian_id`, `lecturer_id`, `student_id`, body, timestamps).
20. **`biometric_devices`, `biometric_enrollments`, `biometric_attendance_logs`** (opaque `hardware_user_ref` + `hmac_secret_hash`; zero raw biometric templates).

---

## 4. Authoritative Table Creation Order & Foreign-Key Dependencies

### 4.1 Platform Master DB (`arbgvtpjcvfcckepdhef`) Dependency Order
1. **Extensions:** `pgcrypto`, `supabase_vault` (if not enabled).
2. **Independent Root Tables:** `institution_categories` *(without `default_template_id` FK initially)*, `academic_structure_templates`, `features`, `platform_admins`, `subscription_plans`.
3. **Deferred Circular FK:** `ALTER TABLE institution_categories ADD CONSTRAINT fk_cat_default_template FOREIGN KEY (default_template_id) REFERENCES academic_structure_templates(id);`
4. **Core Registry & Application Tables:** `organizations` (with `category_id` FK), `institution_applications` (→ `organizations`, `institution_categories`, `academic_structure_templates`, `platform_admins`).
5. **Dependent Children:** `organization_documents` (→ `organizations`, `institution_applications`, `platform_admins`), `application_reviews` (→ `institution_applications`), `provisioning_jobs` (→ `institution_applications`, `organizations`), `org_feature_toggles` (→ `organizations`, `features`), `org_payments` (→ `organizations`, `subscription_plans`), `tenant_health_checks` (→ `organizations`), `audit_logs` (→ `platform_admins`).
6. **Leaf Telemetry:** `provisioning_logs` (→ `provisioning_jobs`).
7. **Views & RPCs:** `org_public`, `org_public_features`, `check_slug_available`, `submit_institution_application`, `get_tenant_features`, `provision_org_features`, `platform_admins` `SELECT/UPDATE` policies on `organizations`.

### 4.2 Tenant Institutional DB Execution Order (Topological Waves)
| Wave | Phase | Objects Created / Altered | Foreign Keys Satisfied by Earlier Waves |
| :--- | :--- | :--- | :--- |
| **Wave 0** | **Phase 0 Baseline** | `schema_migrations`; baseline 34 tables + `course_materials` + `payment_gateway_secrets` (→ `payment_gateways`); missing cols (`rejected` check, `academic_calendar.is_published`, `student_payments.fee_structure_id`, `amount > 0`); `org_settings_public` / `payment_gateways_public` views; Phase 0 triggers & `SECURITY DEFINER` RPCs; strict Phase 0 RLS policies. | Self-contained on baseline schema. |
| **Wave 1** | **Global Dimensions** | `grading_scales`, `rooms`, `biometric_devices`, `guardians`. | None (independent roots). |
| **Wave 2** | **Stages & Blueprints** | `grading_scale_bands` (→ `grading_scales`); `education_stages` (→ `grading_scales`, `default_blueprint_id` nullable without FK yet); `assessment_blueprints` (→ `grading_scales`, `education_stages`). | `grading_scales`, `education_stages`. |
| **Wave 3** | **Deferred Stage FK + Hierarchy Roots** | `ALTER TABLE education_stages ADD CONSTRAINT fk_stage_default_blueprint FOREIGN KEY (default_blueprint_id) REFERENCES assessment_blueprints(id);`<br>`academic_levels` (→ `education_stages`, self-FK); `assessment_components` (→ `assessment_blueprints`); `academic_divisions` (→ `education_stages`, `lecturers`, self-FK). | `assessment_blueprints`, `education_stages`, `lecturers`. |
| **Wave 4** | **Programmes & Class Cohorts** | `academic_programmes` (→ `academic_divisions`, `education_stages`, `grading_scales`); `class_sections` (→ `education_stages`, `academic_levels`, `academic_divisions`, `academic_programmes`, `academic_sessions`, `lecturers`, `rooms`, self-FK) + `CREATE UNIQUE INDEX uq_class_sections_cohort`. | `academic_divisions`, `academic_programmes`, `academic_levels`, `academic_sessions`, `lecturers`, `rooms`. |
| **Wave 5** | **Alter Existing Entities & Enrollment Maps** | Extend `org_settings`, `academic_sessions`, `semesters` (→ `education_stages`), `faculties`/`departments` (→ `academic_divisions`), `lecturers` (→ `academic_divisions`, `education_stages`), `courses` (→ `education_stages`, `academic_levels`, `grading_scales`, `assessment_blueprints`), `students` (→ `education_stages`, `academic_levels`, `academic_divisions`, `academic_programmes`, `class_sections`, `preferred_language` only); create `programme_curricula`, `student_enrollments`, `teaching_allocations`, `student_progression_rules`. | `class_sections`, `academic_programmes`, `courses`, `students`, `semesters`. |
| **Wave 6** | **Operations, Guardians, Safety & Biometrics** | Extend `results`, `timetable`, `attendance_records` (+ partial unique indexes), `grading_system`, `announcements`, `student_payments` (→ `fee_structure`, `guardians`); create `assessment_scores`, `report_cards`, `report_card_items`, `student_progression_logs`, `assignments`, `assignment_submissions`, `staff_attendance_records`, `student_guardians`, `guardian_verification_tokens`, `student_safety_profiles` (→ `students`), `guardian_teacher_messages`, `biometric_enrollments`, `biometric_attendance_logs`. | All Wave 0–5 tables exist before leaf foreign keys attach. |

---

## 5. Authoritative `SECURITY DEFINER` Function Registry

**Universal Rule:** Every `SECURITY DEFINER` function across Platform DB and Tenant DB MUST declare `SECURITY DEFINER SET search_path = public, pg_catalog`, perform explicit authentication/authorization & input checks at function entry, revoke public access (`REVOKE ALL ON FUNCTION ... FROM PUBLIC`), and grant `EXECUTE` only to minimum required roles.

| Database | Canonical Function Signature | Auth, Email Verification & Business Validation | `search_path` & `EXECUTE` Grants |
| :--- | :--- | :--- | :--- |
| **Platform** | `check_slug_available(p_slug TEXT) RETURNS BOOLEAN` | Validates slug regex `^[a-z0-9-]{3,48}$`; checks `organizations.slug` + active `institution_applications.proposed_slug`. Returns boolean only (zero org rows leaked). | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO anon, authenticated;` |
| **Platform** | `submit_institution_application(p_payload JSONB) RETURNS JSONB` | Validates required fields, `check_slug_available`, valid `category_id` & `selected_stages`; ignores caller-supplied `status`/`org_id`/`reviewed_by`; forces `status = 'submitted'`; verifies uploaded doc paths sit under `org-documents/`. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO anon, authenticated;` |
| **Platform** | `get_tenant_features(p_org_id UUID) RETURNS TABLE(feature_key TEXT, is_enabled BOOLEAN)` | Verifies `p_org_id` belongs to an `'approved'` organization in `organizations`; rejects unapproved org IDs (`0` rows). Returns non-sensitive flags only. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO anon, authenticated;` |
| **Platform** | `provision_org_features(p_org_id UUID) RETURNS VOID` | Executable ONLY when `pg_trigger_depth() > 0` OR caller is active `platform_admins` (`is_active = TRUE`) OR `auth.role() = 'service_role'`. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated, service_role;` |
| **Tenant** | `lookup_student_by_matric(p_matric TEXT) RETURNS TEXT` | Normalizes `p_matric`; matches active/pending student by `matric_number` (or `student_identifier`); returns **email address ONLY** (no name/GPA/phone/address) for login & password reset. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO anon, authenticated;` |
| **Tenant** | `register_student(...) RETURNS JSONB` | Requires `auth.uid() IS NOT NULL`; binds `supabase_uid = auth.uid()` (never accepts mismatched caller UID); verifies email matches Auth JWT/user; forces `status = 'pending'`. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;` |
| **Tenant** | **`claim_institution_account(p_role TEXT) RETURNS JSONB`** | 1. Requires `auth.uid() IS NOT NULL`.<br>2. Queries `auth.users` (`email, email_confirmed_at`) where `id = auth.uid()`; requires `email IS NOT NULL AND email_confirmed_at IS NOT NULL` (blocks unverified signups from hijacking accounts!).<br>3. Validates `p_role IN ('admin','lecturer','parent','student')` strictly.<br>4. Claims ONLY pre-registered unclaimed record matching `lower(email) = lower(verified_email)` where `supabase_uid IS NULL` (`parent_supabase_uid IS NULL` for `'parent'`) and record is active (`is_active = TRUE` / `status != 'rejected'`). Never inserts new rows or escalates `role`. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;` |
| **Tenant** | `record_qr_attendance(p_qr_id UUID, p_course_id UUID, p_class_date DATE, p_device_id TEXT) RETURNS JSONB` | Requires `auth.uid() IS NOT NULL` mapped to an active `student` enrolled in `p_course_id`; verifies active non-expired `qr_codes` row matching `p_course_id` & `p_class_date`; enforces per-device & per-student uniqueness; atomically writes `attendance_records` and increments `qr_codes.used_count`. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;` |
| **Tenant** | `initiate_student_payment(p_student_id UUID, p_fee_structure_id UUID, p_gateway TEXT) RETURNS JSONB` | Requires `auth.uid() IS NOT NULL`; verifies caller is the student (`students.supabase_uid = auth.uid()`) OR authorized parent/guardian (`parent_supabase_uid = auth.uid()` / `can_make_payments = TRUE`); reads authoritative `fee_structure.amount > 0` & `org_settings.currency_code` on server (ignores any client amount); generates CSPRNG `reference` and inserts `student_payments` with forced `status = 'pending'`. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;` |
| **Tenant** | `calculate_gpa(p_student_id UUID, p_session VARCHAR, p_semester VARCHAR)` | Requires `auth.uid() IS NOT NULL` and caller authorized for `p_student_id` (active admin, own student, assigned lecturer, or authorized parent/guardian); computes weighted GPA cleanly. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;` |
| **Tenant** *(Phase 5)* | `claim_guardian_with_token(p_token TEXT) RETURNS JSONB` | Requires `auth.uid() IS NOT NULL` + confirmed email; validates SHA-256 hash of single-use unexpired `guardian_verification_tokens`; binds `guardians.supabase_uid = auth.uid()` and marks token consumed. | `SET search_path = public, pg_catalog`; `REVOKE ALL FROM PUBLIC; GRANT EXECUTE TO authenticated;` |
