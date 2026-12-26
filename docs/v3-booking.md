# V3 schedule, price agreement, and support workflow

Migration `0008_v3_booking.sql` extends the existing state machine (pending, accepted, started, report, confirmed) with independently audited schedule and price versions. Existing bookings have `booking_v3=false` so they are not stranded by new approval steps. Every new booking uses V3. No fake payment state is generated.

## Steps
1. Provider sets regular weekday hours (Pakistan time). Customer views published open slots (not a reservation), or requests a preferred time. Provider accepts the request, then the other participant authenticates and explicitly accepts the time proposal. A proposed/declined reschedule keeps the old reservation; confirmation supersedes it atomically.
2. Provider sends an itemized quote (visit/labour/parts/other); customer approves or rejects latest version. Revised quotes preserve earlier version history; changed cost needs new approval. Start only within 30 minutes of agreed visit, with quote approved. A provider row lock serializes start/time reservation across competing requests and prevents overlapping accepted slots or two active jobs. Existing active conflicts may be completed/cancelled using valid prior state; migration does not erase or rewrite them.
3. Provider records actual work, warranty and approved total. Revised charge requires quote reapproval. Confirmation remains customer-controlled and cannot complete a job with an open dispute/safety/parts case.
4. Both parties can report support cases; no-show can be filed after a 15-minute grace period from agreed time, before work starts. Admin explicitly reviews/resolves or cancels unstarted booking with required reason and audit history; no funds moved. Unstarted customer can choose replacement, creating a new request atomically while retaining original cancelled/declined booking history.
5. Booking details, quote versions, calendar and support data are exposed only through authorized RPCs. No raw writes allowed.

## Integration
* `available_booking_slots(uuid,date,integer)` returns actual configured working hours minus reserved intervals; no hours means no suggestions. Slot availability remains provisional until confirmed by both parties. Providers can propose a non-standard hour; customer's agreement is required. No travel-time optimization.
* `admin_booking_cases(text,integer)` pages cases; admin calls `resolve_booking_case(uuid,text,text)` decision in_review/resolved/cancel_unstarted.
* `booking_v3_details(uuid)` and `my_booking_calendar()` return authorized projections.
* `replace_booking_provider(uuid,uuid)` re-requests with matching primary category candidate. No autoassignment without customer choosing, no payment or address disclosure to unaccepted replacement.

## Testing
`node tests/v3-booking-db.mjs`: isolated PGlite fixture, applies 0008 twice and exercises schedule/quote approval, overlapping slot conflict, provider active capacity, revised quote and exact report amount, dispute hold and resolution, replacement, role/anonymous denial. Real Supabase/Staging, timezones/device and simultaneous multi-client transactions are not verified by this fixture; provider row lock protects concurrent operations under PostgreSQL READ COMMITTED. Retain existing V2 regression suite against its baseline fixture; expand full app browser fixture RPCs for 0008 before production QA.
