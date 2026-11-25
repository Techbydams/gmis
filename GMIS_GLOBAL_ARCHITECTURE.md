# GMIS Global Architecture Specification (`GMIS_GLOBAL_ARCHITECTURE.md`) — v2.1

**Date:** 2026-11-25 (Refined Architecture v2.1 — Cross-Document Aligned)  
**Target Stack:** Expo SDK 54 + React Native Web + Expo Router v6 + TypeScript + NativeWind + Supabase (PostgreSQL, Auth, Storage, Edge Functions, Vault) + Dedicated Provisioning Worker (Node.js 22 LTS + `pg`) + Vercel + EAS.

---

## Summary of Architectural Refinements (v2.1 Decisions)

1. **Multi-Stage Institution Classification:** Replaced single-sector-per-tenant assumption with an explicit **5-Layer Classification & Academic Taxonomy** (`Institution Category` → `Educational Stages & Levels` → `Academic Divisions` → `Academic Programmes` → `Classes & Sections`), enabling a single institution (e.g., Nursery + Primary + JSS + SSS, or University UG + PG) to run all stages in **one tenant database and portal**.
2. **Early Internationalization (Phase 1–2):** Moved configurable Countries, Currencies (including 0-decimal currencies like `XOF`), Time Zones, Languages, Date/Number formats, Calendars, and Grading Conventions into Phases 1–2 via DB-driven `org_settings` + `Intl` runtime wrappers and layered `i18n` dictionaries—with zero country-specific branches.
3. **Expanded Phase 0 Security Hardening & Production Safety:** Added strict non-weakening RLS remediations for Parent isolation, Lecturer course/class scoping, Student record protection (`claim_institution_account`, `record_qr_attendance`, `lookup_student_by_matric`, `register_student`), Registration authorization, Feature-toggle enforcement, `tenant-setup.sql` synchronization, Tamper-proof Server-Side Payment Creation & Verification (`initiate_student_payment` RPC + `verify-payment` Edge Function), Platform Admin Vault/Auth hardening, and mandatory Pre/Post Production-Safety checks (live DB verification, verified backups, staging/clone dry runs, paired rollback SQL, pre/post ESTAM workflow tests).
4. **Validated Automated Provisioning Architecture:** Replaced long-running monolithic Edge Function execution with a **Control-Plane Dispatcher (`provision-institution` Edge Function) + Dedicated Secure Provisioning Worker (`pg` over verified TLS Supavisor session pooler `5432`)**, standardized canonical secrets (`SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, `SUPABASE_DEFAULT_REGION`, `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`, `PROVISIONING_WORKER_URL`, `PROVISIONING_WORKER_SIGNING_SECRET`, `PROVISIONING_EMAIL_API_KEY`), unified 11-state `institution_applications` state machine (including `provision_failed`), Vault credential encryption, step-checkpointed recovery, duplicate-project prevention, and BYO-Supabase support.
5. **Non-Duplicating Global Academic & Safety Model:** Consolidated Educators (`lecturers`), Learning Units (`courses`), and Academic Periods (`semesters`) while separating `academic_divisions`, `academic_programmes`, and `class_sections`, keeping sensitive medical/emergency records strictly isolated in `student_safety_profiles` (never in `students`).

---

## 1. Institution Classification & 5-Layer Academic Model

### 1.1 Supporting Multi-Level Institutions in One Tenant
An institution such as *"Greenfield International Academy"* (operating Nursery, Primary, Junior Secondary, and Senior Secondary) or *"ESTAM University"* (operating Foundation, Undergraduate, and Postgraduate) registers **once**, receives **one subdomain** (e.g., `greenfield.gmis.app`), and operates **one isolated tenant database**.

Rather than branching UI or DB tables per institution type, GMIS strictly separates five distinct concepts:

| Layer | Entity / Table | Scope | Examples across Sectors | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **1. Institution Category** | `institution_categories` (Platform) + `org_settings.institution_category` (Tenant) | Whole Tenant | `multi_level_school`, `early_years`, `primary`, `junior_secondary`, `senior_secondary`, `university`, `polytechnic`, `college_of_education`, `vocational`, `professional_training`, `custom` | Controls registration verification docs, billing plan defaults, default capability presets, and starter academic templates. |
| **2. Educational Stages & Levels** | `education_stages` → `academic_levels` | Tenant-wide ordered stages & grades | **Stages:** `Early Years`, `Primary`, `Junior Secondary`, `Senior Secondary`, `ND`, `HND`, `NCE`, `Undergraduate`, `Postgraduate`, `Vocational`.<br>**Levels:** `Nursery 1–3`, `Primary 1–6`, `JSS 1–3`, `SS 1–3`, `Reception`, `Year 1–13`, `Grade K–12`, `100L–600L`, `ND1–ND2`, `HND1–HND2`. | Defines student progression order (`next_level_id`), **per-stage** grading scales, assessment blueprints, period schedules, and **per-stage `age_tier`** (e.g., Nursery/Primary pupils inside a K-12 tenant never see teen/adult Social/Voting modules). |
| **3. Academic Divisions** | `academic_divisions` (self-referencing tree via `parent_id`) | Administrative / Organizational hierarchy | **University:** `Faculty of Science` → `Dept. of Computer Science`.<br>**Polytechnic:** `School of Engineering` → `Dept. of Electrical Eng`.<br>**Combined K-12:** `Primary School Section` (linked to Primary stage), `Secondary School Section`.<br>**Vocational:** `School of Culinary & Hospitality`. | Organizes administrative ownership, department/section heads, staff/lecturer home units, and programme sponsorship. |
| **4. Academic Programmes** | `academic_programmes` + `programme_curricula` | Credential / Curriculum Pathway | **University:** `B.Sc. Computer Science`, `M.Sc. AI`.<br>**Polytechnic:** `ND Accountancy`, `HND Computer Science`.<br>**College of Ed:** `NCE Biology / Chemistry`.<br>**Secondary/High School:** `Senior Secondary Science Track`, `Arts Track`, `GCSE STEM`, `AP Honors`.<br>**Vocational:** `NABTEB Solar Technician`.<br>*(Optional/nullable for Primary & Nursery).* | Defines award title, duration, graduation credit/pass requirements, and curriculum mapping (`programme_curricula`: which courses/subjects are compulsory vs. elective at each `level_id`). |
| **5. Classes & Sections (Arms)** | `class_sections` (unique cohort index via `uq_class_sections_cohort`) | Teaching / Homeroom Cohort per Session | **Primary/Secondary:** Class `Primary 4` / Section `A` (`Primary 4A`), `JSS 2 Gold`, `Year 7 Red`, `11th Grade Homeroom B`.<br>**Vocational:** `Batch 2026-Q1 Group A`.<br>**Tertiary (Optional):** `100L CSC Tutorial Group A`. | Governs physical classroom placement, seat `capacity`, `homeroom_teacher_id`, daily roll-call attendance, class timetables, and report card grouping. |

### 1.2 Relational Blueprint (Summary)
- `education_stages (1) ──► (M) academic_levels` (`next_level_id` forms linked progression chain within/across stages).
- `academic_divisions (1) ──► (M) academic_divisions` (optional parent-child hierarchy, e.g., Faculty → Department, optional `stage_id`).
- `academic_programmes` references `division_id` (optional) and `stage_id`.
- `class_sections` references `level_id` (required), `session_id` (required), `division_id` (optional), `programme_id` (optional), `room_id`, `homeroom_teacher_id`, and `next_class_section_id`, enforced via `CREATE UNIQUE INDEX uq_class_sections_cohort` (see `GMIS_DATABASE_EVOLUTION.md`).
- `students` references `level_id`, `division_id` (e.g. Department or School Section), `programme_id` (optional for K-8), and active `class_section_id` (tracked historically via `student_enrollments`). Sensitive medical/emergency attributes live exclusively in `student_safety_profiles`.
- `courses` (unified Learning Units: `unit_type = 'subject' | 'course' | 'module'`) connect to programmes via `programme_curricula` and to teachers/classes via `teaching_allocations`.

---

## 2. Institution-Level Internationalization (i18n / l10n) Architecture

Internationalization moves into **Phase 1 (Platform Schema & Registration)** and **Phase 2 (Tenant Runtime & UI Formatters)** so no feature built later accumulates `NGN` / `en-NG` / Nigerian-only debt.

### 2.1 Configuration Schema (Zero Country-Specific App Branches)
Every institution stores a unified localization & convention block in Master DB (`organizations` + `org_public`) and Tenant DB (`org_settings`):

| Setting Category | Columns / Config Structure | Example (Nigeria K-12) | Example (Benin Univ.) | Example (UK Academy) | Example (US High School) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Country & Region** | `country_code`, `region_state` | `NG`, `Lagos` | `BJ`, `Littoral` | `GB`, `Greater London` | `US`, `Texas` |
| **Currency & Minor Units** | `currency_code`, `currency_minor_units` | `NGN`, `2` (kobo) | `XOF`, `0` (no centimes) | `GBP`, `2` (pence) | `USD`, `2` (cents) |
| **Time Zone** | `timezone` (IANA) | `Africa/Lagos` | `Africa/Porto-Novo` | `Europe/London` | `America/Chicago` |
| **Language** | `default_language`, `supported_languages[]` | `en`, `['en']` | `fr`, `['fr','en']` | `en`, `['en']` | `en`, `['en','es']` |
| **Locale & Formats** | `locale`, `date_format`, `number_format` | `en-NG`, `DD/MM/YYYY` | `fr-BJ`, `DD/MM/YYYY` | `en-GB`, `DD/MM/YYYY` | `en-US`, `MM/DD/YYYY` |
| **Academic Calendar** | `semesters` (`period_type`, `sequence_order`) | `term` (1st, 2nd, 3rd) | `semester` (S1, S2) | `term` (Autumn, Spring, Summer) | `semester` / `quarter` |
| **Grading Conventions** | `grading_scales` + `assessment_blueprints` | 100% + A–F / WAEC | 0–20 French/LMD scale | GCSE 9–1 / A*–E | 4.0 GPA + A+–F |

### 2.2 Runtime Localization Layer (`lib/i18n/`)
1. **`LocalizationProvider` (inside `TenantProvider` / `AppShell`):**
   - Loads `org_settings` localization fields + user-preferred `language` (`AsyncStorage` + profile preference).
2. **Pure `Intl` Formatters (`lib/formatters.ts`):**
   - `formatCurrency(amount, { currency_code, locale })`: Handles 0-decimal (`XOF`) and 2-decimal (`NGN`, `USD`, `GBP`) display cleanly. Payment gateway adapter converts amounts to gateway smallest unit using `Math.round(amount * (10 ** currency_minor_units))` instead of hardcoded `* 100`.
   - `formatDate(dateInput, { locale, timezone, date_format })`: Ensures timetables, exam dates, and attendance logs format accurately in the institution's `timezone`, avoiding UTC midnight off-by-one bugs.
   - `formatNumber(value, { locale, decimals })`: Respects regional decimal/thousands separators (`1,234.50` vs `1 234,50`).
3. **Layered Translation & Terminology Resolution (`useT()` + `useTerminology()`):**
   - **UI strings:** Resolved from static typed locale dictionaries (`locales/en.json`, `locales/fr.json`, etc.) using key paths (e.g., `t('results.published')`).
   - **Academic domain terms:** Resolved from `org_settings.terminology_overrides` / `education_stages.terminology` (e.g., `term('unit_plural')` → `"Courses"` or `"Subjects"`; `term('period_singular')` → `"Semester"` or `"Term"`; `term('learner_singular')` → `"Student"` or `"Pupil"`).

---

## 3. Automated Tenant Supabase Provisioning Architecture

### 3.1 Execution Environment Validation: Edge Functions vs. Dedicated Secure Provisioning Worker
**Evaluation Result:** Running the entire multi-step provisioning pipeline directly inside a single **Supabase Edge Function (Deno isolate)** is **unsuitable and unsafe for production**, for three verified technical reasons:
1. **Wall-Clock / Idle Timeout Risk:** Provisioning a brand-new Supabase project (`POST /v1/projects` + polling `GET /v1/projects/{ref}` until `ACTIVE_HEALTHY`) routinely takes **90–240+ seconds** before DDL migrations even begin. Deno Edge Functions impose strict per-request idle/CPU wall-clock ceilings (~150s–400s depending on plan/runtime), creating severe risk of mid-migration termination and half-initialized tenant schemas.
2. **Direct PostgreSQL Wire Protocol & Transactional DDL Stability:** Fresh Supabase projects have no PostgREST `exec_sql` RPC—schema bootstrap **must** execute ordered transactional DDL (`BEGIN ... COMMIT`, advisory locks, SHA-256 `schema_migrations` checks) over the PostgreSQL wire protocol. Long-lived raw TCP sockets inside short-lived Edge isolates are constrained and risk IPv6 routing failures to direct `db.{ref}.supabase.co:5432` hosts.
3. **Reserved Edge Function Secret Prefix Constraints:** Supabase Edge Runtime reserves `SUPABASE_*` environment variables, whereas an isolated backend worker can hold `SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, and `SUPABASE_DEFAULT_REGION` completely separated from public Edge HTTP endpoints.

**Approved Production Architecture (Split Control Plane + Dedicated Secure Worker):**
- **Control Plane — `provision-institution` Edge Function (Lightweight Dispatcher, `< 2s` runtime):**
  - Verifies caller JWT belongs to active `platform_admins`, verifies `application.status IN ('approved', 'provision_failed')`, atomically acquires `provisioning_jobs` lock (`UNIQUE(application_id)`), transitions `institution_applications.status = 'provisioning'`, signs a short-lived HMAC-SHA256 dispatch token using `PROVISIONING_WORKER_SIGNING_SECRET`, triggers the Dedicated Provisioning Worker over HTTPS, and immediately returns `202 Accepted` (`{ job_id, status }`).
- **Data Plane — Dedicated Secure Provisioning Worker (Containerized Node.js 22 LTS + `pg` service on Cloud Run Jobs / Fly.io Machines / ECS Task):**
  - **Execution Budget:** Up to 15–30 minutes isolated runtime, with periodic `heartbeat_at` updates to `provisioning_jobs`.
  - **Verified Secure PostgreSQL Connections:** Connects via IPv4-compatible **Supavisor Session Pooler** (`aws-0-{region}.pooler.supabase.com:5432` with `user = postgres.{ref}`, supporting transactional DDL + `pg_advisory_lock`) enforcing strict TLS verification (`ssl: { rejectUnauthorized: true, ca: supabaseRootCA }`), immediately asserting `SELECT ssl_is_used() = TRUE` before running any DDL.
  - **Deterministic Checkpointed Migrations:** Acquires `pg_advisory_lock`, creates `public.schema_migrations (version, description, checksum, applied_at)`, validates SHA-256 checksums of ordered SQL scripts, executes each unapplied migration in `BEGIN ... COMMIT`, and records step checkpoints in `provisioning_jobs.completed_steps`.

### 3.2 Canonical Secret Registry (Standardised Across All Docs)
*(Note: `SUPABASE_MANAGEMENT_TOKEN` supersedes legacy `SUPABASE_MANAGEMENT_API_KEY`, and `PROVISIONING_EMAIL_API_KEY` supersedes legacy `SMTP_*` drafted in `AUTOMATION-PROPOSAL.md`.)*

| Canonical Secret Name | Owner Component(s) | Privilege Scope & Usage |
| :--- | :--- | :--- |
| **`PLATFORM_SUPABASE_URL`** | Edge Functions + Provisioning Worker | Master Supabase project URL (`https://arbgvtpjcvfcckepdhef.supabase.co`). |
| **`PLATFORM_SERVICE_ROLE_KEY`** | `provision-institution` Edge Function + Provisioning Worker | Master `service_role` key for `provisioning_jobs`, `provisioning_logs`, `organizations`, `institution_applications`, `audit_logs`, and `vault.create_secret()` / `vault.decrypted_secrets`. **Never exposed to browser/mobile.** |
| **`PROVISIONING_WORKER_URL`** | `provision-institution` Edge Function | Internal HTTPS endpoint of the Dedicated Provisioning Worker. |
| **`PROVISIONING_WORKER_SIGNING_SECRET`** | `provision-institution` Edge Function + Provisioning Worker | 256-bit shared HMAC-SHA256 secret signing `{ job_id, application_id, idempotency_key, exp }` dispatch payloads (`±120s` replay protection). |
| **`SUPABASE_MANAGEMENT_TOKEN`** | Dedicated Provisioning Worker **ONLY** | Supabase Management Access Token (`projects:create`, `projects:read`, `secrets:read`) authenticating `https://api.supabase.com/v1/projects`. Isolated from public Edge Functions and frontend. |
| **`SUPABASE_ORG_ID`** | Dedicated Provisioning Worker **ONLY** | Target Supabase Organization UUID/slug owning provisioned tenant databases. |
| **`SUPABASE_DEFAULT_REGION`** | Dedicated Provisioning Worker **ONLY** | Default AWS region fallback (e.g., `eu-west-1` / `eu-central-1` / `us-east-1`), mapped from `country_code` at creation time. |
| **`PROVISIONING_EMAIL_API_KEY`** | Dedicated Provisioning Worker **ONLY** | Resend / transactional email API key sending single-use Admin Onboarding Invite / password-setup links. |

> **Hosting Tier & BYO Guardrail:** Supabase Free Tier caps orgs at 2 active projects. Dual-mode `ProvisioningAdapter` supports:
> - `mode = 'managed_create'`: Creates a new project via Management API (Pro/Team/Enterprise Supabase Org).
> - `mode = 'byo_verified'`: Connects to an institution-supplied empty Supabase project (using Vault-encrypted setup credentials) and executes the exact same TLS `pg` migration & verification pipeline!

### 3.3 Application & Provisioning State Machines (Unified & Duplicate-Safe)

1. **`institution_applications.status` (11 Valid States):**
   `draft` → `submitted` → `under_review` ↔ `info_required` → `approved` → `provisioning` → `provisioned` → `active` ↔ `suspended` (plus terminal/recoverable branches `→ rejected` and `provisioning → provision_failed → provisioning`).
   - Clicking **"Approve"** sets `approved` **without** allocating a Supabase project.
   - Only clicking **"Provision Portal"** (or **"Retry Provisioning"** when `status = 'provision_failed'`) triggers provisioning.
2. **`provisioning_jobs.status` (5 Valid States):**
   `queued` → `running` ↔ `waiting_project_ready` → `completed` | `failed`.

```
Platform Admin clicks "Approve" ──► application.status = 'approved' (NO project created yet)
                                         │
Platform Admin clicks "Provision Portal"─┴─► POST /functions/v1/provision-institution (< 2s)
   (Allowed ONLY when application.status IN ('approved', 'provision_failed'))
   ├─ Verify active platform_admins JWT
   ├─ Atomic lock on provisioning_jobs (UNIQUE(application_id), status IN ('queued','waiting_project_ready','failed'))
   ├─ Transition application.status = 'provisioning', provisioning_jobs.status = 'queued'
   └─ HMAC-sign & dispatch job ──► Dedicated Secure Provisioning Worker (Node.js + pg)
                                          │
   ┌──────────────────────────────────────┴────────────────────────────────────────────┐
   ▼                                                                                   ▼
1. Idempotent Project Adoption (`STEP_1_PROJECT_CREATE`)                2. TLS Wait & Keys (`STEP_2` & `STEP_3`)
   • First check `provisioning_jobs.supabase_project_ref`                  • Poll `GET /v1/projects/{ref}` → `ACTIVE_HEALTHY`
   • Next query `GET /v1/projects` for `name = 'gmis-' || slug`            • (`waiting_project_ready` if polling spans ticks)
   • ONLY if absent in BOTH: generate 32-char CSPRNG `db_pass`,            • `GET /v1/projects/{ref}/api-keys` → `anon` + `service_role`
     encrypt in Platform Vault (`vault_db_pass_id`), store project ref     • Encrypt `service_role` in Platform Vault (`vault_service_key_id`)
     & execute `POST /v1/projects` ──► ZERO DUPLICATE PROJECTS!
   │
   ▼
3. TLS Postgres Schema & Seed (`STEP_4_MIGRATE` → `STEP_5_SEED`)
   • Connect via IPv4 Supavisor Session Pooler (`5432`) with strict TLS (`rejectUnauthorized: true`, assert `ssl_is_used() = TRUE`)
   • Acquire `pg_advisory_lock`; verify/create `schema_migrations`; run unapplied SQL inside `BEGIN ... COMMIT`
   • Seed `academic_structure_templates` & localization (`country_code`, `currency_code`, `locale`, `timezone`) idempotently
   │
   ▼
4. Admin Setup & Activation (`STEP_6_CREATE_ADMIN` → `STEP_7_ACTIVATE`)
   • Check Auth user existence before `auth.admin.createUser({ email: app.admin_email, email_confirm: true })`
   • Upsert `admin_users (supabase_uid, email, full_name, role='super_admin')`; dispatch single-use setup invite via `PROVISIONING_EMAIL_API_KEY`
   • Update Master DB: `organizations` (`status = 'approved'`, `supabase_url`, `supabase_anon_key`, Vault IDs, `schema_version`),
     `institution_applications.status = 'active'`, `provisioning_jobs.status = 'completed'`, and immutable `audit_logs` entry.
   • On ANY uncaught step error: update `provisioning_jobs.status = 'failed'`, `institution_applications.status = 'provision_failed'`, write `provisioning_logs`.
```

### 3.4 Failure Recovery, Interrupted Provisioning & Schema Version Tracking
- **Interrupted Provisioning & Retry:** Because `provisioning_jobs` has `UNIQUE(application_id)`, `supabase_project_ref` + `vault_db_pass_id` are saved **before/at project creation**, and `schema_migrations` records every applied SQL checksum inside `BEGIN ... COMMIT`, retrying a `provision_failed` application (or letting a reconciler cron pick up stale-heartbeat `running` jobs) **never creates a duplicate Supabase project**. It skips already-completed steps (`completed_steps[]`), reconnects over verified TLS Postgres, runs only unapplied migrations and idempotent seeds, and completes cleanly.
- **Schema Sync Fleet Rollouts:** Forward migrations read `organizations.vault_db_pass_id` from Platform Vault in the Dedicated Provisioning Worker and bring all active tenant databases to matching `schema_version`.

---

## 4. Non-Duplicating Global Modules & Security Boundaries

1. **Unified Terminology & Navigation (`Sidebar.tsx`, `BottomNav.tsx`, `more.tsx`, Dashboards):**
   - `TenantContext` hydrates `tenant.features` from Master DB (`get_tenant_features()`), `stages`, and `localization`.
   - Navigation and route guards enforce `effectiveFeature = platformAllowed && !schoolDisabled` **plus** per-stage `age_tier` (Nursery/Primary never see Social Feed or Voting).
2. **Pre-Auth Account Claim (`claim_institution_account`):**
   - `setup.tsx` (`admin`, `lecturer`, `parent`, and bulk-imported `student`) never performs unauthenticated table reads/writes; users authenticate/verify their email first, then invoke `public.claim_institution_account(p_role TEXT)`.
3. **Global Assessment, Report Cards & Progression:**
   - All grading calculations run through `lib/grading.ts` v2 backed by `grading_scales`, `grading_scale_bands`, `assessment_blueprints`, and `assessment_scores`.
   - `report_cards` and `transcript.tsx` use strict `escapeHtml()` XSS sanitization and cross-platform PDF rendering.
4. **Hybrid Attendance & Privacy-Preserving Hardware Biometrics:**
   - Single `attendance_records` table supports `attendance_scope = 'daily'` (homeroom, nullable `course_id`) and `'session'` (subject/lecture/QR). Student QR scans invoke `record_qr_attendance(...)` `SECURITY DEFINER` RPC.
   - Dedicated hardware bridges send HMAC-SHA256 signed events to `ingest-biometric-attendance` Edge Function matching opaque `biometric_enrollments.hardware_user_ref` — **zero raw biometric images/templates stored in GMIS**.
5. **Multi-Guardian Ecosystem & Safety Profiles:**
   - Phase 0 enforces `parent_supabase_uid = auth.uid()` isolation (`SELECT` only) on `students`, published `results`, `attendance_records`, and `student_payments`.
   - Phase 5 introduces M:N `guardians` ↔ `student_guardians` with granular permission flags and isolated `student_safety_profiles` (strictly keeping medical/emergency fields out of `students`).
6. **Tamper-Proof Payment Creation & Server-Side Verification:**
   - Clients hold **zero `INSERT`/`UPDATE`/`DELETE` permissions** on `student_payments`. Checkout calls `initiate_student_payment(p_student_id, p_fee_structure_id, p_gateway)` `SECURITY DEFINER` RPC, which looks up authoritative `fee_structure.amount` + `org_settings.currency_code`, generates CSPRNG `reference`, and inserts `status = 'pending'`.
   - `verify-payment` Edge Function validates gateway `amount`, `currency_code`, `reference`, and success status using Vault-protected `payment_gateway_secrets` before atomically transitioning `'pending' → 'success'`.
