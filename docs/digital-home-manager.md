# Digital Home Manager (v1)

The customer dashboard now includes **My Home** (also accessible from the navigation menu). A customer can:

- Create or rename a single home.
- Register ACs, UPS/solar equipment, electrical items, plumbing and appliances; add a brand/model, purchase date, warranty and next service date.
- See overdue and upcoming maintenance (within 14 days) whenever they open the dashboard. This is an **in-app reminder**, not background push, email or SMS.
- Book a normal ProLocal provider for an item. The related request is privately linked to their equipment; the existing provider incoming-job flow is unchanged. Providers don't receive the household inventory or service records.
- Log manual service work or a completed linked ProLocal booking, record actual PKR cost and repair/warranty notes, and set the next maintenance date.
- View monthly and lifetime recorded expenses. Archive equipment while keeping its history.

## Database and deployment

1. Use a **staging** Supabase project that already has the original schema and migrations 0001–0004. The existing README only lists the first two; apply all four in order in staging if missing.
2. Apply `supabase/migrations/0005_digital_home_manager.sql`. This adds four owner-scoped tables, two security-invoker RPCs and RLS. It does not update existing booking or profile rows.
3. Configure the normal environment variables for the staging app, start the app, and sign in as a customer. Open Dashboard → My Home.
4. Create equipment, set a due date, book a provider, complete the job using a separate provider account, then log the completed service in My Home. Verify that a different customer and provider cannot read the first customer's equipment/history.
5. Check existing service search, notifications, acceptance, cancellation/status transitions, account deletion and review flows before merging.

No real database credentials are needed to compile. The new migration depends on the baseline tables and existing service-request triggers and policies. A clean production rollout requires database migration first, then app deployment. Do not expose this feature on production until the existing profile-role escalation risk, contact-data exposure, booking-state authorization and ban enforcement identified in the repo review are fixed and verified in staging. The new Home Manager data is owner-scoped even if someone has an application admin role; service-role database credentials remain privileged.

## Tests

- `npm run typecheck`
- Production build using test-only placeholder Supabase URL/key (or actual **staging** credentials).
- `node --test tests/home-manager.test.mjs` (Node 22.18+ or Node 24).
- Optional isolated database fixture: install `@electric-sql/pglite` as a local no-save dependency in a disposable checkout, then run `node tests/home-manager-db.mjs`. This test uses an in-memory PostgreSQL-compatible fixture with the original participant RLS and synthetic identities; it never accesses a real Supabase project. It verifies repeatable migration, owner isolation, provider isolation, anonymous denial, required booking checks, completed-only linked logs, duplicate rollback, archiving and manual records. It is not a substitute for staging integration tests.

A local browser smoke test against a synthetic backend also exercised the logged-out redirect, customer home creation, equipment registration, due reminder, manual service logging, and the equipment-specific booking page at a 390px mobile viewport. Real Supabase staging tests remain required.

This branch intentionally does not implement automatic phone notifications, payments, provider-generated reports, trusted-professional favorites, multi-property management or AI. These are later stages.
