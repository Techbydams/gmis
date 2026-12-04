# GMIS platform billing, portal access and signup alerts

These pieces control whether a school's portal is open. DAMS Technologies bills each school with its **own** Paystack account. School fee payments are separate and go through `create-payment-checkout` / `verify-payment`.

## How access is decided (migration 0013, platform DB)

| `organizations.access_override` | Portal |
|---|---|
| `NULL` (Automatic) | Open while `org_subscriptions.current_period_end + billing_grace_days` (default 7) is in the future |
| `open` (Always open) | Open whatever the payment status. Every school that was live before 0013, ESTAM included, is set to this, so nothing changes when 0013 ships |
| `locked` | Closed for everyone, even if the school has paid |

- `org_public.portal_access` exposes only `open` / `restricted`.
- When a portal is restricted, students, staff and parents see "Portal temporarily unavailable" and nothing about billing.
- School admins are taken to `/(tenant)/(admin)/billing`, which shows the real reason.
- Only platform admins with an aal2 session (authenticator app) can change access, through `set_org_access`, `set_org_plan` and `record_manual_subscription`. Each call writes its own `audit_logs` row.

## Functions

| Function | Deploy | Called by |
|---|---|---|
| `platform-billing` | `supabase functions deploy platform-billing --no-verify-jwt` | School admin billing page, using the **tenant** JWT. The function checks it against the school's project and `admin_users` |
| `platform-billing-webhook` | `supabase functions deploy platform-billing-webhook --no-verify-jwt` | Paystack only. The function checks `x-paystack-signature` |
| `notify-new-application` | `supabase functions deploy notify-new-application` | Registration form, with the anon key, straight after a successful application |

Deploy all three to the **platform** project (`arbgvtpjcvfcckepdhef`).

## Secrets (platform project → Edge Functions → Secrets)

| Name | Value |
|---|---|
| `PLATFORM_PAYSTACK_SECRET_KEY` | DAMS Technologies' Paystack **secret** key. Use `sk_test_…` until go-live |
| `PLATFORM_ADMIN_NOTIFY_EMAILS` | Comma-separated owners who get signup / payment / failed-renewal e-mails |
| `PLATFORM_EMAIL_API_KEY` | Resend API key. Falls back to `PROVISIONING_EMAIL_API_KEY` |
| `PLATFORM_EMAIL_FROM` | Optional sender, for example `GMIS <noreply@gmis.app>`. The domain must be verified in Resend |
| `PLATFORM_SERVICE_ROLE_KEY`, `PLATFORM_SUPABASE_URL` | Optional. Default to the project's own `SUPABASE_*` values |

## Paystack dashboard (DAMS account)

1. Set **Settings → API Keys & Webhooks → Webhook URL** to `https://arbgvtpjcvfcckepdhef.supabase.co/functions/v1/platform-billing-webhook`.
2. You don't create plans by hand. The first checkout for a GMIS plan creates the matching Paystack plan and saves its code in `subscription_plans.provider_plan_codes.paystack`.
3. Changing a plan's price, currency or cycle in the console clears that code. New subscribers then get a new Paystack plan, and existing subscribers keep their price.
4. Paystack sells recurring plans in NGN, GHS, ZAR, KES and USD only. Schools on plans in any other currency pay by invoice, and you record that in the console with **Record offline payment**.

## Rollout order

1. Run staging: `scripts/integration/run_integrated_staging.ps1` (section 9b).
2. Take a backup, then run `scripts/production/apply_live_migrations.ps1 -Target platform -Only 0013`.
3. Set the secrets, deploy the three functions, then set the Paystack webhook URL.
4. Each platform admin signs in once at `https://gmis.app/console/login` and enrols an authenticator app. Access changes and plan edits refuse sessions that haven't done this step.
5. To start charging a school that was grandfathered in, open it in the console and switch **Portal access** to **Automatic**.
