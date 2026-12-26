// Run against an isolated PGlite fixture only. No live Supabase/Auth credentials.
import {makeDatabase} from "./fixtures/workflow-db.mjs";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const {db,A,B,P,Q,M,C}=await makeDatabase();
async function as(id,role="authenticated"){await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id??""]);await db.exec("set role "+role);}
async function one(sql,params=[]){return (await db.query(sql,params)).rows[0];}
async function rejected(fn,msg){await assert.rejects(fn,msg);}
try{
 // Old fixture only contains these synthetic profiles, with no real auth accounts.
 // Emulate the Auth authoritative fields to test receipt logic without claiming SMS delivery.
 await db.exec("alter table auth.users add column if not exists phone text; alter table auth.users add column if not exists phone_confirmed_at timestamptz");
 await db.exec(await readFile(new URL("../supabase/migrations/0013_v3_auth_safety.sql",import.meta.url),"utf8"));
 const meta={role:"user",full_name:"Test",phone:"1",city:"Sheikhupura",province:"Punjab",district:"Sheikhupura",nearest_landmark:"Fixture"};
 await rejected(()=>db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,'invalid@test.local',$2::jsonb)",[C,JSON.stringify(meta)]),/valid Pakistani mobile/i);
 await rejected(()=>db.query("insert into auth.users(id,email,raw_user_meta_data) values($1,'invalid@test.local',$2::jsonb)",[C,JSON.stringify({...meta,phone:"abc03000000009"})]),/valid Pakistani mobile/i);
 await db.query("insert into auth.users(id,email,raw_user_meta_data,phone,phone_confirmed_at) values($1,'test@test.local',$2::jsonb,'923000000009',now())",[C,JSON.stringify({...meta,phone:"+92 300 0000009"})]);
 assert.equal((await one("select phone from profiles where id=$1",[C])).phone,"03000000009");
 console.log("PASS strict Pakistan mobile signup and canonical format");
 await as(C);
 assert.equal((await one("select get_my_phone_verification() as v")).v.verified,false);
 await rejected(()=>db.query("select record_service_phone_verification($1,$2)",[C,"03000000009"]),/permission denied/i);
 // Auth autoconfirm alone is not trusted. A trusted OTP-route receipt is required.
 await as(null,"service_role");
 await db.query("select record_service_phone_verification($1,$2)",[C,"03000000009"]);
 await as(C);
 assert.equal((await one("select get_my_phone_verification() as v")).v.verified,true);
 await rejected(()=>db.query("update profiles set phone='1' where id=$1",[C]),/valid Pakistani mobile/i);
 await db.query("update profiles set phone='03000000010' where id=$1",[C]);
 assert.equal((await one("select get_my_phone_verification() as v")).v.verified,false);
 console.log("PASS server-only verification receipt, profile contact change invalidates badge");
 await as(A);const r=(await one("select request_service($1,null,null,null,'test work',null,'fixture address') as id",[P])).id;
 await rejected(()=>db.query("select deactivate_service_account($1,$1)",[A]),/permission denied/i);
 await as(null,"service_role");
 await rejected(()=>db.query("select deactivate_service_account($1,$1)",[P]),/active bookings/i);
 await rejected(()=>db.query("select deactivate_service_account($1,$2)",[A,P]),/administrator/i);
 await as(A);await db.query("select change_service_request($1,'cancel')",[r]);
 await db.exec("reset role");
 await db.query("insert into transactions(sender_id,receiver_id,amount,status) values($1,$2,500,'pending')",[A,P]);
 await as(null,"service_role");
 await rejected(()=>db.query("select deactivate_service_account($1,$1)",[A]),/pending or disputed payments/i);
 await db.exec("reset role");
 await db.query("update transactions set status='success' where sender_id=$1",[A]);
 await as(null,"service_role");
 await db.query("select deactivate_service_account($1,$1)",[A]);
 await rejected(()=>db.query("select update_service_admin_profile($1,$2,false,null,false)",[M,A]),/closed account/i);
 await db.exec("reset role");
 assert.equal((await one("select is_banned from profiles where id=$1",[A])).is_banned,true);
 assert.equal((await one("select count(*)::int as n from transactions where sender_id=$1",[A])).n,1);
 assert.equal((await one("select count(*)::int as n from service_requests where seeker_id=$1",[A])).n,1);
 assert.equal((await one("select count(*)::int as n from audit_log where action='user.deactivate' and target_id=$1",[A])).n,1);
 await rejected(()=>db.query("delete from profiles where id=$1",[A]),/account deactivation/i);
 console.log("PASS closure blocked on active jobs/payments, audited, histories retained and hard deletion rejected");
}finally{await db.close();}
