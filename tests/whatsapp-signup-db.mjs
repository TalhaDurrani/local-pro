// Synthetic, isolated PGlite only. No live Meta or Supabase credentials.
import {makeDatabase} from "./fixtures/workflow-db.mjs";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import {acceptWhatsAppWebhook,digest} from "../src/lib/whatsapp-verification.ts";
const {db,A,B,P,Q,M,C}=await makeDatabase({v3:true});
const migration=await readFile(new URL("../supabase/migrations/20261227173000_whatsapp_signup_verification.sql",import.meta.url),"utf8");
const config={wabaId:"123",businessPhoneId:"456",businessPhone:"923311111111",appSecret:"fixture-not-a-real-Meta-secret-0000",verifyToken:"fixture-not-real-token-0000000"};
const nonce=(c)=>c.repeat(43);
const ids=["77777777-7777-4777-8777-777777777777","88888888-8888-4888-8888-888888888888","99999999-9999-4999-8999-999999999999","aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"];
const details=(phone,role="user",capability)=>({full_name:"Test",phone,role,city:"Sheikhupura",province:"Punjab",district:"Sheikhupura",nearest_landmark:"Fixture",category:role==="provider"?"Electrician":null,...(capability?{whatsapp_signup_capability:capability}:{})});
async function as(id,role="authenticated"){await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id??""]);await db.exec("set role "+role);}
async function one(sql,params=[]){return (await db.query(sql,params)).rows[0];}
async function issue(phone,email,role,msg,cap,account="123",number="456"){
 return (await one("select issue_whatsapp_signup_challenge($1,$2,$3,$4,$5,$6,$7) as v",[phone,email,role,digest(msg),digest(cap),account,number])).v;
}
async function status(cap,account="123",number="456"){return (await one("select whatsapp_signup_challenge_status($1,$2,$3) as v",[digest(cap),account,number])).v;}
async function hook(email,meta){return (await one("select hook_whatsapp_before_user_created($1::jsonb) as v",[JSON.stringify({user:{email,user_metadata:meta},metadata:{hook_type:"before-user-created"}})])).v;}
async function insert(id,email,meta){await db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,$2,$3::jsonb)",[id,email,JSON.stringify(meta)]);}
async function event(msgToken,phone,id,opts={},secret=config.appSecret){
 const msg={from:phone,id:"wamid."+id,timestamp:String(Math.floor(Date.now()/1000)),type:"text",text:{body:"ProLocal verify "+msgToken},...opts};
 if(phone===null)delete msg.from;
 const raw=JSON.stringify({object:"whatsapp_business_account",entry:[{id:"123",changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:"456"},messages:[msg]}}]}]});
 const req=new Request("https://fixture.invalid/api/webhooks/whatsapp",{method:"POST",headers:{"x-hub-signature-256":"sha256="+createHmac("sha256",secret).update(raw).digest("hex")},body:raw});
 const accepted=[];
 const response=await acceptWhatsAppWebhook(req,config,async proof=>{
   const {p_digest,p_sender_phone,p_waba_id,p_business_phone_id,p_event_digest,p_sent_at}=proof;
   await as(null,"service_role");
   const result=await one("select consume_whatsapp_contact_challenge($1,$2,$3,$4,$5,$6) as v",[p_digest,p_sender_phone,p_waba_id,p_business_phone_id,p_event_digest,p_sent_at]);
   accepted.push(result.v);return result.v;
 });
 return {response,accepted};
}
try{
 await db.exec("create role supabase_auth_admin; grant usage on schema auth to supabase_auth_admin; grant insert,select,update on auth.users to supabase_auth_admin; alter table auth.users add column if not exists phone text; alter table auth.users add column if not exists phone_confirmed_at timestamptz");
 await db.exec(migration);await db.exec(migration);
 await as(null,"supabase_auth_admin");
 assert.deepEqual(await hook("legacy@test.local",details("03000000006")),{}); // gate disabled
 await insert(C,"legacy@test.local",details("03000000006","user",nonce("z")));
 await db.exec("reset role");
 assert.equal((await one("select raw_user_meta_data from auth.users where id=$1",[C])).raw_user_meta_data.whatsapp_signup_capability,undefined);
 await as(null,"service_role");
 assert.equal(await issue("03000000011","new@test.local","user",nonce("A"),nonce("B")),"unavailable");
 assert.deepEqual((await one("select whatsapp_signup_gate_status('123','456') as v")).v,{required:false,configured:false});
 await assert.rejects(()=>db.query("update whatsapp_signup_settings set required=true"),/permission denied/i);
 await as(A);await assert.rejects(()=>issue("03000000011","new@test.local","user",nonce("A"),nonce("B")),/permission denied/i);
 await assert.rejects(()=>hook("new@test.local",details("03000000011")),/permission denied/i);
 await assert.rejects(()=>db.query("select * from whatsapp_signup_challenges"),/permission denied/i);
 await as(null,"anon");await assert.rejects(()=>status(nonce("B")),/permission denied/i);
 await db.exec("reset role");
 await db.exec("update whatsapp_signup_settings set required=true,waba_id='123',business_phone_id='456';");
 // Migration replay must not silently disable a required gate.
 await db.exec(migration);
 await as(null,"supabase_auth_admin");
 assert.ok((await hook("new@test.local",details("03000000011"))).error);
 await assert.rejects(()=>insert(ids[0],"new@test.local",details("03000000011")),/Complete WhatsApp verification/i);
 await assert.rejects(()=>insert(ids[0],"new@test.local",{...details("03000000011"),phone_verified:true,whatsapp_verified:true}),/Complete WhatsApp verification/i);
 await as(null,"service_role");await assert.rejects(()=>db.query("select * from whatsapp_signup_receipts"),/permission denied/i);
 assert.deepEqual((await one("select whatsapp_signup_gate_status('123','456') as v")).v,{required:true,configured:true});
 assert.equal(await issue("03000000011","NEW@test.local","user",nonce("A"),nonce("B")),"issued");
 assert.equal(await issue("03000000011","different@test.local","user",nonce("C"),nonce("D")),"rate_limited");
 assert.equal(await issue("03000000012","new@test.local","provider",nonce("C"),nonce("D")),"rate_limited");
 assert.equal(await status(nonce("B")),"pending");
 assert.equal(await status(nonce("A")),"expired"); // received WhatsApp nonce cannot poll/authorize browser
 assert.deepEqual(await event(nonce("A"),"923000000011","forged",{},"wrong"),{response:403,accepted:[]});
 assert.deepEqual(await event(nonce("A"),null,"hidden",{from_user_id:"PK.fixture"}),{response:200,accepted:[]});
 assert.deepEqual(await event(nonce("A"),"923000000012","wrong"),{response:200,accepted:[false]});
 assert.equal(await status(nonce("B")),"pending");
 await as(null,"supabase_auth_admin");await assert.rejects(()=>insert(ids[0],"new@test.local",details("03000000011","user",nonce("B"))),/Complete WhatsApp verification/i);
 assert.deepEqual(await event(nonce("A"),"923000000011","right"),{response:200,accepted:[true]});
 assert.deepEqual(await event(nonce("A"),"923000000011","right"),{response:200,accepted:[false]});
 assert.deepEqual(await event(nonce("A"),"923000000011","newid"),{response:200,accepted:[false]});
 assert.equal(await status(nonce("B")),"verified");
 assert.equal(await status(nonce("B"),"999"),"expired");
 await as(null,"supabase_auth_admin");
 assert.ok((await hook("other@test.local",details("03000000011","user",nonce("B")))).error);
 assert.ok((await hook("new@test.local",details("03000000012","user",nonce("B")))).error);
 assert.ok((await hook("new@test.local",details("03000000011","provider",nonce("B")))).error);
 assert.deepEqual(await hook("new@test.local",details("03000000011","user",nonce("B"))),{});
 assert.deepEqual(await hook("NEW@test.local",details("03000000011","user",nonce("B"))),{});
 await assert.rejects(()=>insert(ids[0],"different@test.local",details("03000000011","user",nonce("B"))),/Complete WhatsApp verification/i);
 await assert.rejects(()=>insert(ids[0],"new@test.local",details("03000000012","user",nonce("B"))),/Complete WhatsApp verification/i);
 await assert.rejects(()=>insert(ids[0],"new@test.local",details("03000000011","provider",nonce("B"))),/Complete WhatsApp verification/i);
 // Existing profile validation failure rolls back consumption and allows proper retry.
 await assert.rejects(()=>insert(ids[0],"new@test.local",{...details("03000000011","user",nonce("B")),city:""}),/location are required/i);
 await as(null,"service_role");assert.equal(await status(nonce("B")),"verified");
 await as(null,"supabase_auth_admin");await insert(ids[0],"new@test.local",details("03000000011","user",nonce("B")));
 await assert.rejects(()=>insert(ids[1],"new@test.local",details("03000000011","user",nonce("B"))),/Complete WhatsApp verification/i);
 await db.exec("reset role");
 assert.equal((await one("select raw_user_meta_data from auth.users where id=$1",[ids[0]])).raw_user_meta_data.whatsapp_signup_capability,undefined);
 assert.equal((await one("select phone,role from profiles where id=$1",[ids[0]])).role,"user");
 assert.equal((await one("select phone_confirmed_at from auth.users where id=$1",[ids[0]])).phone_confirmed_at,null);
 assert.equal((await one("select count(*)::int as n from whatsapp_signup_receipts where user_id=$1",[ids[0]])).n,1);
 await as(ids[0]);assert.equal((await one("select get_my_phone_verification() as v")).v.verified,false);
 await as(null,"service_role");assert.equal(await status(nonce("B")),"expired");
 console.log("PASS: disabled rollout unchanged, mandatory hard gate, direct/Auth hook bypass rejected, hidden/wrong sender rejected, email/phone/role bound, one-use browser capability stripped, failed profile insert rolled back");
 // Provider signup uses exactly the same requirement, never technician approval.
 assert.equal(await issue("03000000012","provider@test.local","provider",nonce("C"),nonce("D")),"issued");
 await db.exec("reset role");await db.query("update whatsapp_signup_challenges set expires_at=now()-interval '1 minute' where challenge_digest=$1",[digest(nonce("C"))]);
 assert.deepEqual(await event(nonce("C"),"923000000012","expired"),{response:200,accepted:[false]});
 await db.exec("reset role");await db.query("update whatsapp_signup_challenges set issued_at=now()-interval '31 seconds' where challenge_digest=$1",[digest(nonce("C"))]);
 await as(null,"service_role");assert.equal(await issue("03000000012","provider@test.local","provider",nonce("E"),nonce("F")),"issued");
 assert.deepEqual(await event(nonce("E"),"923000000012","stale",{timestamp:String(Math.floor(Date.now()/1000)-600)}),{response:200,accepted:[false]});
 assert.deepEqual(await event(nonce("E"),"923000000012","future",{timestamp:String(Math.floor(Date.now()/1000)+120)}),{response:200,accepted:[false]});
 assert.deepEqual(await event(nonce("E"),"923000000012","right"),{response:200,accepted:[false]}); // previous account used event ID
 assert.deepEqual(await event(nonce("E"),"923000000012","provider"),{response:200,accepted:[true]});
 await db.exec("reset role");await db.query("update whatsapp_signup_challenges set proof_expires_at=now()-interval '1 minute',issued_at=now()-interval '31 seconds' where challenge_digest=$1",[digest(nonce("E"))]);
 await as(null,"supabase_auth_admin");await assert.rejects(()=>insert(ids[1],"provider@test.local",details("03000000012","provider",nonce("F"))),/Complete WhatsApp verification/i);
 await as(null,"service_role");assert.equal(await issue("03000000012","provider@test.local","provider",nonce("G"),nonce("H")),"issued");
 assert.deepEqual(await event(nonce("G"),"923000000012","provider2"),{response:200,accepted:[true]});
 await as(null,"supabase_auth_admin");await insert(ids[1],"provider@test.local",details("03000000012","provider",nonce("H")));
 await db.exec("reset role");
 assert.equal((await one("select role from profiles where id=$1",[ids[1]])).role,"provider");
 assert.equal((await one("select is_verified from provider_details where provider_id=$1",[ids[1]])).is_verified,false);
 // Existing users and password/recovery-equivalent UPDATE are not subject to INSERT-only gate.
 await as(null,"supabase_auth_admin");await db.query("update auth.users set raw_user_meta_data=raw_user_meta_data||'{\"recovery_fixture\":true}'::jsonb where id=$1",[C]);
 await db.exec("reset role");assert.equal((await one("select raw_user_meta_data from auth.users where id=$1",[C])).raw_user_meta_data.recovery_fixture,true);
 await as(null,"service_role");assert.equal(await issue("03000000012","provider@test.local","provider",nonce("I"),nonce("J")),"rate_limited");
 console.log("PASS: provider requires proof too; stale/expired/future/replayed messages rejected, expired proof cannot register, separate provider approval unchanged, existing Auth UPDATE unaffected");
}finally{await db.close();}
