import {isSameOriginMutation} from "@/lib/request-origin";
import {NextRequest,NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {pushConfig} from "@/lib/push/config";
import {allowedPushEndpoint,parsePushSubscription} from "@/lib/push/validation";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function currentUser() {
  const supabase=await createClient();
  const {data:{user},error}=await supabase.auth.getUser();
  if(error||!user)return null;
  const {data:profile,error:profileError}=await supabase.from("profiles").select("id,is_banned").eq("id",user.id).maybeSingle();
  return !profileError&&profile&&!profile.is_banned?user.id:null;
}
export async function GET(){
  if(!await currentUser())return reply({error:"Authentication required"},401);
  const config=pushConfig();
  return reply({configured:!!config,publicKey:config?.publicKey??null});
}
export async function POST(req:NextRequest){
  if(!isSameOriginMutation(req))return reply({error:"Invalid origin"},403);
  const userId=await currentUser();
  if(!userId)return reply({error:"Authentication required"},401);
  if(!pushConfig())return reply({error:"Push delivery is not configured"},503);
  const raw=await req.text();
  if(raw.length>4096)return reply({error:"Invalid subscription"},400);
  let data:ReturnType<typeof parsePushSubscription>;
  try{data=parsePushSubscription(JSON.parse(raw));}catch{data=null;}
  if(!data)return reply({error:"Invalid or unsupported push subscription"},400);
  const admin=createAdminClient();
  const {data:registered,error}=await admin.rpc("register_web_push_subscription",{
    p_user_id:userId,p_endpoint:data.endpoint,p_p256dh:data.p256dh,p_auth:data.auth,p_language:data.language
  } as never);
  if(error)return reply({error:"Unable to register push subscription"},503);
  if(registered!==true)return reply({error:"Unable to register this device; disconnect an old device or confirm account ownership"},409);
  return reply({subscribed:true});
}
export async function DELETE(req:NextRequest){
  if(!isSameOriginMutation(req))return reply({error:"Invalid origin"},403);
  const userId=await currentUser();
  if(!userId)return reply({error:"Authentication required"},401);
  let endpoint:unknown;try{const raw=await req.text();if(raw.length>4096)return reply({error:"Invalid subscription"},400);endpoint=JSON.parse(raw).endpoint;}catch{return reply({error:"Invalid subscription"},400);}
  if(!allowedPushEndpoint(endpoint))return reply({error:"Invalid subscription"},400);
  const admin=createAdminClient();
  const {error}=await admin.from("web_push_subscriptions").delete().eq("endpoint",endpoint).eq("user_id",userId);
  return error?reply({error:"Unable to revoke subscription"},503):reply({subscribed:false});
}
