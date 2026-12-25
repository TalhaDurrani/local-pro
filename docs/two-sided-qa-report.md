# ProLocal V2 — implementation and QA handover

Prepared 26 December 2026 (Pakistan time). Target: the existing Next.js **responsive web app** at TalhaDurrani/local-pro. Approved design: forest green and ivory; one full-feature interface, EN / اردو language switch; no restricted mode.

## Summary in Roman Urdu

- Public landing page par login kiye baghair services aur customer/provider workflow ka demo dekha ja sakta hai. Login aur signup clear hain. Real booking aur private account data ke liye sign-in zaroori hai.
- Customer ke dashboard mein Home Manager, equipment/warranty, monthly expense, GPS/city search, provider profile/rating, booking tracker aur service history hain.
- Provider ke dashboard mein availability, GPS update, new jobs, rating, completed jobs aur customer-confirmed monthly charges hain. Job accept/decline/start/report aur correction request ke baad customer confirmation se booking complete hoti hai.
- Admin mein users, verified status, booking monitor, audit aur actual stored transactions ka payment ledger hai. Manual reconciliation sirf admin ke genuine evidence reference ke saath record hoti hai. Gateway status ya money transfer change nahi hota.
- Local tests mein customer aur provider ka complete scenario, admin verification, payment review aur language toggle verify kiye. Production database, actual gateway settlement, live Realtime aur device-specific behavior ko abhi staging mein test karna zaroori hai.

## Local QA matrix

| ID | Scenario | Local result |
|---|---|---|
| DB01 | Reapply migrations 0006/0007 safely | PASS |
| DB02 | Signup metadata cannot assign elevated role; missing location and duplicate normalized phone rejected | PASS |
| DB03 | Direct role/ban edits, provider verification, raw profile/contact and provider coordinates restricted | PASS |
| DB04 | Recent GPS / fallback city, available + verified filters, private-safe public provider view, admin verification audit | PASS |
| DB05 | Booking ownership, duplicate active request rejection, hidden pending contact/location, state transitions, report validation, revision, idempotent confirmation, atomic equipment record/date and one review | PASS |
| DB06 | Manual service address, provider decline and pre-start cancellation | PASS |
| DB07 | Banned account and anonymous private operation denial | PASS |
| DB08 | Admin manual transaction reconciliation requires reference; other customer denied; raw payment status unchanged | PASS |
| UI01 | Anonymous public landing interactive preview, login/signup, gated private routes | PASS |
| UI02 | Customer/provider dashboards, English/Urdu toggle on customer, provider GPS update | PASS |
| UI03 | Create home/equipment/due date, location match, verified filter, provider review, manual-address booking | PASS |
| UI04 | Provider accept, address unlock, start, report, customer correction, corrected report, confirmation, review | PASS |
| UI05 | Confirmed equipment expense/history, active warranty and rebook previous provider | PASS |
| UI06 | Admin overview, manual payment review (stored status unchanged), provider verification from UI | PASS |

The browser tests ran a real headless Chromium against a local Next app and **synthetic** Supabase REST/Auth adapter backed by PGlite and the real local workflow migrations. The fixture uses a geometry adapter in place of actual PostGIS, synthetic identities/transactions, explicit refresh and no live Realtime transport. No real customer information or payment was accessed. Screenshots contain example data, not live production metrics. All browser scenario groups passed after fixing a Pakistan-vs-UTC service date validation bug and test synchronization issues. No tests use a real payment gateway.

Additional tests: original home migration access checks, date/reminder unit tests, TypeScript build, explicitly blocked production build without schema-ready setting, and optimized test-only build with readiness setting.

## Feature implementation map

| Area | Key source |
|---|---|
| Public landing and preview | `src/app/page.tsx`, `src/components/layout/Navbar.tsx` |
| Shared design and fonts | `src/app/globals.css`, `public/fonts/`, `tailwind.config.ts` |
| Customer dashboard, discovery | `src/app/dashboard/page.tsx`, `src/components/dashboard/HomeOverview.tsx`, `SeekerFeed.tsx` |
| Home equipment and records | `src/components/home/HomeManager.tsx`, migration 0005 |
| Provider overview, jobs and actions | `src/components/provider/ProviderStats.tsx`, `src/components/booking/BookingList.tsx` |
| Two-sided workflow and permissions | `src/hooks/useServiceRequests.ts`, migration 0006 |
| Reviews, notifications, localized labels | `src/components/reviews/LeaveReviewDialog.tsx`, `src/components/notifications/NotificationBell.tsx`, `src/components/booking/` |
| Admin overview, verification, transaction list/review | `src/app/admin/page.tsx`, `src/components/admin/AdminOperations.tsx`, `AdminClient.tsx`, migrations 0006–0007 |
| Release and test instructions | `docs/two-sided-release.md`, `tests/`, `.env.example`, `next.config.ts` |

## Remaining gaps before production (do not skip)

**P0 — deployment/schema:** Apply and verify migrations 0001–0007 in the intended staging database, compare baseline fields/extensions/RLS and inspect old duplicate phone/review data. The new build is blocked by default until `PROLOCAL_SCHEMA_READY=0007` is set deliberately after staging verification. Main code changes alone do not deploy or migrate the database. Verify real PostGIS, request/notification Realtime permissions and actual sign-in/session flow on staging.

**P0 — gateway and reconciliation:** The inspected GitHub source exposes transaction records but does not establish real JazzCash/Easypaisa/bank payment SDK/webhook/settlement integration. If an actual gateway is configured outside this source, confirm that gateway's signed event and idempotent transaction reference against staging. Manual review records human-reviewed evidence; it never asserts gateway receipt, changes the gateway payment status or initiates money movement. Do not claim funds arrived solely from the UI. Add real callback verification/settlement integration when the actual gateway/account configuration is provided.

**P1 — real device and independent integration:** Test English/Urdu across remaining legacy account forms and server error messages, screen reader/keyboard/contrast/touch controls, provider availability/GPS on Android and iPhone, GPS permission denial and maps/OSRM routing. The current availability switch and job-based busy filter do not reserve provider appointment slots. Real-time alert delivery, device speech availability and genuine user verification documents require testing. Test backend password/email confirmation, account deletion and admin bans against disposable staging accounts. This QA pass is not an exhaustive penetration test.

**P2 — future improvements:** Credentialed gateway integration and reconciliation, verified technician onboarding and document review, scheduled availability/time-slot clashes, dispute/refund workflow, more service categories/provider specialization, household sharing with consent, service package reminders via push/email, equipment QR passport, and evidence-based repair vs replacement suggestions. Keep all capabilities equally available in both languages.

## Safe next steps

1. Review the GitHub changes and test results.
2. Use staging only; back up, apply migrations in the documented order, resolve legacy data conflicts, verify existing gateway and run the same QA with real authorized test accounts.
3. Set readiness flag after staging and intended database validation, then build/deploy the reviewed main revision. Production release is a separate decision.

No live database writes, live payment approvals, financial transactions, or live customer registrations were performed.
