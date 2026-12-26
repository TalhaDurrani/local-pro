# V3: Private household/family maintenance sharing
Apply `0012_v3_family_sharing.sql` after baseline migrations. The migration is additive and retains all existing owner-only RLS policies and owner booking APIs. No public sharing or automatic external invitations are created.

## Customer flow (English / Urdu)
1. Open **My Home → Family & household access**. After creating a home, enter a private label and select Viewer or Maintenance caretaker; consent to sharing the scoped details.
2. Generate and copy the one-time invitation code. The code expires in 24 hours and is never recoverable from the database; share it yourself with the intended trusted household member. Keep unused codes private, hide them after copying, or cancel them.
3. A signed-in active customer enters the code in their own My Home, consents to their account display name being shown to the owner, and requests access. No household information is visible while approval is pending. The owner reviews the request and approves only if the name/account is recognized.
4. Viewer can read non-archived equipment labels and categories, equipment warranty date, upcoming service dates, and the 50 most recent service/warranty dates per appliance. Caretaker has exactly the same view plus the ability to update next-service reminders. These are the only shared permissions.
5. Owner can revoke active/pending access; recipient can leave (or withdraw). Revoked/banned/inactive users cannot fetch or change shared records. Users refresh the family section or wait for its periodic revalidation; only transient page state is used.
6. No addresses, free-text service notes, charges, payments, model/serial field, booking IDs, provider/contact details or home records outside that projection are shared. Shared users do not book, alter/delete equipment, read private owner profile or delegate membership. Existing owners retain their full maintenance dashboard and normal booking flow.

## Local validation
`node tests/v3-family-sharing-db.mjs` runs original PGlite fixture plus migration 0012 twice, validates consent, provider/anonymous/admin denial, recipient self/invalid/expired/revoked code denial, single use, pending owner approval, projected field isolation, direct raw RLS denial, viewer/caretaker role restrictions, owner ban, leave, and revoke. It uses synthetic fixture users; no production Auth, database, or real invitation is involved. Confirm target migration in actual Supabase before deployment and test with disposable accounts.
