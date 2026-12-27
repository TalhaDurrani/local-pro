import {NextRequest,NextResponse} from "next/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {acceptWhatsAppWebhook,readWhatsAppConfig,webhookVerifyTokenMatches} from "@/lib/whatsapp-verification";

export const runtime="nodejs";
export const dynamic="force-dynamic";
function response(status:number,body=""){return new NextResponse(body,{status,headers:{"Cache-Control":"no-store","Content-Type":"text/plain; charset=utf-8"}});}
export async function GET(request:NextRequest){
 const config=readWhatsAppConfig();if(!config)return response(404);
 const params=request.nextUrl.searchParams,challenge=params.get("hub.challenge");
 if(params.get("hub.mode")!=="subscribe"||!challenge||!/^\d{1,128}$/.test(challenge)||
 !webhookVerifyTokenMatches(params.get("hub.verify_token"),config.verifyToken))return response(403);
 return response(200,challenge);
}
export async function POST(request:NextRequest){
 return response(await acceptWhatsAppWebhook(request,readWhatsAppConfig(),async proof=>{
  const result=await createAdminClient().rpc("consume_whatsapp_contact_challenge",proof as never);
  if(result.error)throw new Error("Contact proof unavailable");
  return result.data===true;
 }));
}
