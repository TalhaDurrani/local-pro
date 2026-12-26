import {makeDatabase} from "./fixtures/workflow-db.mjs";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const {db}=await makeDatabase();
await db.exec(`create schema if not exists storage;
create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,metadata jsonb,unique(bucket_id,name));
alter table storage.objects enable row level security; grant usage on schema storage to anon,authenticated,service_role; grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;`);
const file=process.argv[2];if(!file)throw Error("Pass path to combined migration");
await db.exec(await readFile(file,"utf8"));
const required=["booking_cases","service_request_media","web_push_subscriptions","web_push_deliveries","home_family_invites","home_family_members","service_phone_verifications","service_payment_orders","service_payment_events","service_payment_cases"];
for(const name of required){
 const yes=await db.query("select to_regclass($1) is not null as present",["public."+name]);assert(yes.rows[0].present,name);
 await db.exec("set role service_role");await db.query("select * from public."+name+" limit 0");await db.exec("reset role");
}
assert.equal((await db.query("select public from storage.buckets where id='service-request-media'")).rows[0].public,false);
const r=await db.query("select count(*)::int n from public.profiles");assert.equal(r.rows[0].n,5);
console.log("PASS: combined 0008-0014 atomic migration, 10 new tables, service roles, private media bucket, retained baseline profiles");
await db.close();
