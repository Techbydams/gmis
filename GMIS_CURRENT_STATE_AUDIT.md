# GMIS Current State Audit (`GMIS_CURRENT_STATE_AUDIT.md`) — v2.1

**Audit Date:** 2026-11-25 (Updated v2.1 — Cross-Document Aligned)  
**Target Codebase:** `c:\Users\DAMS TECHNOLOGIES\Documents\GMIS` (active application: `gmis-app/`, reference legacy app: `gmis/`, shared edge functions: `supabase/`)  
**Active Branch Verified:** `expo-migration` (synced with `main`)  
**Methodology:** Static inspection of source files, route layouts, contexts, utilities, Supabase SQL definitions, migrations, Edge Functions, deployment config (`vercel.json`, `eas.json`, `app.json`), and repository documentation. No existing code modifications were performed.

---

## 1. Repository & Stack Inventory (Verified)

### 1.1 Monorepo Layout
| Path | Stack | Status | Notes |
| :--- | :--- | :--- | :--- |
| `gmis/` | React + Vite + React Router v7 + Tailwind | **Frozen** (`vite-stable` branch) | Reference source only; retains `gmis/supabase/tenant_rls_policies.sql`. |
| `gmis-app/` | Expo SDK 54 (`~54.0.33`), React `19.1.0`, React Native `0.81.5`, React Native Web `^0.21.0`, Expo Router `~6.0.23`, TypeScript `~5.9.2`, NativeWind `^4.0.36`, `@supabase/supabase-js` `^2.101.1` | **Active production app** | Deployed to Vercel (`npx expo export -p web` → `dist/`) and configured for EAS (`app.json`, `eas.json`). |
| `supabase/` | Deno Edge Function + migration | **Active** | Contains `supabase/functions/keep-alive/index.ts` and `20260502000000_create_health_table.sql`. |
| `.github/workflows/` | GitHub Actions | **Active** | `supabase-keepalive.yml` pings `SUPABASE_KEEPALIVE_URL` every 15 minutes. |

### 1.2 Screen & Route Inventory (`gmis-app/app/`)
Verified file-based routes via Expo Router v6:
- **Root / Entry & Marketing:** `app/_layout.tsx`, `app/index.tsx`, `app/(landing)/index.tsx` & `_layout.tsx`, `app/(onboarding)/index.tsx` & `_layout.tsx`, `app/find-school.tsx`, `app/register.tsx`.
- **Platform Admin Portal (`app/(platform)/`):** `_layout.tsx`, `login.tsx`, `dashboard.tsx`.
- **Tenant Auth Flows (`app/(tenant)/`):** `_layout.tsx`, `login.tsx`, `admin-login.tsx`, `signup.tsx`, `setup.tsx`, `forgot-password.tsx`.
- **Student Portal (`app/(tenant)/(student)/` — 19 screens + `_layout.tsx`):** `dashboard.tsx`, `results.tsx`, `timetable.tsx`, `payments.tsx`, `courses.tsx`, `course-form.tsx`, `transcript.tsx`, `gpa.tsx`, `clearance.tsx`, `qr-attendance.tsx`, `chat.tsx`, `social.tsx`, `voting.tsx`, `calendar.tsx`, `notifications.tsx`, `profile.tsx`, `settings.tsx`, `ai.tsx`, `more.tsx`.
- **Institution Admin Portal (`app/(tenant)/(admin)/` — 18 screens + `_layout.tsx`):** `dashboard.tsx`, `approvals.tsx`, `students.tsx`, `students/[id].tsx`, `bulk-import.tsx`, `academic.tsx`, `sessions.tsx`, `results.tsx`, `grading.tsx`, `fees.tsx`, `payment-gateway.tsx`, `paystack.tsx`, `idcards.tsx`, `elections.tsx`, `news.tsx`, `notifications.tsx`, `timetable.tsx`, `settings.tsx`, `more.tsx`.
- **Lecturer Portal (`app/(tenant)/(lecturer)/` — 9 screens + `_layout.tsx`):** `dashboard.tsx`, `courses.tsx`, `course-detail.tsx`, `students.tsx`, `results.tsx`, `attendance.tsx`, `handouts.tsx`, `timetable.tsx`, `more.tsx`.
- **Parent Portal (`app/(tenant)/(parent)/` — 6 screens + `_layout.tsx`):** `dashboard.tsx`, `results.tsx`, `payments.tsx`, `attendance.tsx`, `calendar.tsx`, `more.tsx`.

### 1.3 Contexts, Libraries & Design System (`gmis-app/`)
- **Contexts:** `ThemeContext.tsx`, `TenantContext.tsx`, `AuthContext.tsx`, `DrawerContext.tsx`.
- **Libraries (`lib/`):** `supabase.ts`, `grading.ts`, `helpers.ts`, `cache.ts`, `notifications.ts`, `realtime.ts`, `responsive.ts`, `useAutoLoad.ts`.
- **Design System:** `theme/tokens.ts`, `styles/shared.ts`, `components/ui/*` (22 exports), `components/layout/*` (6 files).

---

## 2. Database Architecture Audit (Verified vs. Inferred)

### 2.1 Master Platform DB (`arbgvtpjcvfcckepdhef`)
**Source verified:** `gmis-app/supabase/platform-security-fixes.sql`, `fix-org-registration-storage.sql`, `register.tsx`, `(platform)/dashboard.tsx`.  
*(Note: No consolidated `platform-setup.sql` DDL exists in the repo; exact columns on `organizations`, `subscription_plans`, `org_payments`, `audit_logs`, `platform_admins` are inferred from policies, views, and TypeScript queries.)*
- **Tables & Views:** `organizations`, `org_public` view (excludes `supabase_service_key`), `organization_documents`, `features`, `org_feature_toggles`, `platform_admins`, `subscription_plans`, `org_payments`, `audit_logs`.
- **Storage:** `org-documents` public bucket (5 MB limit, PDF/JPG/PNG, anon insert enabled).
- **Triggers/Functions:** `update_updated_at()`, `provision_org_features(p_org_id)`, `on_org_approved()`, `auto_lock_overdue_orgs()`.

### 2.2 Tenant DB (`lwcwfofplegdgdsvwbus` / `gmis-app/supabase/tenant-setup.sql`)
**34 Tables defined in `tenant-setup.sql`** across 9 domains (Sessions/Semesters, Faculties/Departments, Admin/Lecturers/Students, Courses/Registrations/Edit Requests, Results, Timetable/Exams/QR/Attendance, Fees/Gateways/Payments, Notifications/News/Announcements/Chat/Social, Calendar/Elections, Clearance/Settings).  
**Functions & Triggers:** `update_updated_at()`, `lock_result_on_submit()`, `calculate_gpa(uuid, varchar, varchar)`.

---

## 3. Critical Code, Schema & Security Discrepancies Found (Expanded v2)

| # | Area | Verified Discrepancy / Bug | Impact |
| :- | :--- | :--- | :--- |
| **1** | **Master DB RLS vs Frontend** | `platform-security-fixes.sql` revokes `SELECT` on `organizations` from `anon`/`authenticated` and adds `org_public` view, **but** `find-school.tsx:134` and `register.tsx:312` still query `organizations` directly. | School search and slug availability checks fail under hardened platform RLS. |
| **2** | **Platform Admin Auth Gate** | `app/(platform)/_layout.tsx` only blocks tenant subdomains; authentication verification happens inside `dashboard.tsx:128` `useEffect` rather than at layout level. Also `platform-security-fixes.sql` has no `SELECT` policy for `platform_admins` to read all `organizations` (`public_read_approved_orgs` only exposes `'approved'`, and `REVOKE SELECT ON organizations` revokes table SELECT!). | Platform admin dashboard queries to `organizations` (`pending`/`locked`/`rejected`) depend on `service_role` or undocumented policies not reflected in `platform-security-fixes.sql`; layout flashes before redirect. |
| **3** | **Institution Registration Flow** | `app/register.tsx` collects and validates admin `password` / `confirm_password` on Step 2, then **never uses or transmits it** in `submit()`. `platform-security-fixes.sql:145` requires `auth.uid() IS NOT NULL` on `organization_documents` insert while `fix-org-registration-storage.sql:63` sets `TO anon`. | Conflicting migration scripts; discarded admin password. |
| **4** | **Automated Provisioning & Secret Naming Missing** | `AUTOMATION-PROPOSAL.md` proposes `provision-institution` Edge Function using unstandardized draft secret names (`SUPABASE_MANAGEMENT_API_KEY`, `SMTP_*`), but only `keep-alive` exists in `supabase/functions/`. `/(platform)/dashboard.tsx` merely updates `status = 'approved'`, and long-running project boot + PostgreSQL migrations require a dedicated secure Provisioning Worker beyond Edge Function runtime limits. | Manual ~20 min setup per school; no `schema_migrations` version tracking; no failure recovery state (`provision_failed`). |
| **5** | **Feature Toggles Disconnected** | `TenantContext.tsx:98` hardcodes `features: []`. `admin/settings.tsx:52` queries `org_feature_toggles` from the **tenant DB**, even though `org_feature_toggles` exists only in the **platform master DB**. Furthermore, `admin/settings.tsx:101` lets a school admin mutate `org_feature_toggles` directly. | Platform feature toggles have **zero runtime effect**; entitlement model conflates platform plan controls with school-level module toggles. |
| **6** | **Outdated Docs on RLS** | `CLAUDE.md` and `AGENTS.md` state *"RLS is disabled on all tenant tables"*, contradicting `SECURITY_REMEDIATION.md` and `tenant-setup.sql:861-1045`. | Misleads developers into writing unauthenticated client queries. |
| **7** | **Parent RLS Blind Spot & Logout Bug** | `tenant-setup.sql` has **zero RLS policies** matching `parent_supabase_uid = auth.uid()` on `students`, `results`, `attendance_records`, or `student_payments`. `parent/results.tsx`, `payments.tsx`, and `attendance.tsx` pass `onLogout={async () => {}}` (no-op). | Parents are denied read access under `tenant-setup.sql` RLS and cannot sign out from sub-pages. |
| **8** | **Lecturer Excess Access & Attendance RLS Gap** | `tenant-setup.sql:925` (`admin_all_students`) gives **all active lecturers unrestricted `FOR ALL` (SELECT/INSERT/UPDATE/DELETE) access to ALL students** in the school. Meanwhile `lecturer/attendance.tsx:182` upserts `attendance_records`, which has **no lecturer INSERT/UPDATE RLS policy** in `tenant-setup.sql`. | Severe over-privilege on `students`; broken manual attendance under RLS. |
| **9** | **Pre-Auth Account Setup RLS Failure (`setup.tsx`)** | **New v2 finding:** `app/(tenant)/setup.tsx` for `?role=lecturer|admin|parent` executes unauthenticated `SELECT` and post-`signUp` `UPDATE` directly on `lecturers`, `admin_users`, and `students` (`lines 109-248`). Under `tenant-setup.sql` RLS (`admins_read_self`, `student_read_own`, `admin_write_lecturers`), all three activation flows fail when `supabase_uid` is `NULL`! | Admin, Lecturer, Parent, and imported Student account self-setup cannot work under RLS without the hardened `claim_institution_account(p_role TEXT)` `SECURITY DEFINER` RPC (verifying confirmed email & unclaimed identity). |
| **10** | **Student Record Protection & Missing SQL in `tenant-setup.sql`** | `tenant-setup.sql` lacks `register_student()` RPC (`signup.tsx:216`), `lookup_student_by_matric()` RPC (`AuthContext.tsx:258`), `claim_institution_account(p_role TEXT)` RPC, `record_qr_attendance(...)` RPC, `course_materials` table (`handouts.tsx:74`), `rejected` status (`fix-reject-and-parent.sql`), `academic_calendar.is_published`, and still contains vulnerable `admins_can_insert WITH CHECK (auth.uid() IS NOT NULL)` (`line 985`). Also `forgot-password.tsx:97` queries `students` directly instead of RPC, `qr-attendance.tsx:358` tries to `UPDATE qr_codes.used_count` as a student (disallowed by RLS), and `admin/students.tsx` + `bulk-import.tsx` insert students with `supabase_uid = null` with no student activation flow in `setup.tsx`. | Clean DB provisions from `tenant-setup.sql` fail signup, login, handouts, password reset, QR counters, and imported student onboarding; `admins_can_insert` poses a privilege escalation risk. |
| **11** | **Client-Side Payment Verification, Amount Spoofing & Secret Exposure** | `student/payments.tsx:116` creates and updates `student_payments.status = 'success'` directly from browser JS (`student_manage_own_payments FOR ALL`), allowing spoofed payment creation/amounts and forged `'success'` status. `payment_gateways.credentials` (`secret_key`, `webhook_secret`) and `org_settings.paystack_secret_key` are exposed to client queries in `admin/payment-gateway.tsx` and `tenant-setup.sql:915` (`auth_read_org_settings` allows any student to `SELECT *` from `org_settings`, including `paystack_secret_key`!). | **Critical vulnerability:** Any authenticated student can read `org_settings.paystack_secret_key` via REST API (`tenant-setup.sql:915`), fabricate payment rows, and forge `student_payments.status = 'success'` (`line 953`)! |
| **12** | **Query & Schema Mismatches Across Portals** | `parent/payments.tsx:48` queries `payment_reference` and `fee_structure` (`tenant-setup.sql` has `reference` and no `fee_structure_id` FK); `student/transcript.tsx:68` selects `faculties(name)` directly on `students`; `student/calendar.tsx:67` filters `is_published` (missing column); `student/timetable.tsx:86` filters `department_id` on `timetable` (missing column); `lecturer/results.tsx:126` omits `score` on upsert while `admin/results.tsx:229` reads `score`. | Runtime query failures or incomplete data across portals. |
| **13** | **XSS & Hardcoded Localization/Tertiary Constraints** | Printable HTML (`transcript.tsx`, `course-form.tsx`, `payments.tsx`) injects unescaped DB strings; `admin/news.tsx:60-64` uses raw emojis; `payments.tsx:111` multiplies amount by `100` assuming 2-decimal `NGN`; `tenant-setup.sql` & `lib/grading.ts` & `lib/helpers.ts` & `sessions.tsx` & `register.tsx` hardcode `100..600`, `40/60`, 5.0 GPA, `NGN`, `en-NG`, and Nigerian states/docs. | Blocks international currencies (e.g., XOF 0-decimal in Benin Republic) and global/K-12 education systems. |
