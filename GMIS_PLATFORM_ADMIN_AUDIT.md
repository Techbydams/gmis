# GMIS Platform Admin Audit (2026-12-04)

Scope: the DAMS Technologies **platform admin** side, meaning the master-DB console that reviews institution applications, provisions tenants, toggles features and locks schools. School (tenant) admins are out of scope.

## 1. What exists today

| Piece | File | Notes |
|---|---|---|
| Sign-in | `gmis-app/app/(platform)/login.tsx` | Master Supabase Auth email + password, then checks `platform_admins` (active) |
| Guard | `gmis-app/app/(platform)/_layout.tsx` | Blocks school subdomains; non-login routes need an active `platform_admins` row |
| Console | `gmis-app/app/(platform)/dashboard.tsx` | Tabs: Dashboard, Applications, Provisioning, Categories, Templates, Tenant Health, Legacy Pending, Approved, Features, Billing |
| Panels | `gmis-app/components/platform/*` | Applications, Provisioning, Categories, Templates, Tenant Health |
| Data access | `gmis-app/lib/phase1/api.ts` | Review RPC, provisioning dispatch, audit log writes |
| DB | `migrations/phase0/0001_platform_*`, `phase1/0002_*`, `security/0005_*` | RLS: everything gated on active `platform_admins` |
| Provisioning | `supabase/functions/provision-institution` → `workers/provisioning-worker` | JWT + active admin + application `approved`/`provision_failed` |

**URLs:** `https://gmis.app/login` → `/dashboard` (no school subdomain). In code: `/(platform)/login`. Locally: `http://localhost:8081/login`. Nothing on the landing page links to it.

**Credentials:** none are hard-coded. Migration 0001 links the auth user `damstech@gmis.app` as `super_admin` if it exists and is email-confirmed in the **platform** project (`arbgvtpjcvfcckepdhef`). Any other admin needs a `platform_admins` row added by SQL.

## 2. Findings (most severe first)

### High
1. **Route collision.** `(platform)/login` and `(tenant)/login` both map to `/login`, and `(platform)/dashboard` and the tenant role dashboards all map to `/dashboard`. The static export resolves the bare URLs to the platform group (`dist/login.html` == `dist/(platform)/login.html`). On a school subdomain, reloading `/dashboard` can match the platform layout, which then bounces to the school login. **Fix:** move to a real segment, `app/platform/{login,dashboard}.tsx`, so the URLs become `gmis.app/platform/login` and `/platform/dashboard`.
2. **One-tap destructive actions.** "Lock" (Approved, Billing and dashboard lists) locks a live school such as ESTAM immediately, with no confirmation. "Legacy Pending → Approve" sets `organizations.status='approved'` directly, without a tenant DB. The org then shows up in `org_public` with a null `supabase_url`, and that school's portal breaks. **Fix:** add confirm dialogs (type the slug to lock), move lock/approve into an RPC that refuses to approve without tenant credentials, and retire the legacy approval path.
3. **No MFA for platform admins.** A single password controls every tenant. **Fix:** Supabase TOTP MFA, enforced in RLS with a helper `is_platform_admin()` that requires `auth.jwt()->>'aal' = 'aal2'`, plus an enrol/challenge step in the login flow.
4. **Registration documents are publicly readable by URL.** The `org-documents` bucket is still `public = TRUE`. Migration 0005 only stopped listing. `register.tsx` stores `getPublicUrl()` links to IDs and certificates. **Fix:** make the bucket private, store the object path, and have admins open documents with `createSignedUrl()`.
5. **Audit log is client-written and spoofable.** `writePlatformAuditLog` runs after the action, with a client-supplied `admin_id`. Any active admin can insert any row, and the action goes unlogged if that insert fails. **Fix:** write audit rows from triggers or definer RPCs using `auth.uid()`, and restrict the INSERT policy to `service_role` and definer functions.
6. **No rate limit on the anonymous onboarding RPCs.** `submit_institution_application` and `check_slug_available` have none, which breaks security rule 8. The platform DB has no `enforce_rate_limit` (it exists only in tenant 0004). **Fix:** port the rate-limit table and function to the platform DB and call them from both RPCs.

### Medium
7. **No admin roles and no admin management.** The `role` column exists, but every active admin can do everything. Adding or removing admins means running SQL. **Fix:** roles `super_admin`, `reviewer`, `support` and `billing` (`platform_admin_has_role()`), plus an "Admins" tab where a super_admin can invite, deactivate or change roles.
8. **`allow_org_update` is column-unrestricted.** Any admin session can rewrite `supabase_url`, `supabase_anon_key` or `vault_service_key_id`, which can redirect a school to another DB. **Fix:** column-level UPDATE grants, or RPC-only writes.
9. **Login hygiene.** The login screen shows a different message for "valid password but not an admin" than for a wrong password. There is no password reset, no idle-session timeout, and `last_login` is updated from the client.
10. **Provisioning deployment not verified.** The edge function needs `PROVISIONING_WORKER_URL` and its signing secret, and the worker needs Management API secrets. I could not check what is deployed because the Supabase/Vercel MCP connectors are not authorised in this session.

### Low / UX / design system
11. `dashboard.tsx` is an 857-line file with a fixed 220px sidebar, so it is unusable on a phone. Login uses raw hex (`#03071a`, `#e8eeff`, `#7a8bbf`) and raw text styles, which breaks the design-system rules. There is no `useT()` i18n.
12. Two parallel approval systems ("Applications" and "Legacy Pending") are confusing.
13. The Features tab only lists `student/admin/lecturer` categories, so parent features are hidden. Billing shows counts only, with no plans, invoices or subscription controls. No list has search, filters or pagination.
14. The tenant health probe runs from the browser (`HEAD /rest/v1/`), and the browser's CSP blocks any BYO host outside `*.supabase.co`. It belongs in a scheduled edge function.

## 3. Proposed plan

**A. Client-only, safe (no DB change)**: route move to `/platform/*`, confirm dialogs, hide legacy approve, design tokens and i18n on login, responsive shell (sidebar → drawer on mobile), parent feature category.

**B. Platform migration 0011 (+ rollback + verify, staging first)**: `is_platform_admin(min_role)` with an aal2 check; roles; audit triggers; rate limits on anonymous RPCs; private `org-documents`; RPCs `set_org_status` and `set_org_feature`; column-restricted org updates; negative tests in an RLS attack harness.

**C. Features**: MFA enrol and challenge, Admins management tab, signed-URL document viewer, server-side health checks, billing/plans management, password reset for platform admins.
