import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {makeDatabase} from "./fixtures/workflow-db.mjs";
const {db,A,B,P,M,C}=await makeDatabase();
const sql=(q,p=[])=>db.query(q,p);
const one=async(q,p=[])=> (await sql(q,p)).rows[0];
async function as(id,role="authenticated"){await db.exec("reset role");await sql("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec("set role "+role);}
const deny=async(q,p=[])=>{let blocked=false;try{await sql(q,p)}catch{blocked=true;}assert.ok(blocked,"Expected denial: "+q);};
const migration=await readFile(new URL("../supabase/migrations/0012_v3_family_sharing.sql",import.meta.url),"utf8");
try {
 await db.exec(migration); await db.exec(migration);
 await as(A);
 await sql("insert into homes(name) values('Family house')");
 const asset=(await one("insert into home_equipment(name,category,brand_model,next_service_date) values('Fridge','Appliance','secret serial',current_date+4) returning id")).id;
 const hidden=(await one("insert into home_equipment(name,category,archived) values('Private archived','Other',true) returning id")).id;
 await sql("insert into home_service_records(equipment_id,service_date,description,cost_pkr) values($1,current_date,'private technician / address',900)",[asset]);
 await deny("select create_home_family_invite('Sibling','viewer',false)");
 const invite=(await one("select create_home_family_invite('Sibling','viewer',true) as i")).i;
 assert.match(invite.code,/^[0-9a-f]{64}$/);
 const listing=(await one("select my_home_family_sharing() as j")).j;
 assert.equal(listing.invites.length,1); assert.ok(!JSON.stringify(listing).includes(invite.code));
 await deny("select * from home_family_invites");
 await deny("select request_home_family_access($1,true)",[invite.code]); // self
 await as(P);await deny("select request_home_family_access($1,true)",[invite.code]); // provider
 await as(B);
 await deny("select request_home_family_access($1,false)",[invite.code]); // consent
 await deny("select request_home_family_access($1,true)",["f".repeat(64)]);
 await deny("select shared_home_maintenance($1)",[A]);
 const pending=(await one("select request_home_family_access($1,true) as j",[invite.code])).j;
 assert.equal(pending.state,"pending");
 assert.equal((await one("select my_home_family_sharing() as j")).j.shared_homes[0].name,null);
 await deny("select shared_home_maintenance($1)",[A]);
 await deny("select decide_home_family_access($1,true)",[B]);
 await deny("select request_home_family_access($1,true)",[invite.code]); // single use
 await as(A);
 const p=(await one("select my_home_family_sharing() as j")).j.members[0];
 assert.equal(p.display_name,"Other");assert.equal(p.state,"pending");assert.ok(!JSON.stringify(p).includes("b@test.local"));
 await sql("select decide_home_family_access($1,true)",[B]);
 console.log("PASS: invite consent, one-time digest, pending owner approval, recipient display name only");
 await as(B);
 const snap=(await one("select shared_home_maintenance($1) as j",[A])).j;
 assert.equal(snap.equipment.length,1);
 const e=snap.equipment[0];assert.deepEqual(Object.keys(e).sort(),["category","id","name","next_service_date","service_dates","warranty_until"].sort());
 assert.equal(e.service_dates.length,1);
 assert.ok(!JSON.stringify(snap).includes("secret serial"));
 assert.ok(!JSON.stringify(snap).includes("private technician"));
 assert.ok(!JSON.stringify(snap).includes("900"));
 assert.deepEqual((await sql("select * from home_equipment where owner_id=$1",[A])).rows,[]);
 assert.deepEqual((await sql("select * from home_service_records where owner_id=$1",[A])).rows,[]);
 await deny("select * from home_family_members");
 await deny("select update_shared_home_reminder($1,$2,null)",[A,asset]);
 await deny("select record_home_service($1,null,current_date,'unauthorized',0,null,null)",[asset]);
 // Direct RLS update returns zero rows; cannot mutate owner equipment.
 assert.equal((await sql("update home_equipment set name='forged' where id=$1 returning id",[asset])).rows.length,0);
 await as(M);await deny("select shared_home_maintenance($1)",[A]);await deny("select * from home_family_members");
 await as(null,"anon");await deny("select my_home_family_sharing()");
 console.log("PASS: member receives curated data only; owner raw records/booking/contact and direct writes blocked; anonymous/admin denied");
 await as(A);await sql("select decide_home_family_access($1,false)",[B]);
 await as(B);await deny("select shared_home_maintenance($1)",[A]);
 await as(A);const caretaker=(await one("select create_home_family_invite('Caregiver','caretaker',true) as i")).i;
 const cancelled=(await one("select create_home_family_invite('Cancelled','viewer',true) as i")).i;
 await sql("select revoke_home_family_invite($1)",[cancelled.id]);
 await as(B);await deny("select request_home_family_access($1,true)",[cancelled.code]);await sql("select request_home_family_access($1,true)",[caretaker.code]);
 await as(A);await sql("select decide_home_family_access($1,true)",[B]);
 await as(B);await sql("select update_shared_home_reminder($1,$2,current_date+7)",[A,asset]);
 await deny("select update_shared_home_reminder($1,$2,null)",[A,hidden]);
 await deny("select update_shared_home_reminder($1,$2,null)",[C,asset]);
 await as(A);assert.equal((await one("select next_service_date=current_date+7 as good from home_equipment where id=$1",[asset])).good,true);
 await db.exec("reset role");await sql("update profiles set is_banned=true where id=$1",[A]);
 await as(B);await deny("select shared_home_maintenance($1)",[A]);await deny("select update_shared_home_reminder($1,$2,null)",[A,asset]);
 await db.exec("reset role");await sql("update profiles set is_banned=false where id=$1",[A]);
 await as(B);await sql("select leave_shared_home($1)",[A]);await deny("select shared_home_maintenance($1)",[A]);await deny("select update_shared_home_reminder($1,$2,null)",[A,asset]);
 await as(A);const expired=(await one("select create_home_family_invite('Expired','viewer',true) as i")).i;
 await db.exec("reset role");await sql("update home_family_invites set expires_at=now()-interval '1 minute' where id=$1",[expired.id]);
 await as(B);await deny("select request_home_family_access($1,true)",[expired.code]);
 console.log("PASS: revocation, expired/revoked invites, restricted caretaker edit, banned-owner and member leave denial");
} finally {await db.close();}
