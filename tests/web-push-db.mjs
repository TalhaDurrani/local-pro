import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {makeDatabase} from "./fixtures/workflow-db.mjs";
const {db,A,B,P}=await makeDatabase();
const one=async(sql,p=[]) => (await db.query(sql,p)).rows[0];
const count=async(sql,p=[]) => Number((await one(sql,p)).count);
const endpoint="https://fcm.googleapis.com/fcm/send/fixture",key="B"+"a".repeat(86),auth="a".repeat(22);
try{
 const migration=await readFile(new URL("../supabase/migrations/0011_v3_push.sql",import.meta.url),"utf8");
 await db.exec(migration);await db.exec(migration);
 // service role only: users cannot read subscription credentials, inject subscriptions or claim work
 for (const role of ["authenticated","anon"]){
  await db.exec("set role "+role);
  for(const sql of ["select * from public.web_push_subscriptions","insert into public.web_push_subscriptions(user_id,endpoint,p256dh,auth,language) values ('"+A+"','https://fcm.googleapis.com/fcm/send/test','"+key+"','"+auth+"','en')","select * from public.claim_web_push_deliveries(20)","select public.finish_web_push_delivery(gen_random_uuid(),gen_random_uuid(),'sent')"])
    await assert.rejects(db.exec(sql));
  await db.exec("reset role");
 }
 console.log("PASS: clients cannot access push keys, inject subscriptions, or claim/finish delivery");
 // subscribed user gets one queue item; other user's notification has no subscription
 assert.equal((await one("select register_web_push_subscription($1,$2,$3,$4,'ur') as ok",[A,endpoint,key,auth])).ok,true);
 assert.equal((await one("select register_web_push_subscription($1,$2,$3,$4,'ur') as ok",[B,endpoint,key,"b".repeat(22)])).ok,false);
 assert.equal((await one("select user_id from web_push_subscriptions")).user_id,A);
 console.log("PASS: subscription transfer requires browser keys");
 const n=await one("insert into public.notifications(user_id,kind,title,body) values ($1,'fixture','Test','secret address') returning id",[A]);
 await db.query("insert into public.notifications(user_id,kind,title) values ($1,'fixture','Other user')",[B]);
 assert.equal(await count("select count(*) from web_push_deliveries"),1);
 await db.exec("set role service_role");
 const claimed=(await db.query("select * from public.claim_web_push_deliveries(20)")).rows;
 assert.equal(claimed.length,1);assert.equal(claimed[0].notification_id,n.id);
 assert.equal((await db.query("select * from public.claim_web_push_deliveries(20)")).rows.length,0);
 assert.equal((await one("select public.finish_web_push_delivery($1,gen_random_uuid(),'sent') as ok",[claimed[0].delivery_id])).ok,false);
 assert.equal((await one("select public.finish_web_push_delivery($1,$2,'retry') as ok",[claimed[0].delivery_id,claimed[0].lease_token])).ok,true);
 assert.equal((await db.query("select * from public.claim_web_push_deliveries(20)")).rows.length,0);
 await db.exec("reset role");
 await db.query("update web_push_deliveries set next_attempt_at=now()-interval '1 second'");
 const retry=(await db.query("select * from claim_web_push_deliveries(20)")).rows;
 assert.equal(retry.length,1);assert.equal(retry[0].attempts,2);
 assert.equal((await one("select finish_web_push_delivery($1,$2,'sent') as ok",[retry[0].delivery_id,retry[0].lease_token])).ok,true);
 assert.equal((await db.query("select * from claim_web_push_deliveries(20)")).rows.length,0);
 console.log("PASS: only owner notifications queued, one lease, stale lease rejected, backoff, no repeat after send");
 // No push after read; expired subscription is purged
 await db.query("insert into notifications(user_id,kind,title,read_at) values ($1,'fixture','Already read',now())",[A]);
 assert.equal((await db.query("select * from claim_web_push_deliveries(20)")).rows.length,0);
 await db.query("insert into notifications(user_id,kind,title) values ($1,'fixture','Next')",[A]);
 const next=(await db.query("select * from claim_web_push_deliveries(20)")).rows[0];
 assert.ok(next);
 assert.equal((await one("select finish_web_push_delivery($1,$2,'expired') as ok",[next.delivery_id,next.lease_token])).ok,true);
 assert.equal(await count("select count(*) from web_push_subscriptions"),0);
 assert.equal(await count("select count(*) from web_push_deliveries"),0);
 console.log("PASS: read notices dropped; 410/404 purges expired subscription and queue");
 // Banned account is not pushed; rebind to another account also prevents old notice delivery
 await db.query("insert into web_push_subscriptions(user_id,endpoint,p256dh,auth,language) values ($1,$2,$3,$4,'en')",[A,endpoint,key,auth]);
 await db.query("insert into notifications(user_id,kind,title) values ($1,'fixture','Queued')",[A]);
 await db.query("update web_push_subscriptions set user_id=$1",[B]);
 assert.equal((await db.query("select * from claim_web_push_deliveries(20)")).rows.length,0);
 await db.query("update profiles set is_banned=true where id=$1",[B]);
 await db.query("insert into notifications(user_id,kind,title) values ($1,'fixture','Banned')",[B]);
 assert.equal((await db.query("select * from claim_web_push_deliveries(20)")).rows.length,0);
 console.log("PASS: transfer of shared device and banned profile suppress old account notifications");
}finally{await db.close()}
