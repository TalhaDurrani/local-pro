import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { securityContractIsValid } from "../../../../scripts/release-security.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  let healthy = false;
  try {
    const { data, error } = await createAdminClient().rpc("release_security_checks");
    healthy = !error && securityContractIsValid(data);
  } catch { /* Never disclose credentials, schema or raw provider errors. */ }
  return NextResponse.json({ status: healthy ? "ok" : "unavailable" }, {
    status: healthy ? 200 : 503,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
