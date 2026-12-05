# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.
`AGENTS.md` is a mirror of this file for other coding agents — keep the two identical apart from the header.

---

## What is GMIS

**GMIS (GRASP Management Information System)** is a multi-tenant education SaaS by DAMS Technologies. It began as a Nigerian university/polytechnic portal and is now being extended into a **global, multi-level platform**: one institution can run any mix of Nursery, Primary, Junior/Senior Secondary, Undergraduate and Postgraduate stages, in any country, currency, timezone and language (English + French first).

Each institution gets an isolated portal (e.g. `estamuniversity.gmis.app`) backed by its **own Supabase project** (tenant DB). The app is cross-platform — iOS, Android and web — built with Expo.

**Production constraint:** ESTAM University (`estamuniversity.gmis.app`, tenant ref `lwcwfofplegdgdsvwbus`) is live. Every schema change must be additive/non-destructive for it, ship with a rollback script, and be verified on staging first (see `gmis-app/supabase/migrations/phase0/RUNBOOK.md`).

**Role-based portals** (one codebase, one `AppShell`):

| Role | Primary screens |
|------|----------------|
| **Student / Learner** | Dashboard, Results, Timetable, Payments, Courses, GPA, Clearance, Chat, Social, Voting, Calendar, QR attendance, Transcript |
| **Lecturer / Teacher** | Dashboard, My Courses, Grade Entry, Attendance (QR + manual), Timetable, Handouts |
| **Admin** | Dashboard, Approvals, Academic Setup, Sessions, Results, Grading, Fees, Payment Gateways, ID Cards, Elections, News, Bulk Import |
| **Parent / Guardian** | Dashboard, Child's Results, Fees, Attendance, Calendar |
| **Platform admin** | `/console/login` → `/console/dashboard` (password + authenticator app) — applications, provisioning, schools, portal access (automatic / always open / locked), subscriptions & plans, features, tenant health, school groups |
| **Group admin** | `/group/login` → `/group/dashboard` (password + authenticator app) — totals across a district / chain's schools: learners, staff, attendance, pass rate, fees per currency, printable report. Never individual records |

Terminology adapts per institution (Student ↔ Pupil, Course ↔ Subject, Semester ↔ Term…) via the Phase 2 i18n/terminology layer — don't hard-code tertiary wording in new screens.

---

## Agent Coordination

Several agents (Claude sessions, Codex) work in this repo at once. One **integrator** agent owns commits to `main`, preview/production deploys and releases. Everyone else:

1. Commit finished work on `develop` (or your own branch) with explicit paths, never `git add -A`, never push to `main`.
2. Push, then leave a short note in `.agent-inbox/` (gitignored, see its README): commit ids, what changed, gates run.
3. Check `.agent-inbox/` at the start of a task for replies from the integrator.
4. Token economy: short replies, scripts, no duplicate builds. The integrator runs `tsc` + `expo export -p web` once per release.
5. Security-sensitive changes (CORS, RLS, SECURITY DEFINER RPCs, migrations, tracked `.env`) are reviewed by the integrator before release; migrations follow `migrations/phase0/RUNBOOK.md`.

---

## Repository Structure

| Path | Stack | Status |
|------|-------|--------|
| `gmis-app/` | Expo **SDK 58**, React Native 0.88, React 19.3, Expo Router 58, TypeScript 6, NativeWind 4 | **Active** — all new work |
| `gmis/` | React + Vite + React Router v7 + Tailwind | **Frozen** (`vite-stable`) — reference only, never modify |
| `supabase/functions/` | Deno Edge Functions | `verify-payment`, `create-payment-checkout`, `provision-institution`, `keep-alive`, `ingest-biometric-attendance`, `platform-billing`, `platform-billing-webhook`, `notify-new-application`, `group-portal` |
| `workers/provisioning-worker/` | Node 22 + `pg` | HMAC-authenticated worker that creates/migrates tenant Supabase projects |
| `scripts/phase0/`, `scripts/integration/` | SQL + PowerShell | Staging harnesses, RLS attack tests, live-upgrade verification |
| `GMIS_*.md` (root) | Docs | Architecture, DB evolution, roadmap, gap analysis, security review, acceptance criteria |
| `PHASE1_PHASE0_DEPENDENCIES.md`, `PHASE2_*.md` | Docs | Phase contracts and current Phase 2 plan |

### Branches

- **`develop`** — the single working branch. It contains `main` + `expo-migration` + Phase 0 + Phase 1 + Phase 2 (WIP) + the SDK 58 upgrade. Branch feature work off `develop` and merge back into it.
- `main` — production (Vercel). Merge `develop` → `main` only after the acceptance gates below pass.
- `vite-stable` — frozen legacy app.
- Older branches (`expo-migration`, `fix/phase-0-security-stabilization`, `feat/phase-1-global-onboarding`, `integration/phase-0-phase-1`, `feat/phase-2-global-academic-structure`, `upgrade/expo-sdk-58`) are fully merged into `develop` and kept only for history.

---

## Commands

App (run from `gmis-app/`):

```bash
npx expo start            # dev server (add --web / --android / --ios)
npx tsc --noEmit          # type-check — must exit 0
npx expo export -p web    # production web build (what Vercel runs) — must succeed
npx expo install <pkg>    # add packages (keeps SDK-compatible versions; not plain npm install)
```

Provisioning worker (run from `workers/provisioning-worker/`):

```bash
npm ci && npm run build && npm test   # node --test on compiled dist/test
```

Legacy app (`gmis/`, read-only reference): `npm run dev | build | lint`.

---

## Roadmap & Phase Status

Full detail: `GMIS_IMPLEMENTATION_ROADMAP.md`, acceptance criteria: `GMIS_ACCEPTANCE_CRITERIA.md`.

| Phase | Scope | Status |
|-------|-------|--------|
| 0 | Security remediation, RLS isolation, schema parity, server-verified payments | Done (migrations in `gmis-app/supabase/migrations/phase0/`) |
| 1 | Global onboarding, 11-state applications, provisioning dispatcher + worker, platform console | Done (`migrations/phase1/`, `components/platform/*`, `lib/phase1/*`) |
| 2 | i18n/terminology/formatters + 5-layer academic structure, School Structure screen, terms, placement | Done (`0003`, `0006`, `lib/i18n`, `lib/terminology.ts`, `components/academic/*`) |
| 3 | Grading engine (scales, bands, blueprints, distinctions), score entry, report cards + PDFs, promotions | Done (`0007`, `0008`, `lib/grading/*`, `components/grading/*`, `components/reports/*`, `lib/print/*`) |
| 4 | Primary & secondary operations: allocations, rooms, clash-free timetables, capacity, assignments, staff register | Done (`0009`, `components/assignments/*`) |
| 5 | Multi-guardian portal, safety profiles, age-safe UI, guardian–teacher messages | Done (`0010`, `lib/guardians/api.ts`, `components/guardians/*`) |
| 6 | Daily/late attendance + biometric bridge (6a: `0011`, `ingest-biometric-attendance`, `components/attendance/*`); multi-gateway billing (6b: `0012`, `create-payment-checkout`, `verify-payment`, `lib/payments/api.ts`, `components/payments/*`) | Done (6b functions to deploy) |
| 8 | University registration operations: windows, course rules (prerequisites, clashes, places, credits, fee clearance), adviser approval, approval chains, ledger, degree progress, verifiable course form | Done (`0014`, `lib/registration/api.ts`, `components/registration/*`; research in `docs/research/`) |
| 7 | Multi-school groups: groups + members + group admins (aal2), service-only school summaries, group dashboard at `/group`, console Groups panel | Done (`0015`, `0016`, `group-portal`, `lib/groups/*`, `app/group/*`; shared-template push and nightly refresh still to come — `GMIS_MULTI_SCHOOL_GROUPS.md`) |

Migrations 0001–0011 are applied to the live databases (ESTAM tenant: 0003, 0004, 0006–0011; platform: 0005) as of 2026-12-04; 0012 is staged, with backups taken first. Schools still on older schemas keep working because every new screen detects missing tables and falls back to the legacy screen or an "upgrade" notice. Apply future migrations with `scripts/production/apply_live_migrations.ps1` (dry run, then APPLY). Ops scripts read connection strings and keys from `scripts/.env.ops.local` (gitignored; template `scripts/.env.ops.example`, loader `scripts/lib/GmisOps.ps1`); never print or commit its values.

Migrations are numbered, each with a paired `rollback/` script and a `tests/verify_*.sql`:

| # | DB | File |
|---|----|------|
| 0001 | tenant + platform | `migrations/phase0/` |
| 0002 | platform | `migrations/phase1/` |
| 0003 | tenant | `migrations/phase2/` |
| 0004 | tenant | `migrations/security/0004_tenant_security_hardening.sql` (rate limits, active-student writes, RPC-only voting, QR isolation, storage ownership) |
| 0005 | platform | `migrations/security/0005_platform_security_hardening.sql` (org-documents not listable) |
| 0006 | tenant | `migrations/phase2/0006_tenant_phase2_completion.sql` (caller helpers, progression links, `assign_student_enrollment`) |
| 0007 | tenant | `migrations/phase3/0007_tenant_grading_engine.sql` (scales, bands, distinctions, blueprints, scores, server-side rollup) |
| 0008 | tenant | `migrations/phase3/0008_tenant_report_cards_progression.sql` (report cards, promotions + audit log) |
| 0009 | tenant | `migrations/phase4/0009_tenant_k12_operations.sql` (rooms, timetable conflicts, capacity, assignments, staff attendance) |
| 0010 | tenant | `migrations/phase5/0010_tenant_guardians_safety.sql` (guardians M:N + permission flags, single-use codes, safety profiles, messages, age-safe RLS) |
| 0011 | tenant | `migrations/phase6/0011_tenant_daily_attendance_biometric.sql` (daily register, late cutoff + guardian notices, biometric devices/enrollments/logs, server-only HMAC secrets) |
| 0012 | tenant | `migrations/phase6/0012_tenant_multi_gateway_billing.sql` (Paystack/Flutterwave/Stripe/bank transfer, enabled-gateway + currency check, proof upload → admin review, private `payment-proofs` bucket) |
| 0014 | tenant | `migrations/phase8/0014_tenant_registration_operations.sql` (academic windows, registration rules, prerequisites, advisers, term registrations + form codes, approval chains/requests/steps, ledger, degree progress, opt-in `enforce_registration_rules` guard) |
| 0013 | platform | `migrations/phase6/0013_platform_subscriptions_access.sql` (school subscriptions, payment-driven portal access + master override, currency-aware plans/limits, MFA-gated admin RPCs, onboarding rate limits; live schools grandfathered to "always open") |
| 0015 | platform | `migrations/phase7/0015_platform_institution_groups.sql` (institution groups, one group per school, group admins readable only at aal2, summary snapshots written by the service role, MFA-gated audited admin RPCs) |
| 0016 | tenant | `migrations/phase7/0016_tenant_group_summary.sql` (`get_tenant_summary()`: service role only, counts/rates/per-currency totals, no personal data) |

The provisioning worker applies tenant migrations in order (`workers/provisioning-worker/src/sql/tenantBaselineMigrations.ts` + its `Dockerfile` COPY lines). When adding a tenant migration, register it in both places and add it to `scripts/integration/run_integrated_staging.ps1`.

**Staging:** a local Postgres 18 cluster lives at `%LOCALAPPDATA%\gmis-pg18-stage`. Start it with `pg_ctl -D "%LOCALAPPDATA%\gmis-pg18-stage" -o "-p 55432" start`, then run `scripts/integration/run_integrated_staging.ps1` (the full suite must pass). For the worker's real-Postgres lifecycle test, recreate `gmis_e2e_lifecycle_stage`, load `scripts/phase0/staging_harness.sql` into it, and run `GMIS_STAGING_PG=1 npm test`.

**Production rollout** (ESTAM `lwcwfofplegdgdsvwbus`, platform `arbgvtpjcvfcckepdhef`): follow `migrations/phase0/RUNBOOK.md`, which covers backup, dry run, apply in numeric order, verify, and keeping the rollback ready. Never apply untested SQL to production.

---

## Architecture

### Platform Routing (`gmis-app/app/index.tsx`)

- **Native:** `/(onboarding)` on first launch, `/(tenant)/login` afterwards
- **Web `gmis.app`:** `/(landing)` marketing site
- **Web `<slug>.gmis.app`:** `/(tenant)/login`
- **Web `localhost`:** `/find-school` dev picker

### Route Groups

```
app/
├── (landing)/     — public marketing site (web)
├── (onboarding)/  — native first-launch flow
├── console/      — platform admin at /console (master DB auth + TOTP/aal2; guarded in _layout.tsx; never linked from the public site)
├── group/        — multi-school group portal at /group (master DB auth + TOTP/aal2; active group_admins row; guarded in _layout.tsx)
├── register.tsx   — institution application (Phase 1, global)
└── (tenant)/      — school portals (auth-gated in _layout.tsx)
    ├── (student)/ (admin)/ (lecturer)/ (parent)/
```

### Multi-Tenant Model

`TenantContext` resolves the school from the subdomain (web) or AsyncStorage `gmis:org_slug` (native), reads public org data from the master DB's **`org_public` view** (never `organizations` directly — it is not readable by anon/authenticated), then builds a cached tenant client via `getTenantClient(url, key, slug)` (`lib/supabase.ts`). Use `tenantDb` from `useTenant()` for all school data; the master `supabase` client is only for platform data. Feature entitlements come from the master DB (`get_tenant_features`) and gate routes/nav through `lib/features.ts`.

### Auth & Roles (`context/AuthContext.tsx`)

After sign-in, role is resolved by parallel queries on `admin_users`, `lecturers`, `students` (all keyed by `supabase_uid`) and `students.parent_supabase_uid` (parent). `'super_admin'` maps to `'admin'`. Students sign in by matric/admission number through the `lookup_student_by_matric` RPC. Pre-created accounts (admins, lecturers, parents, bulk-imported students) activate through `claim_institution_account(p_role)` in `setup.tsx`.

### Context Hierarchy

```
SafeAreaProvider → ThemeProvider → TenantProvider → ToastProvider → (tenant) AuthProvider
```

---

## Database Facts (verify before writing queries)

- **RLS is ENABLED on every tenant and platform table.** Never assume open access; new tables must ship with RLS + least-privilege grants.
- Table names: `organizations` (not organisations). Auth UID column: `supabase_uid`. Guardians: `guardians` + `student_guardians` (5 permission flags, verified by single-use code); legacy `students.parent_supabase_uid` still works with full access. Ward checks go through `is_ward_student()` / `is_ward_student_with(id, perm)` — never test `parent_supabase_uid` directly in new SQL. Safety/medical data lives only in `student_safety_profiles`.
- Privileged operations go through hardened `SECURITY DEFINER` RPCs (`SET search_path = public, pg_catalog`, explicit caller check, `REVOKE ALL FROM PUBLIC`, minimal `GRANT EXECUTE`): `register_student`, `lookup_student_by_matric`, `claim_institution_account`, `record_qr_attendance`, `initiate_student_payment`, `check_slug_available`, `submit_institution_application`, Phase 2 `instantiate_academic_template` / `assign_student_enrollment` / `bulk_assign_cohort_units`; Phase 3 `submit_assessment_scores` / `recompute_results` / `get_student_standing` / `seed_grading_preset` / `generate_report_cards` / `update_report_card` / `publish_report_cards` / `preview_promotions` / `commit_promotions`; Phase 4 `bulk_upsert_timetable` / `get_course_roster` / `submit_assignment` / `grade_submission`; Phase 5 `create_guardian_link` / `claim_guardian_with_token` / `get_my_wards` / `mark_guardian_thread_read`; Phase 6 `mark_daily_attendance` / `register_biometric_device` / `ingest_biometric_event` (service role only) / `submit_bank_transfer_proof` / `review_bank_transfer`; registration (0014) `get_registration_context` / `save_course_registration` / `decide_term_registration` / `verify_course_form` (anon, rate-limited) / `submit_approval_request` / `withdraw_approval_request` / `decide_approval_step` / `get_student_ledger` / `get_degree_progress`; groups (0015 platform) `upsert_institution_group` / `set_group_member` / `set_group_admin` (platform admin, aal2) / `get_group_members`, (0016 tenant) `get_tenant_summary` (service role only). Learners never write `semester_registrations` directly once a school turns on `org_settings.enforce_registration_rules`. Service-only functions must `REVOKE … FROM PUBLIC, anon, authenticated`.
- **Grades are computed on the server.** Clients never write `grade` / `grade_point` / `assessment_scores`; they call `submit_assessment_scores`. Evaluator rules (band = highest `min_score` ≤ rounded score) are mirrored in `lib/grading/engine.ts` — change both together and keep `lib/grading/engine.test.ts` + `migrations/phase3/tests/verify_0007_grading_engine.sql` in sync.
- Class positions appear only when `org_settings.enable_rankings` AND the scale's `show_class_rank` are both on (default off).
- New screens must handle schools without the newer tables (`useGradingEngine()`, `hasReportCards()`, `hasAssignments()`, `tenant.config`) and fall back gracefully.
- **Payments:** clients may only `SELECT` `student_payments`. Create via `initiate_student_payment` (server derives amount/currency/reference; the gateway must be enabled), open hosted checkout via the `create-payment-checkout` Edge Function, and mark success only via `verify-payment` (Paystack, Flutterwave, Stripe) or `review_bank_transfer` (admin). Shared Edge helpers live in `supabase/functions/_shared/payments.ts`. Gateway secrets live in server-only tables/Vault — clients read `org_settings_public` / `payment_gateways_public` views.
- **Portal access (0013):** `org_public.portal_access` is `open` or `restricted` and never says why. Payment opens a school automatically (`org_subscriptions` + grace days); a platform admin can override to always-open or locked via `set_org_access` (aal2 only). Restricted portals show students/staff/parents a neutral "temporarily unavailable" notice; only school admins see billing (`/(tenant)/(admin)/billing` → `platform-billing` Edge Function). DAMS bills with its own Paystack account; Paystack stores cards and renews (`platform-billing-webhook`). New signups e-mail `PLATFORM_ADMIN_NOTIFY_EMAILS` (`notify-new-application`). See `supabase/functions/PLATFORM_BILLING.md`.
- Money is stored in minor units with `currency_minor_units` (XOF = 0, NGN/USD = 2). Use `lib/formatters.ts` / `formatMoney`, not `amount * 100`.
- **GMIS is international.** Never hard-code a currency symbol or name (no "Naira", "₦") or a country in UI copy; `formatNaira` is a deprecated alias of `formatMoney`.
- Projects: **platform** `arbgvtpjcvfcckepdhef`; **dev/ESTAM tenant** `lwcwfofplegdgdsvwbus`.

---

## Security Rules — Non-Negotiable

1. Only `EXPO_PUBLIC_*` variables reach the client bundle — never give a service-role key, gateway secret or worker secret an `EXPO_PUBLIC_` prefix. Secrets live in `gmis-app/.env.local` (gitignored), Supabase function secrets, or the worker's environment.
2. `gmis-app/.env` is tracked on purpose and may contain **only** the platform URL and anon key.
3. Any HTML built as a string (print/transcript/receipt/ID card/report card) must pass every DB value through `escapeHtml()` from `lib/helpers.ts`. No `dangerouslySetInnerHTML`, no inline `onclick` (the CSP blocks it). Output documents with `outputDocument()` from `lib/print/output.ts` (web print dialog; real PDF + share sheet on iOS/Android).
4. Never log PII, tokens or lookup results; wrap diagnostic logs in `if (__DEV__)`.
5. Passwords: Supabase Auth (bcrypt) only — never store or copy passwords into tables. Validate with `isValidPassword` / `PASSWORD_RULE_MESSAGE`.
6. Web security headers and CSP live in `gmis-app/vercel.json`. The CSP pins the one inline script (`globalThis.__EXPO_ROUTER_HYDRATE__=true;`) by sha256 — if an Expo upgrade changes that script, re-hash it or the web app won't hydrate. New third-party origins (scripts, frames, APIs) must be added there explicitly.
7. Every new table/RPC needs negative tests in `scripts/phase0/rls_attack_tests.sql`-style harnesses before it ships.
8. Anonymous or abuse-prone RPCs call `public.enforce_rate_limit(bucket, subject, max, window_seconds)` (subject = `public.request_client_ip()` for anon, `auth.uid()` otherwise). Clients surface errors that start with `rate_limited` as "too many attempts".
9. Student *write* privileges (registration, voting, posting, chat) use `is_own_active_student()`. Pending or suspended students keep read-only access through `is_own_student()`.
10. Storage writes must be ownership-scoped by path (`can_write_avatar_object`, `can_write_course_material_object`). Never use bucket-wide `FOR ALL` policies for non-admins.

---

## Design System Rules — Non-Negotiable

1. **Colors** only from `theme/tokens.ts` — no raw hex.
2. **Spacing** only `spacing[n]`; **radius** only `radius.xs…full`.
3. **Opacity colors** via alpha tokens (`brand.blueAlpha10`), never string concatenation.
4. **Text** always `<Text variant color weight>` — never raw RN `<Text>`.
5. **Icons** always `<Icon name>` — never emoji.
6. **Layout** via `layout.row / fill / centred` from `styles/shared.ts`.
7. **Theming** via `useTheme()` / `useThemeColors()`.
8. **Copy & formatting** via `useT()` (`lib/i18n`) and `lib/formatters.ts` for currency/dates in new or touched screens.

### Animation & 3D

- `gsap` is used for marketing/landing motion (web only, lazy-loaded).
- **Three.js** is the 3D/animation engine (`three`, `@react-three/fiber` 9, `expo-gl`). Always render through `components/three/ThreeCanvas` (Metro picks `.native.tsx` on devices). It honours reduced motion via `lib/three/useReducedMotion`. Read `lib/three/README.md` first. Metro's static web export does **not** code-split `import()`, so any 3D reachable from a route ships in the shared bundle unless async routes are enabled. Check with `npx expo export -p web`.

### File Watermark

Every file in `gmis-app/` starts with:

```ts
/* · · · · · · · · · · · · · · · · · · · · · · · · · · · · ·
   GMIS · A product of DAMS Technologies · gmis.app
   · · · · · · · · · · · · · · · · · · · · · · · · · · · · · */
```

---

## Path Aliases

`@/` → `gmis-app/` (`@/components/ui`, `@/components/layout`, `@/context/*`, `@/lib/*`, `@/theme/*`, `@/types/*`, `@/styles/*`).

## Files Managed by the Design System — Do Not Refactor

`theme/tokens.ts`, `styles/shared.ts`, `components/ui/**`, `components/layout/**`, `context/AuthContext.tsx`, `context/TenantContext.tsx` — bug fixes and additive changes only.

---

## Environment Variables

**`gmis-app/.env`** (tracked, public): `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (platform project).

**`gmis-app/.env.local`** (gitignored, secrets, local tooling only): `SUPABASE_PLATFORM_SERVICE_ROLE_KEY`, `SUPABASE_TENANT_URL`, `SUPABASE_TENANT_SERVICE_ROLE_KEY`.

**Provisioning worker / Edge Functions** (set as deployment secrets, never in the repo): `SUPABASE_MANAGEMENT_TOKEN`, `SUPABASE_ORG_ID`, `SUPABASE_DEFAULT_REGION`, `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`, `PROVISIONING_WORKER_URL`, `PROVISIONING_WORKER_SIGNING_SECRET`, `PROVISIONING_EMAIL_API_KEY` (see `workers/provisioning-worker/.env.example`).

Tenant credentials for each school are resolved at runtime from the master DB, never from env vars.

---

## Key Utilities

| File | Purpose |
|------|---------|
| `lib/supabase.ts` | `supabase` (master), `getTenantClient()`, `clearTenantClientCache()` |
| `lib/helpers.ts` | validators (`isValidEmail/Matric/Password`), `escapeHtml`, `generateUuidV4`, tenant slug helpers |
| `lib/formatters.ts` | currency (minor units), tz-aware date/number formatting |
| `lib/i18n/` | `LocalizationProvider`, `useT()`, `en`/`fr` dictionaries |
| `lib/features.ts` | feature entitlement gating for routes/nav |
| `lib/phase1/*` | platform onboarding/provisioning API + catalog types |
| `lib/grading.ts` | legacy GPA/CGPA helpers (used by pre-0007 schools) |
| `lib/grading/engine.ts`, `catalog.ts`, `api.ts` | grading engine v2 (pure), preset scales/blueprints/distinctions, data access + `useGradingEngine()` |
| `lib/terminology.ts`, `hooks/useTerminology.ts` | institution/stage vocabulary (Pupil/Student, Subject/Course, Term/Trimestre…) |
| `hooks/useInstitutionFormat.ts` | currency/date formatting bound to the school |
| `lib/print/*`, `lib/reports/*` | report card HTML + cross-platform output; report card data |
| `lib/assignments/api.ts` | assignments, private file upload, signed URLs |
| `lib/groups/api.ts`, `report.ts` | multi-school groups: console admin calls, `group-portal` summary, per-currency totals, printable report |
| `lib/academicTemplates.ts` | starter templates → `instantiate_academic_template` + grading presets |
| `lib/responsive.ts` | `useResponsive()` layout breakpoints |

---

## Acceptance Gates (every phase, before merging to `main`)

1. `npx tsc --noEmit` exits 0 in `gmis-app/`; `npx expo export -p web` succeeds.
2. Worker tests pass (`workers/provisioning-worker`).
3. `git diff --name-only main -- gmis/` is empty.
4. New migrations have rollback + verify SQL and pass on staging before touching production.
5. ESTAM regression across Student, Lecturer, Admin and Parent flows.
6. Design-system and security rules above are respected.

Unit tests: `node --test --experimental-strip-types lib/grading/engine.test.ts` (run from `gmis-app/`; `*.test.ts` is excluded from the app tsconfig).

## Pending (outside the phase plan)

- Bulk import of students by class/arm code; brief upload at assignment creation; transcript "/ 5.00" label should follow the scale.

- EAS production build: run `eas init`, fill Apple/Google submit credentials in `eas.json`.
- Google Sign-In (after EAS).
- Landing mockup images in `assets/mockups/`.
