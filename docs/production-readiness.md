# Production hardening and launch status

Updated 2026-12-26. This checklist records evidence and remaining work; it is not a guarantee of error-free software. The owner explicitly excluded payment-provider integration and public support/email/SMS provider setup.

## Implemented safeguards

- Profiles have a restrictive self/admin SELECT boundary. The obsolete booking-counterparty policy is removed; approved booking RPCs still release contact details after acceptance.
- Deactivated accounts cannot obtain an active application role. Direct client EXECUTE on trigger/rating helpers is revoked, legacy guard search paths are fixed, and clients cannot create objects in `public`.
- Production builds check 19 table/column groups plus `release_security_checks()`. A weakened private-profile policy, protected-field update grant or missing application RLS blocks deployment.
- `npm run build` first runs synthetic unit/database regressions. GitHub Actions also runs TypeScript, a high-severity production dependency audit and Chromium workflows. Browser runtime/hydration errors fail the browser test.
- Database/browser test dependencies are pinned. Test commands override production variables with loopback fixtures; no live accounts, messages or money are involved.
- Preview builds are blocked until isolated staging exists. The Vercel service-role variable was restricted to **Production only** without revealing or changing its value. Existing immutable deployments are not retroactively reconfigured by a scope edit.
- Responses include framing, MIME-sniffing, referrer and browser-permission protections. `/api/health` returns only `ok`/`unavailable` from a security-contract check; admin readiness requires an active superadmin.
- The Operational readiness panel distinguishes application security, managed-platform privileges, provider GPS/approval counts, account configuration, push credentials and unavailable online checkout. Credentials do not certify actual delivery.
- Phone verification is unavailable when Auth configuration cannot establish genuine SMS verification. Cash records remain separate from bank settlement. Public privacy/service pages describe actual behavior.
- PKR decimal precision is explicit across server/browser CLDR versions. Admin timestamps use Pakistan time consistently. Notification counts include all unread records; Mark all read is owner-scoped and not limited to the 20-row preview.

## Applied database history

The target contained V2 tables but no migration ledger before repair. Do not infer outstanding SQL solely from missing individual canonical versions.

| Source | Recorded live migration |
|---|---|
| Canonical 0008–0014, atomic bundle | `20261226120047_prolocal_v3_0008_through_0014` |
| `20261226143800_production_security_boundary.sql` | `20261226144431_production_security_boundary` |
| `20261226145508_least_privilege_runtime.sql` | `20261226145712_least_privilege_runtime` |
| `20261226150048_platform_readiness_checks.sql` | `20261226150204_platform_readiness_checks` |

MCP recorded application-time versions. Reconcile source/remote versions deliberately before adopting CLI push; do not delete/repair history or blindly replay legacy migrations. A complete clean-project baseline and real staging migration rehearsal remain required before relying on automatic database provisioning.

## Repeatable checks

Use Node 22.18+ on the Node 22 release line:

```sh
npm ci
npm test
npm run typecheck
npm audit --omit=dev --audit-level=high
npx playwright install chromium
npm run test:e2e
npm run build
```

The browser command builds a loopback-fixture app, starts only its own servers and shuts them down. It refuses occupied ports 54321/9002. Run the final normal build afterward; do not upload a fixture build to production. `PROLOCAL_SCHEMA_READY=0014` is a local-fixture escape hatch that hosted builds ignore.

Chromium coverage includes public/help/privacy screens, health/security headers, admin API authorization, notifications beyond 20 rows, customer/provider/admin booking, appointments, quote approval, report correction, completion, reviews, cash acknowledgement, support review, home history, family consent, access and revocation. An admin browser in another timezone exercises SSR consistency.

Fixtures emulate Auth, Storage metadata and geometry. They do not prove production Auth delivery, Storage transport, actual PostGIS distances, physical-device behavior, background pushes or external payments. Passing fixtures is not live acceptance.

## Remaining launch requirements

- [ ] **Managed map table:** `spatial_ref_sys` is owned by `supabase_admin`. The connected `postgres` role lacks ownership/grant option; anonymous/authenticated roles currently have write privileges. Have the Supabase owner/support apply the reviewed remedy in [supabase-owner-remediation.md](supabase-owner-remediation.md). Do not grant the app a stronger role to work around this.
- [ ] **Staging:** branch creation was declined. Provision an approved isolated target and rehearse migrations. New previews are blocked; no replacement paid resource was created.
- [ ] **Recovery:** verify a restorable backup and rehearse recovery in isolation. No backup/restore verification was completed.
- [ ] **Provider readiness:** real providers must supply GPS/hours and undergo a documented approval process. No provider was automatically approved or assigned fabricated coordinates. Audit counts were four providers, zero approved and zero fresh GPS.
- [ ] **Real-device acceptance:** complete V3 journeys with approved staging accounts on Android/iPhone, including denied permissions, expired sessions, failed/retried uploads and concurrent bookings.
- [ ] **Delivery and monitoring:** configure VAPID credentials and a scheduler, verify closed-app delivery and connect an uptime/error monitor to `/api/health` with a named operator. Until then users must check in-app alerts. Credentials alone do not prove scheduling/delivery.
- [ ] **Accounts/policy:** review both superadmin accounts. SMTP/SMS/public support setup was skipped; auto-confirmed email and disabled phone auth must not be called verified identity. The operator must review retention, provider approval, support and public privacy/service explanations.
- [ ] **Release enforcement:** enable required GitHub checks/branch protection for the team. A workflow file cannot prevent an administrator bypass. Keep a rollback owner and reviewed releases.

Online payments remain unavailable by owner decision. Do not advertise automatic checkout, payouts or refunds; cash/support records are not bank settlement.

## Rollback and operations

Local hardening verification passed 19 scripts (24 unit tests plus 12 database scenario scripts), TypeScript, the normal production build and all eight browser scenario groups. The production dependency audit reported zero findings after maintenance. The live private-profile test changed from two readable pending customer profiles to zero, while self access remained available; record counts stayed 13 profiles, four providers and four bookings.

The platform trigger check also includes managed PostGIS helpers. `postgis_cache_bbox` and `checkauthtrigger` remain executable and owned by `supabase_admin`; application-owned trigger helpers were restricted successfully. A Review required indicator is intentional while those managed permissions remain. This is separate from the fixed customer-profile defect.

Preserve the private-profile boundary when rolling back UI code; never restore `profiles_select_scoped`. V3 preserves existing bookings on the legacy path. Dropping its tables discards records and is not a routine rollback.

Use `/admin` for readiness, pending bookings and support cases. `/api/health` is an availability signal, not complete launch certification. Track request age, acceptance, start, customer confirmation, support age and errors separately. Recorded service charges, reported cash, acknowledged cash and external receipts remain distinct metrics.
