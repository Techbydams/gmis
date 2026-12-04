# GMIS Multi-School Groups — Design (Phase 7, proposed)

**Status:** design only (2026-12-04). Not built. Nothing here changes existing behaviour.
**Goal:** let one owner (a district office, a group of schools, a proprietor with several campuses) oversee several GMIS schools: one login, consolidated dashboards, shared settings, without breaking per-school isolation.

## 1. Constraints from the current architecture

- Every school is its **own Supabase project** (tenant DB). There is no cross-tenant SQL. Any group view must **aggregate across projects**, server-side.
- The platform DB (`arbgvtpjcvfcckepdhef`) already knows every school (`organizations`, `org_public`, Vault-held credentials, provisioning worker).
- RLS isolation and the security rules in `CLAUDE.md` stay intact. A group admin is **not** a tenant admin by default.

## 2. Data model (platform DB, new migration `00xx_platform_groups.sql`)

| Table | Purpose |
|---|---|
| `institution_groups` | `id, name, slug (unique), country_code, default_language, logo_url, plan_id, is_active` |
| `institution_group_members` | `group_id → institution_groups, org_id → organizations (unique), role ('member','flagship'), joined_at` |
| `group_admins` | `group_id, supabase_uid (platform auth), role ('owner','analyst','academic_lead'), is_active` |
| `group_settings_templates` | `group_id, kind ('grading','calendar','fees','terminology'), payload jsonb, version` — shared defaults pushed to member schools |
| `group_summary_snapshots` | `group_id, org_id, period_label, metrics jsonb, captured_at` — cached aggregates (no PII) |

RLS: group admins read their group's rows only (`EXISTS group_admins WHERE supabase_uid = auth.uid()`). Platform admins manage everything. No tenant data is copied in raw form.

## 3. Aggregation (no PII leaves a school by default)

1. **Tenant RPC `get_tenant_summary(p_period_label text)`** — `SECURITY DEFINER`, callable **only by `service_role`**. Returns counts and aggregates:
   - enrolment by stage/level
   - attendance rate
   - fee collection (minor units + currency)
   - average score per stage
   - pass rate
   - report cards published
   - staff attendance rate

   It returns no names or identifiers.
2. **Edge Function `group-summary`** (platform): verifies the caller is an active `group_admins` row, then for each member school:
   - reads the school's service key from Vault;
   - calls `get_tenant_summary`;
   - writes `group_summary_snapshots`;
   - returns the merged result.

   Bounded concurrency, per-school timeout, partial results marked "unavailable".
3. **Scheduled refresh** (nightly cron) keeps snapshots warm. Dashboards read snapshots first.
4. **Drill-down to individuals** (optional, later) requires the school's own consent flag `org_settings.share_with_group = true`, enforced inside the tenant RPC, plus an audit log entry in both DBs.

## 4. Shared settings

- A group admin edits a `group_settings_templates` row (for example, a grading scale and blueprint, or a term calendar).
- **Push** = the provisioning worker (already holds per-school credentials and the SQL runner) calls existing tenant RPCs per member school:
  - `seed_grading_preset`
  - `instantiate_academic_template`

  Each push is idempotent and logged per school. Schools can opt out of a template kind.
- New schools joining a group get the group's templates at provisioning (worker step after baseline migrations).

## 5. App surface

- New route group `app/(group)/`:
  - `dashboard`: KPIs per school and per stage, trend lines.
  - `schools`: member list with health, from `tenant_health_checks`.
  - `templates`
  - `reports`: CSV/PDF exports via `lib/print`.
- Auth: platform Supabase session, guarded in `(group)/_layout.tsx` like `(platform)`.
- Uses the existing design system, terminology (`useTerminology`) and formatters (multi-currency groups show per-currency totals, never converted silently).

## 6. Security checklist

- `get_tenant_summary`: service_role only; no PII; rate-limited via `enforce_rate_limit`.
- Edge function: JWT verification, group membership check, Vault reads, no secrets in responses or logs.
- Attack tests:
  - a group admin of group A gets nothing for group B;
  - a tenant user calling the summary RPC directly is denied;
  - with sharing off, drill-down returns zero rows.

## 7. Delivery plan (when scheduled)

1. Platform migration and RLS, with tests on the staging harness.
2. Tenant migration: `get_tenant_summary`, plus a `share_with_group` flag on `org_settings`.
3. `group-summary` Edge Function and nightly snapshot.
4. `(group)` screens.
5. Template push through the provisioning worker.
6. Docs and runbook.

Estimated size: similar to Phase 1, in its own session or branch.
