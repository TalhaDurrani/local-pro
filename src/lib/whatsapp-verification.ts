// Server-only usage. Pure helpers are imported directly by isolated Node tests.
import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";

export type WhatsAppConfig={wabaId:string;businessPhoneId:string;businessPhone:string;appSecret:string;verifyToken:string};
export function readWhatsAppConfig(env:NodeJS.ProcessEnv=process.env):WhatsAppConfig|null{
 const {WHATSAPP_VERIFICATION_ENABLED:enabled,WHATSAPP_VERIFICATION_WABA_ID:wabaId,
 WHATSAPP_VERIFICATION_PHONE_NUMBER_ID:businessPhoneId,WHATSAPP_VERIFICATION_BUSINESS_PHONE:businessPhone,
 WHATSAPP_VERIFICATION_APP_SECRET:appSecret,WHATSAPP_VERIFICATION_VERIFY_TOKEN:verifyToken,
 NEXT_PUBLIC_SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:serviceKey}=env;
 if(enabled!=="true"||!wabaId||!/^\d{1,32}$/.test(wabaId)||!businessPhoneId||!/^\d{1,32}$/.test(businessPhoneId)
 ||!businessPhone||!(/^[1-9]\d{7,14}$/.test(businessPhone))||!appSecret||appSecret.length<32||
 !verifyToken||verifyToken.length<32||!url||!serviceKey||serviceKey.startsWith("sb_publishable_"))return null;
 return {wabaId,businessPhoneId,businessPhone,appSecret,verifyToken};
}
export function digest(value:string):string{return createHash("sha256").update(value).digest("hex");}
export function webhookVerifyTokenMatches(candidate:string|null,expected:string):boolean{
 return candidate!==null&&candidate.length<=256&&timingSafeEqual(Buffer.from(digest(candidate),"hex"),Buffer.from(digest(expected),"hex"));
}
export function validWebhookSignature(raw:Uint8Array,signature:string|null,secret:string):boolean{
 if(!signature||!/^sha256=[a-f0-9]{64}$/i.test(signature))return false;
 return timingSafeEqual(createHmac("sha256",secret).update(raw).digest(),Buffer.from(signature.slice(7),"hex"));
}
export function newWhatsAppChallenge(config:WhatsAppConfig){
 const token=randomBytes(32).toString("base64url");
 const signupCapability=randomBytes(32).toString("base64url");
 const link=new URL("https://wa.me/"+config.businessPhone);
 link.searchParams.set("text","ProLocal verify "+token);
 return {challengeDigest:digest(token),signupCapability,capabilityDigest:digest(signupCapability),url:link.toString()};
}

export type WhatsAppProof={p_digest:string;p_sender_phone:string;p_waba_id:string;p_business_phone_id:string;p_event_digest:string;p_sent_at:string};
function record(input:unknown):Record<string,unknown>|null{
 return input!==null&&typeof input==="object"&&!Array.isArray(input)?input as Record<string,unknown>:null;
}
function list(input:unknown):unknown[]{return Array.isArray(input)?input:[];}
// Meta's message.from is the actual sender number where supplied. Do not fall
// back to from_user_id (BSUID), typed numbers, or any shared contact payload.
export function extractWhatsAppProofs(input:unknown,config:WhatsAppConfig):WhatsAppProof[]{
 const payload=record(input);
 if(payload?.object!=="whatsapp_business_account")return [];
 const out:WhatsAppProof[]=[];
 for(const entry of list(payload.entry)){
  const e=record(entry);if(e?.id!==config.wabaId)continue;
  for(const change of list(e.changes)){
   const c=record(change);if(c?.field!=="messages")continue;
   const v=record(c.value);
   if(v?.messaging_product!=="whatsapp"||record(v.metadata)?.phone_number_id!==config.businessPhoneId)continue;
   for(const msg of list(v.messages)){
    const m=record(msg);
    if(m?.type!=="text"||typeof m.from!=="string"||!/^923\d{9}$/.test(m.from)
     ||typeof m.id!=="string"||!/^wamid\.[A-Za-z0-9_+=/.-]{1,250}$/.test(m.id)
     ||typeof m.timestamp!=="string"||!/^\d{10}$/.test(m.timestamp))continue;
    // Group messages and replies/forwards are not accepted as a fresh verification.
    if(m.context!==undefined||m.group_id!==undefined)continue;
    const body=record(m.text)?.body;
    if(typeof body!=="string")continue;
    const token=/^ProLocal verify ([A-Za-z0-9_-]{43})$/.exec(body.trim())?.[1];
    if(!token)continue;
    out.push({p_digest:digest(token),p_sender_phone:m.from,p_waba_id:config.wabaId,
     p_business_phone_id:config.businessPhoneId,p_event_digest:digest(config.wabaId+"\0"+config.businessPhoneId+"\0"+m.id),
     p_sent_at:new Date(Number(m.timestamp)*1000).toISOString()});
   }
  }
 }
 return out;
}
// Limit read size before authentication and parsing; never log incoming content.
export async function readBoundedBody(request:Request,maxBytes=1_048_576):Promise<Uint8Array|null>{
 if(!request.body)return null;
 const length=request.headers.get("content-length");
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>maxBytes))return null;
 const reader=request.body.getReader(), chunks:Uint8Array[]=[];let size=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.byteLength;
   if(size>maxBytes){await reader.cancel();return null;}
   chunks.push(value);
  }
  return Buffer.concat(chunks,size);
 }catch{return null;}finally{reader.releaseLock();}
}
// Testable signed-event handler. Invalid/missing phone evidence and duplicates
// get a normal 200 acknowledgement; temporary DB errors return 503 for retry.
export async function acceptWhatsAppWebhook(request:Request,config:WhatsAppConfig|null,consume:(proof:WhatsAppProof)=>Promise<boolean>):Promise<number>{
 if(!config)return 404;
 const raw=await readBoundedBody(request);
 if(!raw)return 413;
 if(!validWebhookSignature(raw,request.headers.get("x-hub-signature-256"),config.appSecret))return 403;
 let payload:unknown;try{payload=JSON.parse(new TextDecoder().decode(raw));}catch{return 400;}
 try{
  for(const proof of extractWhatsAppProofs(payload,config))await consume(proof);
  return 200;
 }catch{return 503;}
}
