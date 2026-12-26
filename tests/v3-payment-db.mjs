import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {makeDatabase} from "./fixtures/workflow-db.mjs";
const {db,A,B,P,Q,M}=await makeDatabase();

async function as(id,role="authenticated"){await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||""]);await db.exec("set role "+role)}
async function one(sql,params=[]){return (await db.query(sql,params)).rows[0]}
async function reject(sql,params=[]){let denied=false;try{await db.query(sql,params)}catch{denied=true}assert(denied,sql)}
async function ready(customer,provider){
 await as(customer);const id=(await one("select request_service($1,null,null,null,'Test service',null,'Test location') as id",[provider])).id;
 await as(provider);for(const action of ["accept","start"])await db.query("select change_service_request($1,$2)",[id,action]);
 await db.query("select submit_service_report($1,current_date,'Confirmed test service',1200,null,null)",[id]);
 await as(customer);await db.query("select confirm_service_report($1)",[id]);return id;
}
const cashRequest=await ready(A,P);const gatewayRequest=await ready(B,Q);
await db.exec("reset role");
for(const f of ["0008_v3_booking.sql","0013_v3_auth_safety.sql","0014_v3_payment_operations.sql"])await db.exec(await readFile(new URL("../supabase/migrations/"+f,import.meta.url),"utf8"));
await as(A);const cash=(await one("select begin_cash_payment($1) as id",[cashRequest])).id;
assert.equal((await one("select begin_cash_payment($1) as id",[cashRequest])).id,cash);
await reject("select begin_cash_payment($1)",[gatewayRequest]);
await reject("select * from service_payment_orders");
await reject("select begin_verified_gateway_order($1,$2,'test')",[cashRequest,A]);
await as("", "service_role");await reject("select deactivate_service_account($1,$1)",[A]);
await as(P);await reject("select record_cash_payment_action($1,'acknowledge_received')",[cash]);
await as(B);await reject("select record_cash_payment_action($1,'report_paid')",[cash]);assert.equal((await one("select my_service_payments() as p")).p.length,0);
await as(A);await db.query("select record_cash_payment_action($1,'report_paid')",[cash]);
await as(P);await db.query("select record_cash_payment_action($1,'acknowledge_received')",[cash]);await db.query("select record_cash_payment_action($1,'acknowledge_received')",[cash]);
assert.equal((await one("select my_service_payments() as p")).p[0].status,"cash_acknowledged");
await as(A);const c=(await one("select open_service_payment_case($1,'refund_review','Refund requested for test') as id",[cash])).id;
await as(P);await reject("select review_service_payment_case($1,'resolved','No refund issued')",[c]);
await as(M);await db.query("select review_service_payment_case($1,'resolved','Review acknowledged; no funds moved')",[c]);assert.equal((await one("select admin_service_payment_queue() as q")).q[0].status,"resolved");
await as(A);assert.equal((await one("select my_service_payments() as p")).p[0].status,"cash_acknowledged");
console.log("PASS: cash only after confirmed service, both parties acknowledge, idempotent and participant scoped; support decision does not move money");
await as(B);await reject("select begin_verified_gateway_order($1,$2,'sandbox-fixture')",[gatewayRequest,B]);
await as("", "service_role");const gateway=(await one("select begin_verified_gateway_order($1,$2,'sandbox-fixture') as id",[gatewayRequest,B])).id;
await reject("select record_verified_gateway_event($1,'sandbox-fixture','evt-1','ref-1',99,'PKR','confirmed')",[gateway]);
await reject("select record_verified_gateway_event($1,'sandbox-fixture','evt-1','ref-1',1200,'USD','confirmed')",[gateway]);
await db.query("select record_verified_gateway_event($1,'sandbox-fixture','evt-1','ref-1',1200,'PKR','confirmed')",[gateway]);await db.query("select record_verified_gateway_event($1,'sandbox-fixture','evt-1','ref-1',1200,'PKR','confirmed')",[gateway]);
await reject("select record_verified_gateway_event($1,'sandbox-fixture','evt-1','ref-1',1200,'PKR','failed')",[gateway]);
await as(B);assert.equal((await one("select my_service_payments() as p")).p[0].status,"gateway_confirmed");
await reject("select record_verified_gateway_event($1,'sandbox-fixture','evt-2','ref-1',1200,'PKR','refunded')",[gateway]);
await as("", "service_role");await db.query("select record_verified_gateway_event($1,'sandbox-fixture','evt-2','ref-1',1200,'PKR','refunded')",[gateway]);
await as(B);assert.equal((await one("select my_service_payments() as p")).p[0].status,"gateway_refunded");
await db.exec("reset role");assert.equal((await one("select count(*)::int n from transactions")).n,0);assert.equal((await one("select count(*)::int n from service_payment_events where provider_event_id='evt-1'")).n,1);
console.log("PASS: service-role-only sandbox gateway primitives match amount/currency/provider, reject duplicate conflicts, apply full refund state only for a trusted event; existing transactions untouched");
await db.close();
