# GMIS Phase 0 — Payment Verification Architecture (`PAYMENT_ARCHITECTURE.md`)

**Status:** v2.1 aligned, independently audited 2026-11-25
**Function:** `supabase/functions/verify-payment/index.ts` — deployed on the **Platform Master** project (`arbgvtpjcvfcckepdhef`).

---

## 1. Trust boundary

GMIS runs one Platform Master Supabase project and one isolated Supabase project **per institution**. The Edge Function lives on the master project because that is the only place that holds the trusted, authoritative institution → tenant mapping and tenant service credentials. It never trusts the browser for money, status, currency, gateway or ownership.

The browser may send only:

| Input | Trusted? | Notes |
|:--|:--|:--|
| `org` / `orgSlug` (query or body) | Public identifier only | Resolved server-side through the master `organizations` table. The browser **cannot** supply a tenant URL or key. |
| `reference` | Identifier only | Used to locate a server-created pending row; never used to assert amount/status. |
| `Authorization: Bearer <tenant JWT>` | Verified | Checked against the **resolved tenant's** Auth server. |
| `x-paystack-signature` | Verified | HMAC-SHA512 over the raw body with the tenant's server-only webhook secret. |
| `gateway`, `amount`, `status`, `student_id` | **Ignored** | Never read from the request body. |

---

## 2. How the platform identifies and reaches the correct tenant

1. The request carries an institution **slug** (public; normally the portal subdomain, e.g. `estam`).
2. The function queries the master `organizations` table with the **platform service-role key**:

   ```sql
   SELECT id, slug, status, supabase_url, supabase_service_key, vault_service_key_id
   FROM public.organizations
   WHERE slug = $1;
   ```

   Only organizations with `status = 'approved'` and a non-null `supabase_url` proceed.
3. The tenant service-role key is read from `organizations.supabase_service_key`, or — after the Phase 0 Vault migration nulls that column — decrypted from `vault.decrypted_secrets` using `vault_service_key_id`. Both reads use the master service-role key and are **never** exposed through `org_public` (that view's column list excludes both fields).
4. A tenant-scoped Supabase admin client is created with `createClient(org.supabase_url, tenantServiceKey)`. Every subsequent database read/write goes through this client, so institution A can only ever reach institution A's tables because each institution has a physically separate database.
5. A caller from institution A that supplies `org=B` fails at the JWT step: the token was issued by A's Auth server and `tenantAdmin.auth.getUser(token)` is executed against B's Auth server → `401 Invalid user session`. Signed webhooks are additionally bound to B's own Paystack secret.

---

## 3. Verification lifecycle (all server-side)

| # | Step | Enforcement |
|:--|:--|:--|
| 1 | Authenticate requester | Webhook: constant-time HMAC-SHA512 comparison over the **raw** body. JWT: `tenantAdmin.auth.getUser(token)` against the resolved tenant. Authentication happens **before** any payment row is read, removing the unauthenticated status/existence oracle. |
| 2 | Resolve institution | Trusted master mapping + Vault, as described in §2. |
| 3 | Confirm ownership | JWT callers: `students.supabase_uid`, `students.parent_supabase_uid` (guardian) or an active `admin_users` row must match the authenticated UID **and** the server-loaded `payment.student_id`. Webhooks: the Paystack-verified `tx.customer.email` must equal the server-loaded student's email. |
| 4 | Load gateway configuration | `payment_gateways` (`is_enabled = TRUE`) and server-only `payment_gateway_secrets.credentials` in the **tenant** DB. The legacy plaintext `org_settings.paystack_secret_key` column is deliberately not read; the migration scrubs it. |
| 5 | Verify with Paystack | Direct server-side `GET https://api.paystack.co/transaction/verify/{reference}` with the tenant secret key. |
| 6 | Validate fields | `tx.status === 'success'`; `tx.reference === request.reference`; `tx.amount === Math.round(payment.amount * 100)` (NGN minor units); `tx.currency === payment.currency_code`; `payment.gateway === 'paystack'`. All expected values come from the server-created invoice, not the browser. |
| 7 | Prevent replay | The row must be in `status = 'pending'`; the final `UPDATE ... WHERE id = $1 AND status = 'pending'` is atomic, so a second concurrent/duplicate callback cannot finalize it twice. Already-successful references return `already_verified: true`. |
| 8 | Update atomically | Sets `status = 'success'`, `paystack_ref`, `paid_at`, `verified_at`, `gateway_payload_hash` in the correct tenant DB via the tenant service client (RLS bypassed intentionally, with all authorization already enforced above). |
| 9 | Audit | Every outcome (`verified`, `rejected`, `already_verified`) is appended to `public.payment_verification_logs` with caller kind, gateway status, amount, currency and reason. The table has RLS enabled and **zero** `anon`/`authenticated` grants. |

---

## 4. Payment creation (companion control)

`initiate_student_payment(p_student_id, p_fee_structure_id, p_gateway)` is a `SECURITY DEFINER` RPC that:

- requires `auth.uid()` and verifies the caller owns the target student (student, guardian or active admin);
- reads the authoritative `fee_structure.amount > 0`, session and semester from the tenant DB;
- generates a CSPRNG reference (`GMIS-` + uppercase UUID hex);
- persists `gateway` and `currency_code = 'NGN'` with the pending row.

Students and guardians have **SELECT-only** policies on `student_payments`; there is no client `INSERT`/`UPDATE`/`DELETE` policy, so a browser cannot fabricate a payment or set it to `success`.

---

## 5. Residual constraints / follow-ups

- Phase 2 (AC-6.3) will generalise the hardcoded NGN ×100 minor-unit conversion to a per-tenant `currency_minor_units` lookup and additional gateways. Phase 0 intentionally keeps NGN/Paystack only, matching ESTAM's production configuration.
- A real Paystack secret must be provisioned into `payment_gateway_secrets` (not `org_settings`) before live verification. Verification fails closed with HTTP 500 if the secret is absent.
- The webhook endpoint must be registered in Paystack with the tenant's callback URL carrying `?org=<slug>` (or the slug in the signed metadata).
