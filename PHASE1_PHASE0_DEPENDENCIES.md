# Phase 1 → Phase 0 Dependency & Reconciliation Matrix (`PHASE1_PHASE0_DEPENDENCIES.md`)

**Branch:** `integration/phase-0-phase-1` (reconciled from `fix/phase-0-security-stabilization` + `feat/phase-1-global-onboarding`)  
**Scope:** Verified interface mapping between Phase 0 Security Stabilization and Phase 1 Global Onboarding & Provisioning Architecture.

---

## 1. Platform Master DB (`arbgvtpjcvfcckepdhef`) Reconciled Contracts

| Object / Contract | Phase 0 Baseline (`0001`, `0001b`) | Phase 1 Extension (`0002`) | Integration Resolution Applied |
| :--- | :--- | :--- | :--- |
| **`platform_schema_migrations`** | Created cleanly in `0001_platform_phase0_security.sql` | Records `0002_platform_phase1_onboarding_and_provisioning` | Confirmed identical table & primary key schema; tested on PostgreSQL 18 staging (`0001`, `0001b`, `0002` + rollback + reapply). |
| **`organizations` & Vault** | Added `vault_service_key_id`, Vault encryption block, active `platform_admins` `SELECT`/`UPDATE` policies, `REVOKE SELECT FROM anon, authenticated`. | Added `category_id`, `enabled_stages`, `country_code`, `currency_code`, `currency_minor_units`, `locale`, `timezone`, `default_language`, `date_format`, `supabase_project_id`, `vault_db_pass_id`, `hosting_mode`, `schema_version`, health check fields. | Preserved all Phase 0 RLS policies; added hardened `create_vault_secret()` & `read_vault_secret()` `SECURITY DEFINER` RPCs (`service_role` only, `SET search_path = public, pg_catalog`) so both Provisioning Worker Vault writes and `verify-payment` fallback decryption work reliably. |
| **`org_public` View** | Exposes `id..country` (`WHERE status='approved'`), `security_invoker = false`, `REVOKE ALL FROM PUBLIC`, `GRANT SELECT TO anon, authenticated, service_role`. | Appends `category_id`, `enabled_stages`, `country_code`, `currency_code`, `currency_minor_units`, `locale`, `timezone`, `default_language`, `date_format`. | Appended trailing columns AFTER `country` (PostgreSQL `CREATE OR REPLACE VIEW` rule), retained `security_invoker = false` & grants; paired rollback restores Phase 0 column list. |
| **`check_slug_available(p_slug)`** | Rejects active `organizations` (`status <> 'rejected'`), reserved slugs, invalid slugs. Grants `anon, authenticated, service_role`. | Extends uniqueness check across active `institution_applications` (`status NOT IN ('rejected','draft')`). | Kept `o.status <> 'rejected'` compatibility & `service_role` grant; blocks double-booking during pre-provisioning review. |
| **`features` & `org_feature_toggles`** | Canonical feature keys defined in `gmis-app/lib/features.ts` + ESTAM baseline in `0001b_estam_feature_baseline.sql`. | `academic_structure_templates.default_features` seeds per-institution toggles. | Updated all 9 templates in `0002` to emit canonical Phase 0 `FEATURE_KEYS` (`essa_fee_payment`, `semester_reg`, `gpa_calculator`, `id_card_gen`, `voting_system`, etc.). |
| **`audit_logs` & `platform_admins`** | `is_active = TRUE` checked on all admin policies & `(platform)/_layout.tsx`; `audit_logs` restricted to `service_role` & active admins. | Review RPCs & Platform UI panels record `audit_logs` on every mutation. | Unified staging tables & RPC audit columns (`admin_id, org_id, action, details`). |
| **`organization_documents`** | `anon_insert_org_docs` restricts `/org-documents/` URLs on pending orgs; active admins `SELECT`/`UPDATE`. | Drops Nigerian-only `'cac','nuc','letterhead'` check; links pre-org uploads via `application_id` inside `submit_institution_application()`. | Enforced strict `'%/org-documents/%'` URL check inside `submit_institution_application()`. |

---

## 2. Canonical Tenant DB Synchronization (Worker ↔ Phase 0 Parity)

- **Resolved Single Source of Truth:** `workers/provisioning-worker/src/sql/tenantBaselineMigrations.ts` previously held a partial DDL subset. In the integrated branch, `loadCanonicalTenantMigrations()` reads the exact canonical repository files:
  1. `0000_tenant_canonical_baseline` → `gmis-app/supabase/tenant-setup.sql` (synchronized Phase 0 full schema + helpers + RLS + RPCs)
  2. `0001_tenant_phase0_security_and_parity` → `gmis-app/supabase/migrations/phase0/0001_tenant_phase0_security_and_parity.sql`
- `postgresRunner.ts` strips outermost `BEGIN;` / `COMMIT;` blocks when executing scripts inside its transactional SHA-256 `schema_migrations` wrapper.
- Verified on local PostgreSQL 18 (`gmis_new_tenant_stage` & `gmis_e2e_lifecycle_stage`) that newly provisioned institutions pass **100%** of `verify_phase0_security.sql` and `rls_attack_tests.sql` (Parent isolation, Lecturer scoping, `claim_institution_account`, `record_qr_attendance`, `initiate_student_payment`, `payment_gateway_secrets` secret isolation).

---

## 3. UI Conflict Resolutions Completed

1. **`gmis-app/app/register.tsx`:** Integrated Phase 1 global multi-level onboarding (`institution_categories`, `academic_structure_templates`, multi-stage selector, country/currency/timezone/language, Managed/BYO mode, dynamic `org-documents` upload, `submit_institution_application()` RPC, no discarded password) with Phase 0 `check_slug_available()` RPC and `/(landing)` navigation returns.
2. **`gmis-app/app/(platform)/dashboard.tsx`:** Preserved Phase 0 `(platform)/_layout.tsx` active-admin gate, explicit non-secret `SAFE_ORG_COLUMNS`, `approved_by`/`toggled_by` metadata, `audit_logs` recording, and added modular Phase 1 tabs (`ApplicationsPanel`, `ProvisioningPanel`, `CategoriesPanel`, `TemplatesPanel`, `TenantHealthPanel`).
3. **`gmis-app/app/(tenant)/_layout.tsx`:** Fixed pre-existing `TS2493` tuple index diagnostic (`segments[1] as string | undefined`) via Phase 0 route-gating integration.
