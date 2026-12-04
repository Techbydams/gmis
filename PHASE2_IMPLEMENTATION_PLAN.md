> **STATUS (2026-12-04): complete** on `develop`. Delivered via migrations 0003 + 0006 and the School Structure / sessions / placement / signup work; see CLAUDE.md. Step 5 test artefacts live in `gmis-app/supabase/migrations/phase2/tests/`.

# GMIS Phase 2 — Implementation Plan

**Target Branch:** `feat/phase-2-global-academic-structure`  
**Verification Environment:** Local PostgreSQL 18 staging cluster (`%LOCALAPPDATA%\gmis-pg18-stage`), Node.js 22 (`workers/provisioning-worker` + unit test runner), Expo TypeScript (`npx tsc --noEmit`) & Web bundle export (`npx expo export -p web`). Live production Supabase databases are NOT modified.

---

## 1. Execution Workstreams & Sequence

### Step 1 — Phase 2 Database Migration, Rollback & Worker Provisioning Sync (Workstreams H & I)
1. **Migration `gmis-app/supabase/migrations/phase2/0003_tenant_phase2_global_academic_structure.sql`:**
   - **Pre-checks & Constraint Relaxation:** Drop legacy `students_level_check`, `students_mode_of_entry_check`, `courses_level_check`, `courses_semester_check`, `academic_sessions_years_check` (replace with `end_year >= start_year`), `grading_system_point_check`, and `students.matric_number NOT NULL`.
   - **Wave 1 (`org_settings` & `org_settings_public`):** Add `institution_category`, `enabled_stages`, `country_code`, `currency_code`, `currency_minor_units`, `locale`, `timezone`, `default_language`, `date_format`, `terminology_overrides`, `config`. Recreate `org_settings_public` preserving exact column order from Phase 0 and appending new non-secret columns.
   - **Wave 2 (`education_stages`, `academic_levels`, `academic_divisions`):** Create tables with active status & sort order; add `academic_divisions` self-referencing hierarchy trigger preventing cycles (`check_academic_division_no_cycle`); add `division_id` to `faculties` & `departments`, backfill existing `faculties` (depth 0) & `departments` (depth 1) into `academic_divisions`, and add bidirectional non-recursive sync triggers.
   - **Wave 3 (`academic_programmes`, `programme_curricula`, `academic_sessions`, `semesters`, `academic_periods` view):** Create programme & curricula tables; evolve `academic_sessions` (`cycle_type`, `is_archived`) & `semesters` (`period_type`, `sequence_order`, `stage_id`, `class_section_id`, `reg_open_at`, `reg_close_at`, `exam_start_date`, `exam_end_date`, `is_published`); add calendar integrity trigger (`validate_semester_period`) blocking `end_date < start_date`, duplicate periods on the same scope, and overlapping periods within the same `(session_id, COALESCE(stage_id, sentinel), COALESCE(class_section_id, sentinel))` while explicitly allowing independent timelines across distinct `stage_id`s inside one institution! Expose read-only `academic_periods` compatibility view (`security_invoker = true`) over `semesters`.
   - **Wave 4 (`courses`, `class_sections`, `students`, `lecturers`):**
     - Evolve `courses` cleanly (`unit_type`, `enrollment_mode`, `stage_id`, `level_id`, `division_id`, `programme_id`, `is_compulsory`, `subject_category`, `subject_combination`, `prerequisites`, default `credit_units = 0`) + update `guard_course_lecturer_update()`.
     - Create `class_sections` with `uq_class_sections_cohort` unique index (`UNIQUE INDEX ... ON (academic_session_id, level_id, COALESCE(division_id, '00000000-...'), lower(section_code))`), capacity & homeroom teacher (`homeroom_teacher_id`).
     - Extend `students` (`admission_number`, generated `student_identifier`, `stage_id`, `level_id`, `division_id`, `programme_id`, `class_section_id`, `preferred_language`) — **strictly zero medical columns** — update `guard_student_self_update()`, extend `lookup_student_by_matric(TEXT)` to match `matric_number` OR `admission_number`, and extend `register_student(...)` backward-compatibly with optional defaulted Phase 2 IDs.
     - Extend `lecturers` (`stage_ids`, `division_id`, `preferred_language`).
   - **Wave 5 (`student_enrollments`, `teaching_allocations`):** Track learner placement per session/stage/level/section (`is_current` unique partial index per session) and teacher assignments (`class_teacher`, `subject_teacher`, `lecturer`, `instructor`, `lab_demonstrator`) without breaking existing `courses.lecturer_id`. Also add `class_section_id` to `timetable` & `attendance_records` (nullable FK for cohort-level schedules/roll calls).
   - **Wave 6 (Hardened RPCs & RLS):**
     - Update `initiate_student_payment` to record tenant `org_settings.currency_code`.
     - Add hardened `SECURITY DEFINER` RPCs (`instantiate_academic_template(JSONB)` / `bulk_assign_cohort_units(UUID, UUID)` / `assign_student_enrollment(...)`) — every one with `SET search_path = public, pg_catalog`, active-admin auth check, `REVOKE ALL FROM PUBLIC`, minimal `GRANT`.
     - Enforce least-privilege table `GRANT`s and strict RLS across all new tables (`education_stages`, `academic_levels`, `academic_divisions`, `academic_programmes`, `programme_curricula`, `class_sections`, `student_enrollments`, `teaching_allocations`).
2. **Paired Rollback `gmis-app/supabase/migrations/phase2/rollback/0003_tenant_phase2_global_academic_structure_rollback.sql`:** Drops Phase 2 views, policies, RPCs, triggers, indexes, added columns (restoring constraints cleanly where safe), and new tables in reverse topological order.
3. **Fresh Baseline & Provisioning Worker Sync:**
   - Append/integrate Phase 2 into `gmis-app/supabase/tenant-setup.sql` (or load `[0000, 0001, 0003]` in `tenantBaselineMigrations.ts` — keep `tenant-setup.sql` synced and load `0003_tenant_phase2_global_academic_structure.sql` in `tenantBaselineMigrations.ts` + `workers/provisioning-worker/Dockerfile`!).
   - Extend `workers/provisioning-worker/src/types.ts`, `platformSupabase.ts`, and `provisionPipeline.ts` so Step 5 seeds:
     - `org_settings` full localization, category, `enabled_stages`, & `terminology_seed`
     - `education_stages` from `template.stages_seed` (filtered/ordered by `app.selected_stages` or template defaults)
     - `academic_levels` from `template.levels_seed` mapped sensibly across stages
     - `academic_divisions` from `template.divisions_seed` (+ root `faculties`/`departments` where appropriate)
     - `academic_sessions` & `semesters` with `period_type` (`term` / `semester` / `trimester` / `module_cycle`), `sequence_order`, `stage_id`, and non-overlapping default date ranges inside the cycle.

### Step 2 — Internationalization, Formatters & Adaptive Terminology Engine (Workstreams A & E)
1. **`gmis-app/lib/formatters.ts`:**
   - Pure, framework-agnostic functions (testable in Node 22 & React Native Web/Native):
     - `formatCurrency(amount, config?)` (handles `XOF` 0 decimals, `NGN`, `USD`, `GBP`, `EUR`, `GHS`, `KES`, `CAD`, etc.; safe fallback if runtime ICU lacks symbol).
     - `toMinorUnits(majorAmount, minorUnits)` & `fromMinorUnits(minorAmount, minorUnits)`.
     - `formatDate(value, config?)`, `formatTime(value, config?)`, `formatDateTime(value, config?)`, `formatAcademicDateRange(start, end, config?)`, `formatNumber(value, config?)` — IANA timezone aware (`Intl.DateTimeFormat` with `timeZone` + graceful fallback), respecting `locale` and `date_format` preference (`DD/MM/YYYY`, `MM/DD/YYYY`, `YYYY-MM-DD`).
2. **`gmis-app/lib/i18n/` (`index.ts`, `en.ts`, `fr.ts`, `provider.tsx`):**
   - Strongly typed translation catalog (`TranslationKey`) covering auth/onboarding, navigation, dashboards, academic setup, sessions/periods, students/pupils, courses/subjects, results/grading, fees/payments, attendance, calendar, settings, validation errors.
   - Complete `en` and `fr` dictionaries, automatic fallback (`requestedLang -> fallback en`), parameterized interpolation (`{{count}}`, `{{name}}`), and dev-mode missing-key warning/reporter.
   - `LocalizationProvider` resolving language hierarchy (`user preferred_language > institution default_language > 'en'`) and exposing `useT()` / `useLocale()`.
3. **`gmis-app/lib/terminology.ts` & `gmis-app/hooks/useTerminology.ts`:**
   - Default dictionaries per sector (`university`, `polytechnic`, `college_of_education`, `k12_early`, `k12_primary`, `k12_secondary`, `combined_k12`, `vocational`, `other`) and per `stageKey` / `ageTier`, merged cleanly with institution `terminology_overrides` and optional active `stageKey` override (e.g., `"Pupil"` in Primary vs `"Student"` in Secondary inside a `combined_k12` institution!).
   - Pluralization helpers (`learnerPlural`, `educatorPlural`, `unitPlural`, `periodPlural`, `divisionPlural`, `subdivisionPlural`, `cohortPlural`, `identifierLabel`, `enrollmentActionLabel`, etc.).
4. **`gmis-app/hooks/useInstitutionConfig.ts`, `gmis-app/context/TenantContext.tsx`, `gmis-app/types/index.ts`, `gmis-app/lib/helpers.ts`, `gmis-app/app/_layout.tsx`:**
   - Extend `TenantInfo` with optional Phase 2 config fields (`institution_category`, `category_id`, `enabled_stages`, `country_code`, `currency_code`, `currency_minor_units`, `locale`, `timezone`, `default_language`, `date_format`, `terminology_overrides`).
   - Update `TenantContext` queries on both Master `org_public` and Tenant `org_settings_public` to hydrate unified config, and mount `LocalizationProvider` in `app/_layout.tsx`.
   - Keep `lib/helpers.ts` `formatNaira`/`formatDate` exported for safety/legacy compat while routing through unified formatter defaults.

### Step 3 — Adaptive Navigation, Icons & Dashboards (Workstream F)
1. Add semantic icons (`academic-stage`, `academic-class`, `academic-programme`, `ui-globe`, `ui-language`) into `gmis-app/components/ui/Icon.tsx` cleanly (only adding entries to `iconMap`).
2. Update `gmis-app/lib/features.ts`, `Sidebar.tsx`, `BottomNav.tsx`, `AppShell.tsx`, and all four `more.tsx` menus:
   - Dynamic nav labels driven by `useTerminology()` & `useT()` (e.g. `"Courses"` -> `"Subjects"`, `"Class Sections"` / `"Enrollments"`, `"Academic Structure"`, `"Sessions & Terms"`).
   - Stage/age-tier awareness: hide university-specific items (such as `"SUG Elections"` or `"GPA Calculator"` when not applicable to `early_childhood`/`child` or disabled by category/toggles) without overriding Master entitlement disables.
3. Update Student, Lecturer, Admin, and Parent dashboards to display stage/level/class-section context, localized greeting/dates/currency, and adaptive quick actions.

### Step 4 — Admin Management UI, Auth/Registration, Student Management & Portal Screen Localization (Workstreams G & J)
1. **Admin Academic Structure & Calendar UI:**
   - Upgrade `(tenant)/(admin)/academic.tsx` into a 5-layer workspace supporting:
     - **Stages & Levels** (manage `education_stages` & `academic_levels` with age tiers & stage enable/disable)
     - **Divisions** (recursive `academic_divisions` linked to `faculties`/`departments`)
     - **Programmes & Curricula** (`academic_programmes` + linking units to programmes/levels)
     - **Class Sections / Cohorts** (`class_sections` with capacity & homeroom teacher)
     - **Learning Units (`courses`)** (supports both K-12 `cohort_assigned` Subjects without forcing 100-600/credits AND University `self_registration` Courses with credits + `bulk_assign_cohort_units`)
     - **Apply Starter Template** modal using standard presets (`ng-k12-multilevel`, `bj-francophone-k12`, `uk-national`, `us-k12`, `ng-university`, etc.) via `instantiate_academic_template`
     - **Educators (`lecturers`)** with division/stage assignment
   - Upgrade `(tenant)/(admin)/sessions.tsx` to manage Global Cycles (`end_year >= start_year`, `cycle_type`) and Stage-Scoped Periods (`term`, `semester`, `trimester`, `quarter`, `module_cycle`, `custom`, `sequence_order`, reg/exam windows, `is_published`), validating conflicts clearly.
   - Upgrade `(tenant)/(admin)/settings.tsx` to configure `locale`, `timezone`, `currency_code`, `currency_minor_units`, `date_format`, `default_language`, `terminology_overrides` (with live preview).
2. **Registration, Login & Student/Learner Workflows:**
   - Update `(tenant)/signup.tsx`: load active `education_stages`, `academic_levels`, `academic_divisions`, `academic_programmes`, `class_sections`; adapt form fields/terminology dynamically by selected stage (`admission_number` vs `matric_number`, optional parent email, omit UTME/DE & department for Nursery/Primary); call evolved `register_student` RPC cleanly.
   - Update `(tenant)/login.tsx`: adaptive identifier label (`Matric Number` / `Admission Number` / `Student ID`) backed by evolved `lookup_student_by_matric`.
   - Update `(tenant)/(admin)/students.tsx`, `students/[id].tsx`, `bulk-import.tsx`, `idcards.tsx`: stage/level/section filters & editors, flexible CSV/JSON bulk import supporting stage/level/division/section codes & per-row error reporting, localized ID cards.
   - Update `(tenant)/(student)/courses.tsx`: support both `'cohort_assigned'` (read-only/cohort-assigned curriculum + timetable view) and `'self_registration'` (university unit registration with credit-unit caps).
   - Update `(tenant)/(student)/settings.tsx` (`preferred_language` selector persisted cleanly), plus all currency & date callsites across `(admin)/fees.tsx`, `paystack.tsx`, `approvals.tsx`, `results.tsx`, `timetable.tsx`, `elections.tsx`, `news.tsx`, `grading.tsx`, `(student)/payments.tsx`, `course-form.tsx`, `transcript.tsx`, `results.tsx`, `clearance.tsx`, `gpa.tsx`, `notifications.tsx`, `calendar.tsx`, `voting.tsx`, `profile.tsx`, `(lecturer)/*`, `(parent)/*`.

### Step 5 — Automated Tests, PG18 Staging Verification & Deliverables (Workstream K)
1. **Automated Unit Test Suite (`gmis-app/tests/phase2/` + worker build):**
   - Formatter unit tests (`NGN`, `XOF`, `USD`, `GBP`, minor units, timezones, locales, date ranges).
   - i18n (`en`, `fr`, parameter interpolation, missing key fallback/detection).
   - Terminology resolver & stage/override inheritance.
   - Calendar overlap/validation rules & bulk-import row validator.
2. **PG18 Staging SQL & Security Verification (`gmis-app/supabase/migrations/phase2/tests/`):**
   - Apply `0000 -> 0001 -> 0003`, verify idempotency, verify paired `rollback/0003`, verify clean re-apply.
   - Structural security audit across all new tables & RPCs (`relrowsecurity`, zero `PUBLIC` grants on `SECURITY DEFINER`, `SET search_path`).
   - Negative RLS attack tests (cross-stage, cross-class, parent non-ward access, student self-promotion of `stage_id`/`class_section_id`, anonymous roster scraping blocked).
   - Live Acceptance Scenario simulations (`AC-2.1` Nigerian Combined Nursery+Primary+JSS+SSS School, `AC-2.2` Benin Francophone `fr` + `XOF` + Trimesters, `AC-2.3` UK/US School Terminology & Dates, `AC-2.4` Multi-stage Calendar Independence & Uniqueness, plus ESTAM University regression parity).
3. **Full Suite & Docs:**
   - Run `run_integrated_staging.ps1`, worker `npm run build && GMIS_STAGING_PG=1 npm test`, Phase 2 unit tests, Phase 2 PG18 tests, `npx tsc --noEmit`, `npx expo export -p web`, and `git diff --stat -- gmis/`.
   - Produce `PHASE2_TEST_REPORT.md` & `PHASE2_IMPLEMENTATION_SUMMARY.md`, and update `GMIS_IMPLEMENTATION_ROADMAP.md` & `GMIS_ACCEPTANCE_CRITERIA.md` strictly with observed verified results.
