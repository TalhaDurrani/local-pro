import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {makeDatabase} from "./fixtures/workflow-db.mjs";
const {db,A,B,P,Q,C}=await makeDatabase();
await db.exec(await readFile(new URL("../supabase/migrations/0009_v3_provider_matching.sql",import.meta.url),"utf8"));
async function as(id,role="authenticated"){await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec("set role "+role);}
async function rows(sql,args=[]){return (await db.query(sql,args)).rows;}
async function deny(sql,args=[]){await assert.rejects(()=>db.query(sql,args));}
async function search(cat,lat=null,lng=null,city=null,q=null){
 return rows("select * from search_service_providers($1,$2,$3,$4,$5,false,false,'recommended')",[city,cat,q,lat,lng]);
}
await as(P);
await db.query("select set_provider_service_options('Plumber',array['Electrician','Painter'],5)");
await db.query("select set_provider_service_location(31.70321,74.20219)");
let p=(await rows("select category,secondary_skills,service_radius_km,loc_lat,loc_lng from provider_details where provider_id=$1",[P]))[0];
assert.deepEqual(p.secondary_skills,["Electrician","Painter"]);
assert.equal(p.service_radius_km,5);
assert.equal(p.loc_lat,31.7); assert.equal(p.loc_lng,74.2);
await deny("select set_provider_service_options('Plumber',array['Bad service'],10)");
await deny("select set_provider_service_options('Plumber',array['Electrician','Electrician'],10)");
await deny("select set_provider_service_options('Plumber',array['Plumber'],10)");
await deny("select set_provider_service_options('Plumber',array['Electrician'],-10)");
await deny("select set_provider_service_options('Bad service',array[]::text[],10)");
await deny("update provider_details set category='Bad service' where provider_id=$1",[P]);
await deny("update provider_details set secondary_skills=array['Carpenter'] where provider_id=$1",[P]);
console.log("PASS: provider options validate catalog, radius, duplicate skills, and coarse service center");
await as(A);
await deny("select set_provider_service_options('Plumber',array[]::text[],10)");
await deny("select hide_provider_service_location()");
let found=await search("Electrician",31.71,74.21);
assert.equal(found.length,1); assert.equal(found[0].id,P);assert.equal(found[0].category,"Electrician");
assert.equal(found[0].distance_meters%1000,0);
assert.ok(!("phone" in found[0])&&!('loc_lat' in found[0]));
assert.equal((await search("Painter",31.8,74.2)).length,0); // outside provider's 5km radius
found=await search("Painter",null,null," sheikhupura ");
assert.equal(found.length,1);assert.equal(found[0].distance_meters,null);
assert.equal((await search(null,null,null,"Sheikhupura","Electrician"))[0].id,P);
assert.equal((await search("Carpenter",null,null,"Sheikhupura")).length,0);
const profile=(await rows("select get_public_provider($1) as result",[P]))[0].result;
assert.deepEqual(profile.skills,["Plumber","Electrician","Painter"]);assert.equal(profile.service_radius_km,5);
for(const field of ["location","loc_lat","loc_lng","phone","nearest_landmark"]) assert.ok(!(field in profile),field);
console.log("PASS: customer discovers secondary skills, travel radius and approximate distance without private location");
await as(P);
await db.query("select set_provider_service_options('Plumber',array['Electrician','Painter'],25)");
await as(A);
assert.equal((await search("Painter",31.8,74.2)).length,1);
await db.exec("reset role");
await db.query("update provider_details set location_updated_at=now()-interval '8 days' where provider_id=$1",[P]);
await as(A);
assert.equal((await search("Painter",31.7,74.2)).length,0);
assert.equal((await search("Painter",null,null,"Sheikhupura")).length,1);
await as(P);
await db.query("select set_provider_service_location(31.7,74.2)");
await db.query("select hide_provider_service_location()");
await as(A);
assert.equal((await search("Painter",31.7,74.2)).length,0);
assert.equal((await search("Painter",null,null,"Sheikhupura")).length,1);
await as("", "anon");
await deny("select get_public_provider($1)",[P]); await deny("select hide_provider_service_location()");
await db.exec("reset role");
await assert.rejects(()=>db.query("insert into auth.users values($1,'new@test.local',$2::jsonb)",[C,JSON.stringify({role:"provider",full_name:"New",phone:"03000000006",city:"Lahore",province:"Punjab",district:"Lahore",nearest_landmark:"X",category:"Not-a-Service"})]));
console.log("PASS: stale/hidden GPS excluded; city fallback available; invalid signup and unauthorized calls rejected");
await db.close();
