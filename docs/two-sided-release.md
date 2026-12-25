# ProLocal — Unified Advanced Release (V2)

## Product direction

Single responsive **web app**, no separate restricted or “simple” mode. Forest green, ivory, mint and amber; original ProLocal logo. EN / اردو switch preserves the same feature set for both languages. Large icon-led actions, optional local-device speech help, common issue/work choices, and responsive navigation. This is not a native Android/iOS APK.

### Public experience
- Modern public homepage, service category discovery, customer and provider interactive workflow previews.
- Login and signup visible; anonymous previews are explicitly demos and do not expose private profiles, real booking data, or payment data.
- Authentication remains required for actual provider matching, bookings, home records, job reports, account management and admin.

### Customer
- Advanced dashboard, My Home, equipment, warranty, expense/history and maintenance due dates; all categories accessible.
- Search by name, service category, city or GPS within 50 km; recommended, distance, rating, availability and verified filters. GPS search uses only recent provider location updates (7 days); city search intentionally doesn't claim exact distance. Availability is the provider's availability switch minus started jobs, not guaranteed future appointment capacity.
- Provider profile, real stored ratings and review history, admin-controlled verification badge.
- Service request: problem presets or custom description, GPS or manual service address, optional preferred time. Pending provider sees selected equipment and issue, not exact address/phone. User can cancel before job starts.
- Track request, accept, start, submit report, revise, customer confirm, review. Confirmed equipment booking automatically writes cost, work, warranty and next due date atomically. Manual/external history, archiving, prior-provider rebooking and warranty inquiry; warranty dates are records, not an automatic refund/free-repair guarantee.
- A repeated-service notice summarizes the **recorded** number and cost of prior services. No unsupported AI prediction.

### Provider
- Dashboard with online availability, GPS update, verified status, open jobs, rating and monthly confirmed service charges (not a payout or payment settlement).
- Accept or decline requests; contact, provided address or map route available only after acceptance. Start job; choose standard work/parts operations, optional notes, actual charge, service date, warranty, next service date; correct a returned report. Customer confirmation completes the job and increments completed-job metrics exactly once.
- Urdu/English and audio guidance work without removing features. Audio requires a local device voice in the chosen language; no cloud speech provider receives private data.

### Admin
- Overview with actual customer/provider/verification counts, open bookings and transaction counts; existing user search, role filters, user detail, ban/unban/delete.
- Provider verification is an explicit authorized admin action and writes audit history. No automatic claims of verification.
- Booking monitor, recent audit activity and paginated payment records showing amount, sender, receiver, recorded status and transaction type.
- Manual reconciliation requires the admin to enter an evidence reference and confirm actual evidence review. The ledger records reviewer, decision, reference, note and time; it **never** changes transaction status, moves money, or marks a gateway payment successful.

## Release process: main branch code is not proof of live deployment

1. Back up the target database and use a separate staging database/project first. Inspect the baseline table types, constraints, existing functions and data. This repository assumes a legacy schema; it does not contain a full initial database create script.
2. Run migrations in order (0001–0007) if not already applied. Latest:
   - `0005_digital_home_manager.sql`: owner-scoped home/equipment/history tables and initial linked requests.
   - `0006_secure_two_sided_workflow.sql`: role hardening, limited profile/contact projection, GPS discovery, request state machine, verification, report/revision/customer confirmation.
   - `0007_admin_reconciliation.sql`: manual admin transaction review, no gateway status changes.
3. Check for duplicate normalized phone numbers or duplicate/null/out-of-range ratings/reviews before applying 0006. Existing conflicts must be reconciled by the data owner; the migration intentionally does not delete historical data. Check actual PostGIS installation/search path and Supabase table/column grants. Database application is **not** performed by the code push.
4. Configure staging app variables in `.env` using `.env.example`. Set the server-only service-role key securely (never put it in Git or a NEXT_PUBLIC variable). After verified migrations and staging tests, set **`PROLOCAL_SCHEMA_READY=0007`** on the intended deployment.
5. Production-build guard refuses builds without the readiness setting, to prevent a new code version being deployed against an old database. This is a deliberate operational gate, not proof of migration completion. Local compile tests may use non-production placeholder URL/key and readiness flag. Never set the flag on a real database until the release checklist passes.
6. Deploy staging, exercise the scenarios in the QA report with separate fixtures/accounts, test direct REST/RLS as actual authenticated/anonymous users, verify notifications/realtime, and confirm production rollout policy. Then apply the migrations and set readiness on the production deployment; intentionally deploy the reviewed release.

## Local test commands

Using Node 22.18+ (Node 24 tested):
- `npm ci`, `npm run typecheck`
- `node --test tests/home-manager.test.mjs`
- `npm run build` with placeholder or staging Supabase variables and `PROLOCAL_SCHEMA_READY=0007`
- In a disposable test checkout install **no-save** dependencies `@electric-sql/pglite playwright-core @sparticuz/chromium` for the optional tests. Do not add testing fixtures to production.
- `node tests/home-manager-db.mjs` and `node tests/two-sided-workflow-db.mjs` use isolated PostgreSQL-compatible in-memory fixtures, actual migration SQL and synthetic accounts. A small geometry adapter stands in for PostGIS in the fixture; real spatial integration must be tested in staging.
- Browser scenario: run `node tests/fixtures/mock-supabase.mjs` locally, run app dev server with `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_test_only SUPABASE_SERVICE_ROLE_KEY=fixture_admin_key`, then run `node tests/two-sided-workflow-browser.mjs`. All three processes need shared loopback. The fixture uses a fake auth cookie and executes actual database RPCs/policies; no real gateway, real credentials, real customer records, or production database are used. It does not implement Supabase Realtime; explicit refresh/polling covers the fixture.
- Keep the screenshots and test evidence separate from production data.

## Known limitations / remaining work
- Production/staging Supabase and live gateway access have not been supplied to this review. Existing source has a transaction table, but no verified gateway SDK, authenticated callback/webhook, signature validation or settlement reconciliation in the inspected repository. If the integration is deployed/configured outside this repository, its owner must verify the provider API and authenticated payment events before production. A manual reconciliation is NOT an authoritative gateway success or payout.
- Date calculation for the Pakistan service workflow uses Asia/Karachi for server-side service-date checks. Test cross-midnight, timezones, GPS permissions and mobile browser behavior on real devices.
- Real PostGIS distance, location freshness, real provider capacity/calendar, live maps/OSRM routing, actual browser Realtime + background alerts, production account confirmation/email/password reset, full legacy data migration, and operator training are staging tasks.
- No native mobile application, external payment processing, emergency dispatch, real-time driver tracking, guaranteed appointments, cloud AI, WhatsApp/SMS, third-party payments, voice transcription, family multi-account sharing or warranty refunds are implemented. These are separately scoped future features.
- Full localization covers the new primary customer/provider workflow controls; legacy settings/auth screen text, server error text, custom names/notes, admin operations, and real Urdu device voice availability require broader localization and accessibility testing. All core features remain accessible in both languages.
