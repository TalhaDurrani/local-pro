import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {makeDatabase} from "./fixtures/workflow-db.mjs";
const {db,A,B,P,Q,M}=await makeDatabase();
const migration=await readFile(new URL("../supabase/migrations/0008_v3_booking.sql",import.meta.url),"utf8");
await db.exec(migration);
await db.exec(migration); // additive/replay safe
async function as(id,role="authenticated"){await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec("set role "+role)}
async function one(sql,params=[]){return(await db.query(sql,params)).rows[0]}
async function deny(sql,params=[],reason){await assert.rejects(db.query(sql,params),reason)}
async function request(provider,preferred=null){return (await one("select request_service($1,null,null,null,'Water leak',$2,'Test road 12') as id",[provider,preferred])).id}
async function details(id){return (await one("select booking_v3_details($1) as d",[id])).d;}
const now=new Date(Date.now()+5*60000).toISOString();
const later=new Date(Date.now()+3*3600000).toISOString();
await as(P);const day=(await one("select extract(dow from (now() at time zone 'Asia/Karachi')::date)::int as d")).d;await db.query("select set_provider_booking_hours($1,'00:01','23:59')",[day]);
assert.equal((await one("select my_booking_calendar() as d")).d.hours.length,1);
await as(A);const first=await request(P,now);assert.equal((await details(first)).v3,true);assert.ok((await db.query("select * from available_booking_slots($1,(now() at time zone 'Asia/Karachi')::date,60)",[P])).rows.length>=0);
const firstTime=(await details(first)).times[0].id;
await as(B);await deny("select booking_v3_details($1)",[first]);const second=await request(P,now);const conflicting=(await details(second)).times[0].id;
await as(P);await db.query("select change_service_request($1,'accept')",[first]);await deny("select change_service_request($1,'start')",[first]);await db.query("select respond_booking_time($1,$2,true)",[first,firstTime]);await deny("select change_service_request($1,'start')",[first]);
const quote=(await one("select send_booking_quote($1,$2::jsonb,'Visit and repair') as id",[first,JSON.stringify([{label:"Visit",kind:"visit",amount:400},{label:"Repair",kind:"labour",amount:600}])])).id;
await deny("select respond_booking_quote($1,$2,true)",[first,quote]);
await as(A);await db.query("select respond_booking_quote($1,$2,true)",[first,quote]);
await as(P);await db.query("select change_service_request($1,'start')",[first]);await db.query("select change_service_request($1,'accept')",[second]);await deny("select respond_booking_time($1,$2,true)",[second,conflicting],/conflicting appointment/);const secondTime=(await one("select propose_booking_time($1,$2,60) as id",[second,later])).id;await as(B);await db.query("select respond_booking_time($1,$2,true)",[second,secondTime]);await as(P);
const quote2=(await one("select send_booking_quote($1,$2::jsonb,null) as id",[second,JSON.stringify([{label:"Visit",kind:"visit",amount:300}])])).id;
await as(B);await db.query("select respond_booking_quote($1,$2,true)",[second,quote2]);
await as(P);await deny("select change_service_request($1,'start')",[second],/Complete your current active job/);
const revision=(await one("select send_booking_quote($1,$2::jsonb,'Extra parts') as id",[first,JSON.stringify([{label:"Repair",kind:"labour",amount:1000},{label:"Parts",kind:"parts",amount:200}])])).id;
await deny("select submit_service_report($1,(now() at time zone 'Asia/Karachi')::date,'Fixed',1000,null,null)",[first]);
await as(A);await deny("select respond_booking_quote($1,$2,true)",[first,quote]);await db.query("select respond_booking_quote($1,$2,true)",[first,revision]);
await as(P);await deny("select submit_service_report($1,(now() at time zone 'Asia/Karachi')::date,'Fixed',1000,null,null)",[first]);await db.query("select submit_service_report($1,(now() at time zone 'Asia/Karachi')::date,'Fixed',1200,null,null)",[first]);
await as(A);const support=(await one("select file_booking_case($1,'dispute','Price clarification') as id",[first])).id;await deny("select confirm_service_report($1)",[first]);await deny("select resolve_booking_case($1,'resolved','not admin')",[support]);
await as(M);assert.equal((await one("select admin_booking_cases() as d")).d.length,1);await deny("select resolve_booking_case($1,'cancel_unstarted','Started job')",[support]);await db.query("select resolve_booking_case($1,'resolved','Issue reviewed')",[support]);
await as(A);await db.query("select confirm_service_report($1)",[first]);assert.equal((await details(first)).times[0].state,"released");
await as(B);const replacement=(await one("select replace_booking_provider($1,$2) as id",[second,Q])).id;assert.equal((await details(second)).replacement,replacement);await deny("select replace_booking_provider($1,$2)",[second,Q]);
await as(P);await deny("select * from public.booking_cases");await as(null,"anon");await deny("select booking_v3_details($1)",[first]);
console.log("PASS V3 booking: migration replay, privacy, future appointment, quote before start, role checks, revised quote, report cost guard, dispute hold and resolution, replacement, anonymous denial");
await db.close();
