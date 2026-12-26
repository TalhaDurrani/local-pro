import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { readAuthCapabilities } from "@/lib/auth-capabilities";
import { pushConfig } from "@/lib/push/config";
import { securityContractIsValid } from "../../../../../scripts/release-security.mjs";

export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function GET() {
  const client=await createClient();
  const {data:{user},error}=await client.auth.getUser();
  if(error||!user)return reply({error:"Authentication required"},401);
  const {data:profile}=await client.from("profiles").select("role,is_banned,deactivated_at").eq("id",user.id).maybeSingle();
  if(profile?.role!=="superadmin"||profile.is_banned||profile.deactivated_at)return reply({error:"Forbidden"},403);
  try {
    const admin=createAdminClient();
    const [contract,platform,verified,gps,auth]=await Promise.all([
      admin.rpc("release_security_checks"),
      admin.rpc("platform_readiness_checks"),
      admin.from("provider_details").select("provider_id",{count:"exact",head:true}).eq("is_verified",true),
      admin.from("provider_details").select("provider_id",{count:"exact",head:true}).gte("location_updated_at",new Date(Date.now()-7*86400000).toISOString()),
      readAuthCapabilities(),
    ]);
    return reply({
      databaseSecurity:!contract.error&&securityContractIsValid(contract.data),
      platformPrivileges:platform.error?null:platform.data,
      verifiedProviders:verified.error?null:verified.count,
      freshGpsProviders:gps.error?null:gps.count,
      emailConfirmation:auth.available?auth.emailConfirmation:null,
      phoneVerification:auth.available?auth.phoneVerification:null,
      pushConfigured:!!pushConfig(),
      onlinePayments:false,
    });
  } catch { return reply({error:"Readiness checks unavailable"},503); }
}
