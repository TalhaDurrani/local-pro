# V3 Web Push / PWA deployment checklist
Background notifications are opt-in per device, using standards-based Web Push and a push-only service worker. This is NOT a live push configuration, and no real notifications have been sent.

1. Apply migration `0011_v3_push.sql` to the verified target database only after migrations 0001–0010 have passed staging (migration is additive, idempotent and does not enqueue existing historical notifications). Do not skip the release schema gate.
2. Generate one project-specific VAPID key pair securely, e.g. `npx web-push generate-vapid-keys`. Keep the private key in hosting's server-side secret store. Do not put keys in source control, client variables, shared chat or screenshots. Reuse the same pair between deploys, and rotate only with a planned browser resubscription process.
3. Set these server-side variables on the intended Vercel environment:
   - `WEB_PUSH_PUBLIC_KEY`
   - `WEB_PUSH_PRIVATE_KEY` (secret)
   - `WEB_PUSH_SUBJECT` (application operator's contact such as a valid mailto: address)
   - `CRON_SECRET` (random secret, at least 32 characters)
   - Existing `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.
   Missing configuration is explicitly shown as not configured in the UI.
4. With user approval, configure a scheduler that makes an authenticated GET or POST to `/api/push/dispatch` using the Authorization Bearer CRON_SECRET header; no scheduler is silently added by this code. Verify hosting plan cadence / limits (some hosting plans permit only daily cron), then set an appropriate alert latency. Use HTTPS and an approved scheduler with secure secrets. Do not put the secret in query strings or log headers.
5. Use test devices / test accounts to manually opt in using Notifications > Enable device alerts, deny permission, disable alerts, sign out, and test the two user roles. iOS/iPadOS users must install the app on the Home Screen and use an OS/browser that supports Web Push. No private page data is cached. Opening the displayed generic notification loads the protected bookings route and requires sign-in when necessary. The app never puts names, phone, addresses or prices in lock-screen pushes.
6. Verify actual reception with the browser closed in a disposable project with approved device owners. In-app notifications remain available if push is disabled/unconfigured. Subscription acceptance doesn't guarantee device delivery (browser/OS service availability). DB queue claims have a lease and retries; push delivery is at-least-once, not exactly-once, so stable notification ID is used for Web Push topic and device notification tag. A successful HTTP send indicates provider acceptance, not read/receipt; dropped/expired endpoints are cleaned and read/expired records aren't sent. Endpoint host allowlist may need controlled updates as browser push services change.
7. Monitor scheduler and DB queue results. Add a retention job for terminal delivery metadata according to the project's approved record retention policy, if desired. No extra paid services or scheduler jobs were created.

## Local proof
`node --test tests/web-push.test.mjs` (five tests: allowlist/keys/privacy/error classification/denied permission) and `node tests/web-push-db.mjs` (existing synthetic SQL fixture plus real migration, including authorization, lease retries, expired subscription cleanup, account transfer and banned recipients). These tests do not send notifications or access production.

The existing service worker is intentionally push-only (no fetch interception or offline cache); use a separate, explicit offline-draft workflow to avoid caching authenticated responses.
