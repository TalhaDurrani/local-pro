import {isSameOriginMutation} from "@/lib/request-origin";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function DELETE(request: Request) {
  if(!isSameOriginMutation(request))return NextResponse.json({error:"Invalid request origin"},{status:403});
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const body=await request.json().catch(()=>null);
  if(!user.email||typeof body?.password!=="string"||!body.password||typeof body?.fullName!=="string")return NextResponse.json({error:"Password and name confirmation required"},{status:400});
  const {data:profile}=await supabase.from("profiles").select("full_name").eq("id",user.id).maybeSingle();
  if(!profile||body.fullName.trim()!==profile.full_name.trim())return NextResponse.json({error:"Confirmation name mismatch"},{status:400});
  const reauth=await supabase.auth.signInWithPassword({email:user.email,password:body.password});
  if(reauth.error||reauth.data.user?.id!==user.id)return NextResponse.json({error:"Incorrect password"},{status:401});
  let admin;
  try {
    admin = createAdminClient();
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }

  const { error: deleteErr } = await admin.rpc("deactivate_service_account",{p_actor:user.id,p_target:user.id} as never);
  if (deleteErr) {
    return NextResponse.json({ error: deleteErr.message }, { status: 400 });
  }

  await supabase.auth.signOut({scope:"global"});
  return NextResponse.json({ ok: true });
}
