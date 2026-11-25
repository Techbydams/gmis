# GMIS Phase 0 Production-Safety Runbook (`AC-0.9`)

**Projects Covered:**
- Platform Master DB: `arbgvtpjcvfcckepdhef`
- Live Tenant DB (ESTAM): `lwcwfofplegdgdsvwbus`

**Related:** `PAYMENT_ARCHITECTURE.md` (server-side cross-tenant payment verification), `tests/verify_phase0_security.sql` (structural audit), repository `scripts/phase0/` (isolated staging harness + RLS attack suites).

---

## 1. Pre-Migration Checklist (Mandatory Before Production Execution)

1. **Verify Live Schema & RLS Snapshot (Read-Only):**
   - Confirm exposed OpenAPI tables/RPCs match audit baseline (`organizations`, `org_public`, `org_feature_toggles`, `students`, `course_materials`, `payment_gateway_secrets`, `payment_verification_logs`, etc.).
   - Confirm existing ESTAM baseline row counts across `students`, `lecturers`, `admin_users`, `courses`, `semester_registrations`, `results`, `student_payments`, and `org_feature_toggles`.

2. **Take and Verify Backups:**
   - Export compressed logical backups with `pg_dump` before any DDL/DML:
     ```powershell
     pg_dump "$env:PLATFORM_DB_URL" --format=custom --no-owner --file="backup_platform_arbgvtpjcvfcckepdhef_$(Get-Date -Format yyyyMMdd_HHmm).dump"
     pg_dump "$env:TENANT_DB_URL"   --format=custom --no-owner --file="backup_tenant_lwcwfofplegdgdsvwbus_$(Get-Date -Format yyyyMMdd_HHmm).dump"
     ```
   - Verify backup readability:
     ```powershell
     pg_restore --list backup_platform_*.dump | Select-Object -First 25
     pg_restore --list backup_tenant_*.dump   | Select-Object -First 25
     ```
   - Also trigger a manual Supabase Dashboard backup/snapshot checkpoint.

3. **Run Against Staging or Isolated Database Clone:**
   - Restore backups into an isolated clone / staging Supabase project first.
   - Verify pre-migration ESTAM workflows on clone.
   - When a true clone is unavailable, use the standalone PostgreSQL staging harness in repository `scripts/phase0/`:
     - `staging_harness.sql` — Supabase-compatible `anon`/`authenticated`/`service_role` roles, `auth.uid()`/`auth.role()`, Vault stand-in and default grants.
     - `platform_staging_tables.sql` — master table skeleton.
     - Load `gmis-app/supabase/platform-security-fixes.sql` and `gmis-app/supabase/tenant-setup.sql` as canonical baselines.
     - This validates SQL syntax, migration ordering, idempotency, rollback and real RLS behaviour. It is **not** a byte-for-byte production clone.

4. **Perform Transactional Dry Runs:**
   ```powershell
   psql "$env:STAGING_PLATFORM_DB_URL" -v ON_ERROR_STOP=1 -f 0001_platform_phase0_security.sql
   psql "$env:STAGING_PLATFORM_DB_URL" -v ON_ERROR_STOP=1 -f 0001b_estam_feature_baseline.sql
   psql "$env:STAGING_TENANT_DB_URL"   -v ON_ERROR_STOP=1 -f 0001_tenant_phase0_security_and_parity.sql
   ```
   - Re-run each script a second time to verify idempotency (`0` errors).
   - Run the structural `pg_proc` audit and the real RLS attack suites listed below.

---

## 2. Production Rollout & Verification Sequence

1. **Apply Master DB Migrations:**
   - Run `0001_platform_phase0_security.sql`.
   - Review ESTAM feature toggles and run `0001b_estam_feature_baseline.sql` (snapshot table enables exact rollback).
2. **Apply Tenant DB Migration (`lwcwfofplegdgdsvwbus`):**
   - Run `0001_tenant_phase0_security_and_parity.sql`.
   - Deploy `supabase/functions/verify-payment/index.ts` and configure `PLATFORM_SUPABASE_URL`, `PLATFORM_SERVICE_ROLE_KEY`. See `PAYMENT_ARCHITECTURE.md` for tenant resolution, ownership checks, replay protection and the audit ledger.
3. **Execute the actual test suites (all paths relative to repo root):**
   ```powershell
   psql "$env:STAGING_TENANT_DB_URL"   -v ON_ERROR_STOP=1 -f gmis-app/supabase/migrations/phase0/tests/verify_phase0_security.sql
   psql "$env:STAGING_TENANT_DB_URL"   -v ON_ERROR_STOP=1 -f scripts/phase0/rls_attack_tests.sql
   psql "$env:STAGING_PLATFORM_DB_URL" -v ON_ERROR_STOP=1 -f gmis-app/supabase/migrations/phase0/tests/verify_phase0_security.sql
   psql "$env:STAGING_PLATFORM_DB_URL" -v ON_ERROR_STOP=1 -f scripts/phase0/platform_attack_tests.sql
   ```
4. **Sync Repo Canonical Setup:**
   - `gmis-app/supabase/platform-security-fixes.sql` and `gmis-app/supabase/tenant-setup.sql` must remain aligned with the hardened Phase 0 state for all future clean setups.
5. **Regression:**
   - Smoke-test Student, Lecturer, Admin and Parent login/signup, course registration, results/CGPA, QR and manual attendance, payments, calendar, timetable, clearance and feature navigation on `estamuniversity.gmis.app` **only after staging passes**.

---

## 3. Rollback Procedures

If any post-migration check fails:
- Platform DB rollback:
  ```powershell
  psql "$env:PLATFORM_DB_URL" -v ON_ERROR_STOP=1 -f rollback/0001b_estam_feature_baseline_rollback.sql
  psql "$env:PLATFORM_DB_URL" -v ON_ERROR_STOP=1 -f rollback/0001_platform_phase0_security_rollback.sql
  ```
- Tenant DB rollback:
  ```powershell
  psql "$env:TENANT_DB_URL" -v ON_ERROR_STOP=1 -f rollback/0001_tenant_phase0_security_and_parity_rollback.sql
  ```
- If structural rollback is insufficient, restore directly from the verified `.dump` backup via `pg_restore`.

**Rollback safety notes:** the forward migrations never drop student, lecturer, payment, attendance or academic rows; new columns are retained on rollback to avoid destroying history. The platform rollback restores plaintext service keys from Vault before changing policies. All rollback scripts return the database to the *less secure* pre-Phase-0 policy state and must never be used in production without explicit approval; reapply the canonical hardened baseline immediately afterwards.
