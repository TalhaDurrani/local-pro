import {timingSafeEqual} from "node:crypto";
import {NextRequest,NextResponse} from "next/server";
import webpush from "web-push";
import {createAdminClient} from "@/lib/supabase/admin";
import {pushConfig} from "@/lib/push/config";
import {allowedPushEndpoint,pushPayload,deliveryOutcome} from "@/lib/push/validation";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
type Delivery={delivery_id:string;notification_id:string;subscription_id:string;endpoint:string;p256dh:string;auth:string;language:string;attempts:number;lease_token:string};
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
function authorized(req:NextRequest,secret:string){
  const a=Buffer.from(req.headers.get("authorization")??""),b=Buffer.from("Bearer "+secret);
  return a.length===b.length&&timingSafeEqual(a,b);
}
async function dispatch(req:NextRequest) {
  const config=pushConfig();
  if(!config)return reply({error:"Push delivery is not configured"},503);
  if(!authorized(req,config.schedulerSecret))return reply({error:"Unauthorized"},401);
  const admin=createAdminClient();
  try{webpush.setVapidDetails(config.subject,config.publicKey,config.privateKey);}catch{return reply({error:"Invalid push configuration"},503);}
  const {data,error}=await admin.rpc("claim_web_push_deliveries",{p_limit:20} as never);
  if(error)return reply({error:"Push queue unavailable"},503);
  const totals={sent:0,expired:0,retry:0,dropped:0,failedUpdates:0};
  const queue=(data??[]) as Delivery[];
  // Up to four concurrent sends, each bounded by a request timeout.
  for(let start=0;start<queue.length;start+=4)await Promise.all(queue.slice(start,start+4).map(async row=>{
    let result:"sent"|"expired"|"retry"|"dropped"="dropped";
    if(allowedPushEndpoint(row.endpoint)){
      try{
        await webpush.sendNotification({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},pushPayload(row.notification_id,row.language),
          {TTL:300,timeout:6000,urgency:"normal",topic:row.notification_id.replace(/-/g,"")});
        result="sent";
      }catch(e){result=deliveryOutcome(e);}
    }
    const {data:updated,error}=await admin.rpc("finish_web_push_delivery",{p_delivery_id:row.delivery_id,p_lease_token:row.lease_token,p_result:result} as never);
    if(error||updated!==true)totals.failedUpdates++;else totals[result]++;
  }));
  return reply({processed:queue.length,...totals});
}
export const GET=dispatch;
export const POST=dispatch;
