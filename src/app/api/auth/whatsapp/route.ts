import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {isSameOriginMutation} from "@/lib/request-origin";
import {normalizeSignupEmail} from "@/lib/auth-flow";
import {digest,newWhatsAppChallenge,readBoundedBody,readWhatsAppConfig} from "@/lib/whatsapp-verification";

export const dynamic="force-dynamic";
export const runtime="nodejs";
const reply=(payload:unknown,status=200)=>NextResponse.json(payload,{status,headers:{"Cache-Control":"no-store"}});
// The DB switch is authoritative. Never advertise availability from env alone.
export async function GET(){
 const config=readWhatsAppConfig();
 const requested=process.env.WHATSAPP_VERIFICATION_ENABLED==="true";
 try{
  const result=await createAdminClient().rpc("whatsapp_signup_gate_status",{p_waba_id:config?.wabaId||"",p_business_phone_id:config?.businessPhoneId||""} as never);
  const data=result.data as {required?:boolean;configured?:boolean}|null;
  if(result.error||!data||typeof data.required!=="boolean")return reply({required:requested,available:false});
  return reply({required:data.required||requested,available:data.required===true&&data.configured===true&&!!config});
 }catch{return reply({required:requested,available:false});}
}
export async function POST(request:NextRequest){
 const config=readWhatsAppConfig();if(!config)return reply({error:"Unavailable"},503);
 if(!isSameOriginMutation(request))return reply({error:"Invalid request origin"},403);
 try{
  const raw=await readBoundedBody(request,4096);if(!raw)return reply({error:"Invalid request"},400);
  const body=JSON.parse(new TextDecoder().decode(raw));
  const admin=createAdminClient();
  if(body?.action==="status"){
   if(typeof body.capability!=="string"||!(/^[A-Za-z0-9_-]{43}$/.test(body.capability)))return reply({error:"Invalid request"},400);
   const result=await admin.rpc("whatsapp_signup_challenge_status",{p_capability_digest:digest(body.capability),p_waba_id:config.wabaId,p_business_phone_id:config.businessPhoneId} as never);
   if(result.error)return reply({error:"Unavailable"},503);
   return reply({status:["verified","pending"].includes(String(result.data))?result.data:"expired"});
  }
  if(body?.action!=="start"||typeof body.phone!=="string"||!/^03\d{9}$/.test(body.phone)||typeof body.email!=="string"||!["user","provider"].includes(body.role))return reply({error:"Invalid details"},400);
  const email=normalizeSignupEmail(body.email);if(!email)return reply({error:"Invalid details"},400);
  const challenge=newWhatsAppChallenge(config);
  const result=await admin.rpc("issue_whatsapp_signup_challenge",{
   p_phone:body.phone,p_email:email,p_role:body.role,p_challenge_digest:challenge.challengeDigest,p_capability_digest:challenge.capabilityDigest,
   p_waba_id:config.wabaId,p_business_phone_id:config.businessPhoneId
  } as never);
  if(result.error)return reply({error:"Unavailable"},503);
  const issued=String(result.data);
  if(issued==="rate_limited")return reply({error:"Try again later"},429);
  if(issued!=="issued")return reply({error:"Unavailable"},503);
  return reply({url:challenge.url,capability:challenge.signupCapability,expiresIn:300});
 }catch{return reply({error:"Unavailable"},503);}
}
