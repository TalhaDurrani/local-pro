# Mandatory signup WhatsApp verification (local draft; not activated)

## User flow

Both customers and providers use the existing signup form. Enter email, Pakistani
mobile number and role, prepare a WhatsApp message, open WhatsApp and send the
unchanged text from that same number, return and check verification, then create
the account. The existing name/location/password/category and email-confirmation
flow remains in place. Login, password recovery, existing user updates,
native Supabase SMS phone verification and provider approval are unchanged.

This is **reverse verification**: the user initiates an inbound message to the
business number. There is no Graph API send, template, outgoing notification,
third-party QR bot, or paid OTP API in this code. Meta business onboarding,
eligibility, data/hosting and any plan limits still need checking; no claim of
unlimited or guaranteed zero total cost is made. No paid fallback is enabled.

### Evidence and privacy

- Official Meta Cloud API uses the signed raw webhook body and the configured
  WABA ID plus business phone-number ID. Only a private inbound text carrying the
  one-time message challenge and explicit sender phone number is accepted.
  Wrong number, wrong business, group/forward/reply, missing number, BSUID-only,
  contact cards and user-typed phone claims are not proof.
- A separate cryptographically random browser capability never appears in the
  WhatsApp message. Only its SHA-256 digest and the message challenge digest are
  stored. Both must match the same normalized phone, email and customer/provider
  role. No password is accepted by the verification routes. These hashes are
  private pseudonymized data, not anonymous. The raw payload, tokens, or phone
  are not logged by application code.
- Challenge: five minutes. Verified proof: ten minutes to complete signup.
  One message event/receipt can be used once. Wrong sender cannot consume it.
  Status requires the browser capability (sent in POST, not query). Same-origin
  mutation checks, bounded request bodies, and database admission limits apply:
  30-second spacing, 3 per 15 minutes and 10 per day per phone/email, plus global
  150/15-minute and 1000/day pilot limits. Challenge rows are pruned after 24h
  on issuance; historical signup receipts contain minimal evidence only.
- Supabase Auth's **Before User Created** hook provides a clear early rejection.
  An authoritative protected BEFORE INSERT trigger independently binds,
  locks and atomically consumes the proof in the same transaction as account
  insertion; failed profile creation rolls back consumption. Direct Auth API
  signup cannot bypass that trigger when enabled. The capability is stripped
  before storage. Prior Auth users are not changed. Verification does not
  mark native Auth phone-confirmed metadata or technician approval and is not
  suitable for login, OTP recovery or future changed-number verification.
- Meta username adopters can omit the actual sender number. These cases cannot
  complete mandatory registration until a genuine phone-bearing event is
  received. We do not infer it from a BSUID or shared contact. Explain the
  limitation, have the user verify their number/privacy setting and retry.
  No registration exception, fake verification, or outgoing paid contact request.

## Activation prerequisites (do not apply to production yet)

1. Authorized business owner needs a registered Meta WhatsApp Business Account
   and number with Cloud API inbound messaging, app secret, webhook verification
   secret, WABA ID and phone-number ID. Confirm the business number is the actual
   configured number. These secrets must not be placed in chat, source, or
   NEXT_PUBLIC variables. We do not need an outbound Graph API access token.
2. Apply `supabase/migrations/20261227173000_whatsapp_signup_verification.sql`
   to an **isolated staging** DB first. This migration defaults the private gate
   to false and preserves that setting on replay. Configure free Supabase
   Before User Created SQL hook `public.hook_whatsapp_before_user_created`.
   The insert trigger remains the final check even if the hook isn't called.
3. Configure staging server ENV:
   `WHATSAPP_VERIFICATION_ENABLED=true`,
   `WHATSAPP_VERIFICATION_WABA_ID`, `WHATSAPP_VERIFICATION_PHONE_NUMBER_ID`,
   `WHATSAPP_VERIFICATION_BUSINESS_PHONE` (international digits, no plus),
   `WHATSAPP_VERIFICATION_APP_SECRET`, `WHATSAPP_VERIFICATION_VERIFY_TOKEN`.
   Native Supabase URL/publishable/service key remain in their existing roles.
   Register HTTPS callback `/api/webhooks/whatsapp` with Meta and subscribe to
   inbound `messages`. Verify that actual sender phone is present in the
   currently supported Meta payload; confirm webhook signature and recipient.
4. Explicitly enable the staging DB gate as the DB owner (not service-role
   application client); update the singleton row with the actual WABA/phone ID
   and required=true. Do not put credentials or real IDs in migration source.
   Before switching production, verify both successful and failed signups through
   the genuine Auth service/API, two phones, username-hidden phone, login,
   recovery, email confirmation, provider role/category, disabled config, rate
   limits, atomic rollback under parallel signup, and actual receipt storage.
5. Only after owner approval and all real staging proof, coordinate production
   migration, deploy, webhook, hook, and gate cutover while signups are paused.
   Confirm both DB switch and server configuration match. A frontend banner or
   env flag alone never establishes compulsory verification. No existing users
   should be locked out of login. If activation fails, leave new registration
   paused rather than silently bypassing proof. Never automatically relax the
   gate. Rollback/legacy registration requires separate owner policy approval.

## Test evidence

`node tests/whatsapp-verification.test.mjs`: deterministic webhook parsing,
signature, disabled config.
`node tests/whatsapp-signup-db.mjs`: isolated PGlite fixture with actual SQL
hook/trigger and customer/provider signup, failed insert rollback, private
permissions, expiry, wrong/missing phone, replay and existing-auth regression.
`npm test`, `npm run typecheck`: full local regression. No external messages
are sent. `node tests/whatsapp-signup-http.mjs`: local Next API + isolated
database fixture, no real credentials. Genuine Meta delivery, hosted Supabase
Hook and concurrent production execution still require the staged pilot.

Official references:
- Meta webhook signature: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
- Meta actual phone and BSUID limits: https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids#phone-numbers
- Supabase before user created: https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook
- Supabase Auth Hooks (Free plan): https://supabase.com/docs/guides/auth/auth-hooks
