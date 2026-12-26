import assert from "node:assert/strict";
import {makeDatabase} from "./fixtures/workflow-db.mjs";
import {setupRequestMediaFixture} from "./fixtures/request-media-db.mjs";
const {db,A,B,P,Q}=await makeDatabase();
try{
 await setupRequestMediaFixture(db);
 // Simulate accidentally broad old storage policy; restrictive policies must
 // still guard this bucket. Anonymous access must not read request attachments.
 await db.exec("create policy legacy_broad on storage.objects for all to public using(true) with check(true)");
 const set=async(id,role="authenticated")=>{await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec("set role "+role);};
 const d="10101010-1010-4010-8010-101010101010", m="20202020-2020-4020-8020-202020202020", path=`${A}/${d}/${m}.jpg`;
 const args=[d,P,null,null,null,"Test photo problem",null,"123 test street",JSON.stringify([{path}])];
 const submit=()=>db.query("select public.request_service_with_draft($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb) as id",args);
 const readObjects=()=>db.query("select name from storage.objects where bucket_id='service-request-media'");
 const readMedia=()=>db.query("select object_name from public.service_request_media");
 await set(A);
 await assert.rejects(submit(),/Attachment upload not found/);
 assert.equal((await db.query("select id from service_requests")).rows.length,0);
 await assert.rejects(db.query("insert into storage.objects(bucket_id,name,metadata) values('service-request-media',$1,$2::jsonb)",[`${B}/${d}/${m}.jpg`,JSON.stringify({size:100,mimetype:"image/jpeg"})]));
 await db.query("insert into storage.objects(bucket_id,name,metadata) values('service-request-media',$1,$2::jsonb)",[path,JSON.stringify({size:100,mimetype:"image/jpeg"})]);
 assert.equal((await readObjects()).rows.length,1);
 await set(P);assert.equal((await readObjects()).rows.length,0);
 await assert.rejects(db.query("insert into storage.objects(bucket_id,name,metadata) values('service-request-media',$1,$2::jsonb)",[`${P}/${d}/${m}.jpg`,JSON.stringify({size:100,mimetype:"image/jpeg"})]));
 await set(A);const id=(await submit()).rows[0].id;
 assert.equal((await submit()).rows[0].id,id);
 assert.equal((await db.query("select id from service_requests")).rows.length,1);
 args[5]="Modified after lost response";
 await assert.rejects(submit(),/unchanged saved request/);
 args[5]="Test photo problem";
 assert.equal((await readMedia()).rows.length,1);
 await db.query("delete from storage.objects where name=$1",[path]);
 assert.equal((await readObjects()).rows.length,1);
 await set(B);assert.equal((await readObjects()).rows.length,0);assert.equal((await readMedia()).rows.length,0);
 await set(Q);assert.equal((await readObjects()).rows.length,0);assert.equal((await readMedia()).rows.length,0);
 await set("","anon");assert.equal((await readObjects()).rows.length,0);
 await set(P);assert.equal((await readObjects()).rows.length,1);assert.equal((await readMedia()).rows.length,1);
 await db.query("select public.change_service_request($1,'decline')",[id]);
 assert.equal((await readObjects()).rows.length,0);assert.equal((await readMedia()).rows.length,0);
 await set(A);assert.equal((await readObjects()).rows.length,1);
 assert.equal((await submit()).rows[0].id,id);
 console.log("PASS: private request media staging, intended provider access, wrong owner/other users/anon denied, restrictive policies, immutable attached file, atomic upload requirement, replay after decline -> same booking, edited replay denied.");
}finally{await db.close();}
