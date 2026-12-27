import assert from "node:assert/strict";
import {test} from "node:test";
import {createHmac} from "node:crypto";
import {readWhatsAppConfig,newWhatsAppChallenge,digest,extractWhatsAppProofs,acceptWhatsAppWebhook,webhookVerifyTokenMatches} from "../src/lib/whatsapp-verification.ts";
const env={WHATSAPP_VERIFICATION_ENABLED:"true",WHATSAPP_VERIFICATION_WABA_ID:"123",
 WHATSAPP_VERIFICATION_PHONE_NUMBER_ID:"456",WHATSAPP_VERIFICATION_BUSINESS_PHONE:"923311111111",
 WHATSAPP_VERIFICATION_APP_SECRET:"unit-test-app-secret-not-production-0000",WHATSAPP_VERIFICATION_VERIFY_TOKEN:"unit-test-verify-token-not-production",
 NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321",SUPABASE_SERVICE_ROLE_KEY:"fixture_admin_key"};
const config=readWhatsAppConfig(env);
assert.ok(config);
const token="A".repeat(43);
const message={from:"923000000001",id:"wamid.fixture1",timestamp:"1798387200",type:"text",text:{body:"ProLocal verify "+token},from_user_id:"PK.abc123"};
function payload(msg=message,waba="123",number="456"){
 return {object:"whatsapp_business_account",entry:[{id:waba,changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:number},messages:[msg]}}]}]};
}
function request(value,secret=config.appSecret){
 const raw=JSON.stringify(value);
 return new Request("https://fixture.invalid/api/webhooks/whatsapp",{method:"POST",headers:{"content-type":"application/json","x-hub-signature-256":"sha256="+createHmac("sha256",secret).update(raw).digest("hex")},body:raw});
}
test("feature is off by default; no partial settings or publishable service credentials",()=>{
 assert.equal(readWhatsAppConfig({}),null);
 for(const name of Object.keys(env))assert.equal(readWhatsAppConfig({...env,[name]:""}),null,name);
 assert.equal(readWhatsAppConfig({...env,WHATSAPP_VERIFICATION_ENABLED:"false"}),null);
 assert.equal(readWhatsAppConfig({...env,SUPABASE_SERVICE_ROLE_KEY:"sb_publishable_fake"}),null);
 assert.equal(readWhatsAppConfig({...env,WHATSAPP_VERIFICATION_BUSINESS_PHONE:"https://evil.invalid"}),null);
 assert.ok(webhookVerifyTokenMatches(config.verifyToken,config.verifyToken));
 assert.equal(webhookVerifyTokenMatches("forged",config.verifyToken),false);
 assert.equal(webhookVerifyTokenMatches(null,config.verifyToken),false);
});
test("cryptographically random challenge is a fixed business WhatsApp URL, stores only digest",()=>{
 const a=newWhatsAppChallenge(config),b=newWhatsAppChallenge(config);
 assert.notEqual(a.challengeDigest,b.challengeDigest);
 const link=new URL(a.url);
 assert.equal(link.origin,"https://wa.me");assert.equal(link.pathname,"/923311111111");
 const challenge=link.searchParams.get("text").split(" ")[2];
 assert.equal(challenge.length,43);assert.equal(digest(challenge),a.challengeDigest);
 assert.notEqual(challenge,a.challengeDigest);
});
test("only explicitly present provider sender number and matching business IDs produce proof",()=>{
 const valid=extractWhatsAppProofs(payload(),config);
 assert.equal(valid.length,1);assert.equal(valid[0].p_digest,digest(token));
 assert.equal(valid[0].p_sender_phone,message.from);assert.equal(valid[0].p_waba_id,"123");
 const absent={...message};delete absent.from;
 const invalid=[
  payload(absent),payload({...message,from:"PK.abc123"}),payload({...message,from:"3000000001"}),
  payload({...message,from:"+923000000001"}),payload({...message,from:"923000000001x"}),
  payload({...message,type:"contacts",contacts:[{phones:[{phone:"923000000001"}]}]}),
  payload({...absent,text:{body:"ProLocal verify "+token+" 923000000001"}}),
  payload({...message,text:{body:"some "+token}}),payload({...message,context:{forwarded:true}}),
  payload({...message,group_id:"fixture"}),payload({...message,id:""}),payload({...message,timestamp:"bad"}),
  payload(message,"wrong"),payload(message,"123","wrong"),{...payload(),object:"other"},
  {object:"whatsapp_business_account",entry:[{id:"123",changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:"456"},message_echoes:[message]}}]}]}
 ];
 for(const item of invalid)assert.deepEqual(extractWhatsAppProofs(item,config),[]);
});
test("webhook authenticates exact raw bytes and rejects forged signature, oversized body and disabled config",async()=>{
 let calls=0;
 const consume=async()=>{calls++;return true;};
 assert.equal(await acceptWhatsAppWebhook(request(payload()),null,consume),404);
 assert.equal(await acceptWhatsAppWebhook(request(payload(),"forged"),config,consume),403);
 assert.equal(await acceptWhatsAppWebhook(new Request("https://fixture.invalid",{method:"POST",body:"{}"}),config,consume),403);
 assert.equal(await acceptWhatsAppWebhook(new Request("https://fixture.invalid",{method:"POST",headers:{"content-length":"2000000"},body:"{}"}),config,consume),413);
 assert.equal(calls,0);
 const absent={...message};delete absent.from;
 assert.equal(await acceptWhatsAppWebhook(request(payload(absent)),config,consume),200);
 assert.equal(calls,0);
 assert.equal(await acceptWhatsAppWebhook(request(payload()),config,consume),200);
 assert.equal(calls,1);
 assert.equal(await acceptWhatsAppWebhook(request(payload()),config,async()=>{throw Error("fixture DB unavailable")}),503);
});
