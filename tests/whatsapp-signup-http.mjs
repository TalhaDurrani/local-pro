// Exercise Next route handlers over HTTP using only local fixture credentials.
import {spawn} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
const origin="http://127.0.0.1:9002",dbOrigin="http://127.0.0.1:54321";
const secret="test-only-whatsapp-app-secret-0000000",verify="test-only-whatsapp-verify-token-000000";
const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:dbOrigin,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_test_only",SUPABASE_SERVICE_ROLE_KEY:"fixture_admin_key",
 PROLOCAL_SCHEMA_READY:"0014",NEXT_TELEMETRY_DISABLED:"1",WHATSAPP_VERIFICATION_ENABLED:"true",TEST_WHATSAPP_SIGNUP_GATE:"1",
 WHATSAPP_VERIFICATION_WABA_ID:"123",WHATSAPP_VERIFICATION_PHONE_NUMBER_ID:"456",WHATSAPP_VERIFICATION_BUSINESS_PHONE:"923311111111",
 WHATSAPP_VERIFICATION_APP_SECRET:secret,WHATSAPP_VERIFICATION_VERIFY_TOKEN:verify,
 WEB_PUSH_PUBLIC_KEY:"",WEB_PUSH_PRIVATE_KEY:"",WEB_PUSH_SUBJECT:"",CRON_SECRET:""};
delete env.VERCEL;delete env.VERCEL_ENV;
const children=[];
function start(args){const child=spawn(process.execPath,args,{env,stdio:"inherit"});children.push(child);return child;}
async function ready(url,child){
 const deadline=Date.now()+100000;
 while(Date.now()<deadline){
  if(child.exitCode!==null)throw Error("Fixture process failed");
  try{const response=await fetch(url,{signal:AbortSignal.timeout(2000)});if(response.ok)return;}catch{}
  await delay(400);
 }throw Error("Timed out waiting for fixture");
}
async function post(body,requestOrigin=origin){return fetch(origin+"/api/auth/whatsapp",{method:"POST",headers:{origin:requestOrigin,"Content-Type":"application/json"},body:JSON.stringify(body)});}
async function webhook(messageToken,number,id,signingSecret=secret){
 const message={id:"wamid."+id,timestamp:String(Math.floor(Date.now()/1000)),type:"text",text:{body:"ProLocal verify "+messageToken}};
 if(number)message.from=number;else message.from_user_id="PK.fixture";
 const raw=JSON.stringify({object:"whatsapp_business_account",entry:[{id:"123",changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:"456"},messages:[message]}}]}]});
 return fetch(origin+"/api/webhooks/whatsapp",{method:"POST",headers:{"Content-Type":"application/json","x-hub-signature-256":"sha256="+createHmac("sha256",signingSecret).update(raw).digest("hex")},body:raw});
}
for(const u of [origin,dbOrigin]){try{await fetch(u,{signal:AbortSignal.timeout(1000)});throw Error("Port already in use; stop existing local test server.");}catch(e){if(e.message.includes("Port already"))throw e;}}
try{
 const fixture=start(["tests/fixtures/mock-supabase.mjs"]);
 await ready(dbOrigin+"/auth/v1/settings",fixture);
 const app=start(["node_modules/next/dist/bin/next","dev","--turbopack","--hostname","127.0.0.1","--port","9002"]);
 await ready(origin+"/api/auth/whatsapp",app);
 const state=await fetch(origin+"/api/auth/whatsapp").then(r=>r.json());
 assert.deepEqual(state,{required:true,available:true});
 assert.equal((await fetch(origin+"/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token="+verify+"&hub.challenge=123456")).status,200);
 assert.equal(await fetch(origin+"/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token="+verify+"&hub.challenge=123456").then(r=>r.text()),"123456");
 assert.equal((await fetch(origin+"/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123456")).status,403);
 const details={action:"start",phone:"03000000011",email:"fixture@test.local",role:"provider"};
 assert.equal((await post(details,"https://wrong.invalid")).status,403);
 assert.equal((await post({...details,phone:"123"})).status,400);
 const response=await post(details);assert.equal(response.status,200);
 const challenge=await response.json(),token=new URL(challenge.url).searchParams.get("text").split(" ")[2];
 assert.notEqual(challenge.capability,token);
 const check=async(capability)=>post({action:"status",capability}).then(r=>r.json());
 assert.deepEqual(await check(challenge.capability),{status:"pending"});
 assert.deepEqual(await check(token),{status:"expired"});
 assert.equal((await webhook(token,"923000000011","forged","wrong")).status,403);
 assert.equal((await webhook(token,null,"hidden")).status,200);
 assert.equal((await webhook(token,"923000000012","wrong")).status,200);
 assert.deepEqual(await check(challenge.capability),{status:"pending"});
 assert.equal((await webhook(token,"923000000011","right")).status,200);
 assert.equal((await webhook(token,"923000000011","right")).status,200);
 assert.deepEqual(await check(challenge.capability),{status:"verified"});
 assert.equal((await post(details)).status,429);
 for(const path of ["/auth?mode=signup","/auth?mode=login","/auth?mode=forgot"]){
  const page=await fetch(origin+path);assert.equal(page.status,200);assert.match(await page.text(),/FixCub logo/);
 }
 console.log("PASS local HTTP: gate, Meta challenge handshake, CSRF, input validation, forged/hidden/wrong/duplicate events, verified status, rate limit, signup/login/recovery pages reachable");
}finally{for(const child of children)if(child.exitCode===null)child.kill("SIGTERM");}
