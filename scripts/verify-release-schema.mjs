// Build-time, read-only schema probe. No customer records are returned.
import { createClient } from "@supabase/supabase-js";
import { securityContractIsValid } from "./release-security.mjs";

const checks = {
  homes: "owner_id,name",
  home_equipment: "id,owner_id,next_service_date,warranty_until,archived",
  home_equipment_requests: "request_id,equipment_id,owner_id",
  home_service_records: "request_id,equipment_id,cost_pkr,service_date",
  provider_details: "provider_id,is_verified,location_updated_at,secondary_skills,service_radius_km",
  service_requests: "id,problem_description,preferred_at,service_address,started_at,updated_at,booking_v3",
  service_reports: "request_id,state,revision_note,confirmed_at",
  payment_reconciliations: "transaction_id,decision,evidence_reference,reviewed_by,reviewed_at",
  profiles: "id,deactivated_at,deactivated_by",
  booking_cases: "id,request_id,kind,state,resolution",
  service_request_media: "request_id,object_name,media_kind,mime_type",
  web_push_subscriptions: "id,user_id,endpoint",
  web_push_deliveries: "id,notification_id,subscription_id",
  home_family_invites: "id,owner_id,expires_at",
  home_family_members: "owner_id,member_id,access_level,state",
  service_phone_verifications: "user_id,phone,auth_confirmed_at,verified_at",
  service_payment_orders: "id,request_id,amount_pkr,method,status",
  service_payment_events: "id,payment_id,provider_event_id,verified_at",
  service_payment_cases: "id,payment_id,kind,status",

};

export async function verifyReleaseSchema(env = process.env, makeClient = createClient) {
  if (env.VERCEL_ENV === "preview") {
    throw new Error("ProLocal preview deployment blocked: isolated staging has not been provisioned. Production database credentials must not be used by preview deployments. See docs/production-readiness.md.");
  }
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || key.startsWith("sb_publishable_")) {
    throw new Error("ProLocal deployment blocked: existing Supabase URL and server-only service role key are required for schema verification.");
  }
  const client = makeClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(15000) }) },
  });
  const failures = await Promise.all(Object.entries(checks).map(async ([table, columns]) => {
    try {
      // GET with limit(0) still returns no rows, but preserves PostgREST's error
      // code. HEAD discards the body, hiding missing-column/permission details.
      const { error } = await client.from(table).select(columns).limit(0);
      const code = /^[A-Z0-9]{4,10}$/.test(error?.code ?? "") ? error.code : "unknown";
      return error ? `${table} (${code})` : null;
    } catch {
      return table;
    }
  }));
  const missing = failures.filter(Boolean);
  if (missing.length) {
    throw new Error("ProLocal deployment blocked: target Supabase schema/permissions could not be verified for " + missing.join(", ") + ". 42703 means a required column is missing; PGRST205 means a table is missing from the schema cache; 42501 means insufficient permissions. Apply outstanding migrations in order and reload the schema cache. Generate the V3 SQL Editor bundle with node scripts/prepare-v3-release.mjs. See docs/v3-release.md.");
  }
  let security;
  try {
    const result = await client.rpc("release_security_checks");
    if (!result.error) security = result.data;
  } catch { /* Fail closed below without logging provider errors. */ }
  if (!securityContractIsValid(security)) {
    throw new Error("ProLocal deployment blocked: database security checks failed or are unavailable. Apply the production_security_boundary migration and investigate policy/grant drift. See docs/production-readiness.md.");
  }
  // No credential, URL, row data, or raw provider error is logged.
  console.info("[ProLocal] Database schema and security checks passed.");
}
