// Build-time, read-only schema probe. No customer records are returned.
import { createClient } from "@supabase/supabase-js";

const checks = {
  homes: "owner_id,name",
  home_equipment: "id,owner_id,next_service_date,warranty_until,archived",
  home_equipment_requests: "request_id,equipment_id,owner_id",
  home_service_records: "request_id,equipment_id,cost_pkr,service_date",
  provider_details: "provider_id,is_verified,location_updated_at",
  service_requests: "id,problem_description,preferred_at,service_address,started_at,updated_at",
  service_reports: "request_id,state,revision_note,confirmed_at",
  payment_reconciliations: "transaction_id,decision,evidence_reference,reviewed_by,reviewed_at",
};

export async function verifyReleaseSchema(env = process.env, makeClient = createClient) {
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
      const { error } = await client.from(table).select(columns, { head: true }).limit(0);
      return error ? table : null;
    } catch {
      return table;
    }
  }));
  const missing = failures.filter(Boolean);
  if (missing.length) {
    throw new Error("ProLocal deployment blocked: target Supabase schema/permissions could not be verified for " + missing.join(", ") + ". Check migrations and existing credentials. See docs/two-sided-release.md.");
  }
  // No credential, URL, row data, or raw provider error is logged.
  console.info("[ProLocal] Database schema probe passed.");
}
