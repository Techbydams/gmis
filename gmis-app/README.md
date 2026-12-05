# GMIS Fixes — README

## Files to DELETE from your project

1. `gmis-app/app/(tenant)/components/SelectModal.tsx`
   → Delete this entire file AND the components/ folder inside app/(tenant)/
   → Expo Router treats everything in app/ as a route — component files don't belong there

## Files to REPLACE

| File in this zip | Destination |
|---|---|
| `components/ui/SelectModal.tsx` | `gmis-app/components/ui/SelectModal.tsx` — NEW |
| `components/ui/index.ts` | `gmis-app/components/ui/index.ts` — REPLACE |
| `app/(tenant)/signup.tsx` | `gmis-app/app/(tenant)/signup.tsx` — REPLACE |
| `app/(tenant)/(student)/dashboard.tsx` | `gmis-app/app/(tenant)/(student)/dashboard.tsx` — REPLACE |
| `app.json` | `gmis-app/app.json` — REPLACE |

## Errors fixed

1. `borderRadius: "0 8px 8px 0"` → replaced with `borderTopRightRadius` + `borderBottomRightRadius`
2. `SelectModal.tsx missing default export` → moved out of app/ into components/ui/
3. `splash.png missing` → removed splash section from app.json

## Production verification

`gmis-app/.env` is intentionally local-only and is ignored by Git. Configure
`EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, and (when using
EAS OTA) `EAS_PROJECT_ID` in the deployment environment. The Supabase anon key
is a public client identifier; never place a service-role key or provider
secret in `EXPO_PUBLIC_*` variables or the client bundle.

Install dependencies and run the same checks used before deployment:

```bash
npm ci
npm run verify
```

`verify` runs TypeScript checking and the Expo web export. OTA updates are
disabled unless `EAS_PROJECT_ID` is present in the build environment. For an
EAS build, set `EAS_PROJECT_ID` before running the build so the app config can
populate the update URL safely.

The tenant bootstrap SQL and the security migrations both include the
RPC-only election flow and the restricted student-signup cleanup function.
Apply `supabase/migrations/security/0006_production_hardening.sql` to existing
tenant projects, or use the updated `supabase/tenant-setup.sql` for a new
tenant.
