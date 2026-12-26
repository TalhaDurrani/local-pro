import {isSameOriginMutation} from "@/lib/request-origin";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

async function requireSuperadmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated", status: 401 as const };
  const { data: profile } = await supabase
    .from("profiles")
    .select("role, is_banned")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "superadmin" || profile.is_banned) {
    return { error: "Forbidden", status: 403 as const };
  }
  return { user, supabase };
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if(!isSameOriginMutation(_req))return NextResponse.json({error:"Invalid request origin"},{status:403});
  const { id } = await ctx.params;
  const auth = await requireSuperadmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  if (auth.user.id === id) {
    return NextResponse.json(
      { error: "Use Settings -> Danger Zone to close an eligible account." },
      { status: 400 },
    );
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }

  const {error}=await admin.rpc("deactivate_service_account",{p_actor:auth.user.id,p_target:id} as never);
  if(error)return NextResponse.json({error:error.message},{status:400});

  return NextResponse.json({ ok: true });
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if(!isSameOriginMutation(req))return NextResponse.json({error:"Invalid request origin"},{status:403});
  const { id } = await ctx.params;
  const auth = await requireSuperadmin();
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: { is_banned?: boolean; subscription_end_date?: string | null; is_verified?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if(!body||typeof body!=="object")return NextResponse.json({error:"Invalid JSON"},{status:400});
  const update: Record<string, unknown> = {};
  if (typeof body.is_banned === "boolean") update.is_banned = body.is_banned;
  if (body.subscription_end_date !== undefined)
    update.subscription_end_date = body.subscription_end_date;

  if (Object.keys(update).length === 0 && typeof body.is_verified!=="boolean") {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }
  if(id===auth.user.id && body.is_banned===true)return NextResponse.json({error:"Cannot ban your own admin account"},{status:400});
  if(typeof body.is_verified==="boolean"){
    if(Object.keys(update).length>0)return NextResponse.json({error:"Update verification separately"},{status:400});
    const {error} = await auth.supabase.rpc("set_provider_verification",{p_provider_id:id,p_verified:body.is_verified});
    if(error)return NextResponse.json({error:error.message},{status:400});
    return NextResponse.json({ok:true});
  }
  let admin;
  try{admin=createAdminClient()}catch(e:any){return NextResponse.json({error:e.message},{status:500})}
  if(body.subscription_end_date!==undefined&&body.subscription_end_date!==null&&(typeof body.subscription_end_date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(body.subscription_end_date)))return NextResponse.json({error:"Invalid subscription date"},{status:400});
  const {error}=await admin.rpc("update_service_admin_profile",{p_actor:auth.user.id,p_target:id,p_ban:typeof body.is_banned==="boolean"?body.is_banned:null,p_subscription:body.subscription_end_date??null,p_set_subscription:body.subscription_end_date!==undefined} as never);
  if(error)return NextResponse.json({error:error.message},{status:400});

  return NextResponse.json({ ok: true });
}
