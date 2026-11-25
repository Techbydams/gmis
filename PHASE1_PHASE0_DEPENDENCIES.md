# Phase 1 → Phase 0 Dependency Contract (`PHASE1_PHASE0_DEPENDENCIES.md`)

**Branch:** `feat/phase-1-global-onboarding`  
**Phase Scope:** Phase 1 ONLY (Global Onboarding, Multi-Level Institution Categories, Vault Key Protection, Control-Plane Dispatcher & Dedicated Provisioning Worker)  
**Concurrent Owner of Phase 0:** OpenCode on `fix/phase-0-security-stabilization`

---

## 1. Strict Separation Boundary

To guarantee zero merge collisions or overwrites with OpenCode's concurrent Phase 0 work:
- Phase 1 modifies **only** isolated Phase 1 artifacts, migration files under `gmis-app/supabase/migrations/phase1/` (numbered `0002_*`), `supabase/functions/provision-institution/`, `workers/provisioning-worker/`, `gmis-app/lib/phase1/`, `gmis-app/components/platform/`, plus cleanly scoped upgrades in `gmis-app/app/register.tsx` and `gmis-app/app/(platform)/dashboard.tsx`.
- Phase 1 **does not modify**:
  - `gmis-app/supabase/platform-security-fixes.sql`
  - `gmis-app/supabase/tenant-setup.sql`
  - Phase 0 migrations / rollbacks
  - `gmis-app/app/(platform)/_layout.tsx`
  - `gmis-app/app/(tenant)/**`
  - `gmis-app/app/find-school.tsx`
  - `gmis-app/context/AuthContext.tsx` and `gmis-app/context/TenantContext.tsx`
  - Frozen `gmis/` Vite codebase

---

## 2. Platform Master DB (`arbgvtpjcvfcckepdhef`) Contracts Required from Phase 0

| Dependency | Expected Phase 0 Contract | How Phase 1 Uses It | Integration Check on Merge |
| :--- | :--- | :--- | :--- |
| **`platform_schema_migrations`** | Table tracking Platform Master DB DDL versions (`version`, `description`, `checksum`, `applied_at`). | Phase 1 forward migration `0002_platform_phase1_onboarding_and_provisioning.sql` uses `CREATE TABLE IF NOT EXISTS` defensively and inserts version `'0002_platform_phase1_onboarding_and_provisioning'`. | Confirm table name matches OpenCode's exact Phase 0 table name (e.g., `platform_schema_migrations` vs `schema_migrations`). |
| **`organizations` Vault & RLS** | `vault_service_key_id UUID`, `supabase_service_key` excluded from client projections / nullified, and active `platform_admins` (`is_active = TRUE`) granted `SELECT, UPDATE`. | `0002` adds `category_id`, `enabled_stages`, localization fields, `vault_db_pass_id`, `hosting_mode`, `schema_version`, health fields; `ProvisioningWorker` encrypts tenant `service_role` & `db_pass` in Supabase Vault; `dashboard.tsx` projects explicit non-secret columns only. | Verify Phase 0 column names (`vault_service_key_id`) and admin RLS policy names don't conflict. |
| **`check_slug_available(p_slug TEXT)`** | `SECURITY DEFINER SET search_path = public, pg_catalog` returning `BOOLEAN`; `REVOKE ALL FROM PUBLIC`, `GRANT EXECUTE TO anon, authenticated`. | Phase 1 (`0002`) executes `CREATE OR REPLACE FUNCTION public.check_slug_available(p_slug TEXT)` extending uniqueness checks across both `organizations.slug` AND active `institution_applications.proposed_slug` (`status NOT IN ('rejected','draft')`). | Ensure Phase 1 runs after Phase 0 `0001` so the `OR REPLACE` definition is the active version. |
| **`org_public` View** | Safe view exposing `id, name, slug, logo_url, supabase_url, supabase_anon_key, status, type, state, country WHERE status = 'approved'`; `REVOKE SELECT ON organizations FROM anon, authenticated`. | Phase 1 extends `org_public` safely with `category_id, enabled_stages, country_code, currency_code, currency_minor_units, locale, timezone, default_language, date_format` without exposing secrets or pending/rejected rows. | Confirm `org_public` retains every Phase 0 column and `security_invoker` / `GRANT SELECT` setting. |
| **`organization_documents` & `org-documents` Storage** | Reconciled pre-auth registration uploads and `platform_admins` document review access (`platform-security-fixes.sql` vs `fix-org-registration-storage.sql`). | Phase 1 drops the hardcoded Nigerian constraint `CHECK (document_type IN ('cac','nuc','letterhead'))` to support international doc keys (`VARCHAR NOT NULL`), adds `application_id` linkage, and links uploaded files inside `submit_institution_application()`. | Verify Phase 0 storage upload path conventions match `${proposed_slug}/${doc_type_key}/...`. |
| **`get_tenant_features(p_org_id UUID)`** | `SECURITY DEFINER SET search_path = public, pg_catalog` returning enabled feature flags only for `'approved'` orgs. | Existing tenant hydration remains untouched; Phase 1 adds `applicable_sectors`, `is_entitlement_gated`, `default_enabled`, `sort_order` metadata to `features`. | Confirm no breaking column changes on `features` or `org_feature_toggles`. |
| **`provision_org_features(p_org_id UUID)`** | Authorized for `pg_trigger_depth() > 0`, active `platform_admins`, or `service_role`. | Triggered automatically when the Provisioning Worker transitions `organizations.status = 'approved'` upon completing provisioning (`STEP_7_ACTIVATE`). | Confirm template `default_features TEXT[]` aligns with `features.key`. |
| **`platform_admins` & `audit_logs`** | `is_active = TRUE` checked in `(platform)/_layout.tsx` and DB policies; tightened `audit_logs` RLS allowing authenticated active admin audit writes / `service_role`. | `provision-institution` Edge Function and `dashboard.tsx` reject inactive admins (`is_active = FALSE`) and log `REVIEW_APPLICATION`, `PROVISION_TRIGGERED`, `PROVISION_RETRIED`, `CATEGORY_UPDATED`, `TEMPLATE_UPDATED`, `HEALTH_CHECK_RUN` to `audit_logs`. | Verify `audit_logs.admin_id` accepts `platform_admins.id` (NOT raw `auth.uid()` if FK targets `platform_admins(id)`). |

---

## 3. Tenant DB Contracts Required by the Automated Provisioning Worker

When `workers/provisioning-worker/` provisions a fresh tenant (`managed_create` or `byo_verified`), its transactional migration runner expects the canonical Phase 0 baseline schema as **Migration `0001_tenant_phase0_baseline.sql`**:

| Tenant Contract | Expected Interface | How Phase 1 Worker Uses / Verifies It |
| :--- | :--- | :--- |
| **`schema_migrations`** | `(version VARCHAR PRIMARY KEY, description TEXT NOT NULL, checksum VARCHAR NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())` | Worker acquires `pg_advisory_lock`, creates `schema_migrations` `IF NOT EXISTS`, skips matching SHA-256 checksums on retry, rejects checksum drift, and inserts applied rows atomically inside `BEGIN ... COMMIT`. |
| **`admin_users`** | `(id UUID PK, supabase_uid UUID UNIQUE, email VARCHAR UNIQUE, full_name VARCHAR, role VARCHAR CHECK IN ('super_admin','admin','registrar','bursary'), is_active BOOLEAN)` | Worker (`STEP_6_CREATE_ADMIN`) checks Auth user by `admin_email`, creates or locates Supabase Auth UID, upserts `admin_users` with `role = 'super_admin', is_active = TRUE, supabase_uid = <uid>`, and dispatches an onboarding password-setup invite via `PROVISIONING_EMAIL_API_KEY`. |
| **`claim_institution_account(p_role TEXT)`** | Phase 0 canonical `SECURITY DEFINER` RPC requiring `auth.uid() IS NOT NULL`, `auth.users.email_confirmed_at IS NOT NULL`, `lower(email)` match on unclaimed record. | Replaces the discarded Step 2 password from old `register.tsx`: invited institutional `super_admin` confirms email / sets password via invite link, and if needed uses `/(tenant)/setup` calling `claim_institution_account('admin')`. |
| **`org_settings` + `org_settings_public`** | Single-row institutional configuration without client-exposed secrets (`paystack_secret_key` isolated in `payment_gateway_secrets`). | Worker (`STEP_5_SEED`) populates `org_settings.school_name`, `school_email`, `country`, `state`, and baseline session/semester defaults idempotently from `institution_applications` + selected `academic_structure_templates`. Note: additional Phase 2 localization columns on `org_settings` will attach cleanly in Phase 2 migration `0002_tenant_...`. |
| **`grading_system` & `academic_sessions` / `semesters`** | Baseline grading bands and session/semester tables cleanly structured. | Worker (`STEP_5_SEED`) seeds template `grading_seed` into `grading_system` (`ON CONFLICT DO NOTHING`) if custom bands are supplied cleanly within `CHECK (grade_point >= 0 AND grade_point <= 5)`, plus initial session/terms. |
| **`payment_gateway_secrets` & `student_payments` RLS** | Secret keys stripped from client-readable `payment_gateways` and protected via `service_role` only. | Preserved intact in Worker baseline DDL runner (`tenant_baseline.sql` synced on merge with OpenCode's Phase 0 finalized baseline). |

---

## 4. Coordinated Shared Files (Reconciliation Checklist Before Merging to `expo-migration`)

Only **two** UI files already touched or scheduled in Phase 0 also receive Phase 1 changes:
1. **`gmis-app/app/register.tsx`**:
   - **Phase 0 change expected:** Use `check_slug_available()` instead of direct `organizations` `SELECT`; storage upload compliance.
   - **Phase 1 change implemented:** Replaced hardcoded Nigerian fields & discarded Step 2 password with dynamic `institution_categories`, `academic_structure_templates`, multi-stage selector (`selected_stages TEXT[]`), multi-country/currency/timezone/language inputs, dynamic country regulatory doc uploads (`org-documents`), `check_slug_available()` RPC call, and `submit_institution_application()` RPC call.
2. **`gmis-app/app/(platform)/dashboard.tsx`**:
   - **Phase 0 change expected:** Explicit column selection excluding `supabase_service_key`, active `platform_admins` check (`is_active = TRUE`), `audit_logs` insertion, relying on `(platform)/_layout.tsx` auth gate.
   - **Phase 1 change implemented:** Preserves all Phase 0 safeguards (zero `supabase_service_key` selection, active `is_active = TRUE` lookup, `audit_logs` inserts) while adding modular tabs implemented in `gmis-app/components/platform/` (`ApplicationsPanel`, `ProvisioningPanel`, `CategoriesPanel`, `TemplatesPanel`, `TenantHealthPanel`).

---

## 5. Secrets & Execution Environment Contract

Canonical secrets required at Phase 1 deployment (never committed, never read on client):
- `PLATFORM_SUPABASE_URL` (Edge Functions + Provisioning Worker)
- `PLATFORM_SERVICE_ROLE_KEY` (Edge Functions + Provisioning Worker)
- `PROVISIONING_WORKER_URL` (`provision-institution` Edge Function)
- `PROVISIONING_WORKER_SIGNING_SECRET` (`provision-institution` Edge Function + Provisioning Worker)
- `SUPABASE_MANAGEMENT_TOKEN` (Dedicated Provisioning Worker ONLY)
- `SUPABASE_ORG_ID` (Dedicated Provisioning Worker ONLY)
- `SUPABASE_DEFAULT_REGION` (Dedicated Provisioning Worker ONLY)
- `PROVISIONING_EMAIL_API_KEY` (Dedicated Provisioning Worker ONLY)

> **Important Integration Note:** Phase 1's `workers/provisioning-worker/` ships a clean SQL baseline runner (`src/sql/0001_tenant_phase0_contract.sql`). During final Phase 0 + Phase 1 integration after OpenCode merges `fix/phase-0-security-stabilization`, update/sync `0001_tenant_phase0_contract.sql` directly from OpenCode's finalized Phase 0 `tenant-setup.sql` baseline and re-run `node --test` + staging dry-run.
