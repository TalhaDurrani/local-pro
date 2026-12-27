/** Local-only Supabase-compatible fixture. Runs migration and real RLS/RPCs in PGlite.
 * Never use real credentials or connect this to a deployed app.
 */
import {createServer} from "node:http";
import {makeDatabase} from "./workflow-db.mjs";
import {readFile} from "node:fs/promises";
const {db,A,B,P,Q,M}=await makeDatabase({v3:true});
const ids=new Set([A,B,P,Q,M]);
await db.query("update provider_details set is_verified=true where provider_id=$1",[P]);
await db.exec("grant all on all tables in schema public to service_role");
// Local synthetic webhook test only. Never enabled for ordinary browser scenarios.
if(process.env.TEST_WHATSAPP_SIGNUP_GATE==="1"){
 await db.exec("create role supabase_auth_admin");
 await db.exec(await readFile(new URL("../../supabase/migrations/20261227173000_whatsapp_signup_verification.sql",import.meta.url),"utf8"));
 await db.exec("update whatsapp_signup_settings set required=true,waba_id='123',business_phone_id='456'");
}
await db.query("insert into transactions(sender_id,receiver_id,amount,transaction_type,status) values($1,$2,1200,'service','pending')",[A,P]); // fixture seed; admin RPC tested separately
await db.query("insert into notifications(user_id,kind,title,body) select $1,'fixture','Earlier fixture update','Synthetic notice' from generate_series(1,25)",[A]);
const authUsers=new Map([[A,"a"],[B,"b"],[P,"p"],[Q,"q"],[M,"m"]].map(([id,n])=>[id,{id,aud:"authenticated",role:"authenticated",email:n+"@test.local",app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-25T00:00:00Z"}]));
const RPC={
 release_security_checks:[],platform_readiness_checks:[],
 whatsapp_signup_gate_status:["p_waba_id","p_business_phone_id"],issue_whatsapp_signup_challenge:["p_phone","p_email","p_role","p_challenge_digest","p_capability_digest","p_waba_id","p_business_phone_id"],
 consume_whatsapp_contact_challenge:["p_digest","p_sender_phone","p_waba_id","p_business_phone_id","p_event_digest","p_sent_at"],
 whatsapp_signup_challenge_status:["p_capability_digest","p_waba_id","p_business_phone_id"],
 my_service_requests:[],search_service_providers:["p_city","p_category","p_query","p_lat","p_lng","p_online_only","p_verified_only","p_sort"],
 get_public_provider:["p_provider_id"],set_provider_service_location:["p_lat","p_lng"],
 request_service:["p_provider_id","p_equipment_id","p_lat","p_lng","p_problem_description","p_preferred_at","p_service_address"],
 change_service_request:["p_request_id","p_action"],submit_service_report:["p_request_id","p_service_date","p_work_description","p_cost_pkr","p_warranty_until","p_next_service_date"],
 request_report_revision:["p_request_id","p_reason"],confirm_service_report:["p_request_id"],
 record_home_service:["p_equipment_id","p_request_id","p_service_date","p_description","p_cost_pkr","p_warranty_until","p_next_service_date"],
 set_provider_verification:["p_provider_id","p_verified"],review_payment_transaction:["p_transaction_id","p_decision","p_evidence_reference","p_note"],
 booking_v3_details:["p_request_id"],my_booking_calendar:[],set_provider_booking_hours:["p_day","p_start","p_end"],available_booking_slots:["p_provider_id","p_date","p_minutes"],propose_booking_time:["p_request_id","p_start","p_minutes"],respond_booking_time:["p_request_id","p_proposal_id","p_accept"],send_booking_quote:["p_request_id","p_items","p_note"],respond_booking_quote:["p_request_id","p_quote_id","p_accept"],file_booking_case:["p_request_id","p_kind","p_note"],resolve_booking_case:["p_case_id","p_decision","p_note"],admin_booking_cases:["p_state","p_offset"],replacement_booking_candidates:["p_request_id"],replace_booking_provider:["p_request_id","p_provider_id"],
 set_provider_service_options:["p_primary","p_secondary","p_radius_km"],hide_provider_service_location:[],
 request_service_with_draft:["p_draft_id","p_provider_id","p_equipment_id","p_lat","p_lng","p_problem_description","p_preferred_at","p_service_address","p_attachments"],
 my_home_family_sharing:[],shared_home_maintenance:["p_owner_id"],update_shared_home_reminder:["p_owner_id","p_equipment_id","p_next_service_date"],create_home_family_invite:["p_label","p_access_level","p_consent"],request_home_family_access:["p_code","p_consent"],revoke_home_family_invite:["p_invite_id"],decide_home_family_access:["p_member_id","p_approve"],leave_shared_home:["p_owner_id"],
 get_my_phone_verification:[],deactivate_service_account:["p_actor","p_target"],update_service_admin_profile:["p_actor","p_target","p_ban","p_subscription","p_set_subscription"],record_service_phone_verification:["p_actor","p_phone"],
 begin_cash_payment:["p_request_id"],record_cash_payment_action:["p_payment_id","p_action"],my_service_payments:[],open_service_payment_case:["p_payment_id","p_kind","p_reason"],admin_service_payment_orders:["p_offset"],admin_service_payment_queue:[],review_service_payment_case:["p_case_id","p_status","p_note"]
};
const tableColumns={
 profiles:["full_name","phone","city","province","district","nearest_landmark"],
 homes:["owner_id","name"],home_equipment:["owner_id","name","category","brand_model","purchase_date","warranty_until","next_service_date","archived"],
 home_service_records:[],home_equipment_requests:[],provider_details:["category","is_online"],
 notifications:["read_at"],transactions:[],payment_reconciliations:[],audit_log:[],reviews:["request_id","provider_id","user_id","rating","comment"],service_requests:[],service_request_media:[]
};
let queue=Promise.resolve();
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,"http://127.0.0.1");let raw="";for await(const part of req)raw+=part;
 const send=(value,status=200,total=null)=>{res.writeHead(status,{"Content-Type":"application/json","Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type,x-client-info,prefer,range,content-range,accept-profile,content-profile,x-supabase-api-version,x-upsert","Access-Control-Allow-Methods":"GET,POST,PATCH,DELETE,OPTIONS","Access-Control-Expose-Headers":"Content-Range",...(total!==null?{"Content-Range":"0-"+Math.max(0,total-1)+"/"+total}:{})});res.end(status===204||req.method==="HEAD"?"":JSON.stringify(value));};
 if(req.method==="OPTIONS")return send({});
 if(url.pathname==="/auth/v1/settings")return send({external:{email:true,phone:false},mailer_autoconfirm:true,phone_autoconfirm:false});
 let roleId="";try{const token=req.headers.authorization?.split(" ")[1]||"";roleId=JSON.parse(Buffer.from(token.split(".")[1]||"","base64url").toString()).sub||"";}catch{}
 const privileged=req.headers.apikey==="fixture_admin_key";
 if(privileged&&url.pathname==="/auth/v1/admin/users")return send({users:[...authUsers.values()]});
 if(url.pathname==="/auth/v1/user")return ids.has(roleId)?send(authUsers.get(roleId)):send({message:"Session missing"},401);
 if(url.pathname==="/auth/v1/logout")return send({},204);
 if(!ids.has(roleId)&&!privileged)return send({message:"Unauthorized"},401);
 const body=raw?JSON.parse(raw):{};
 queue=queue.then(async()=>{
 try{
 await db.exec("reset role");await db.query("select set_config('request.jwt.claim.sub',$1,false)",[roleId]);await db.exec(privileged?"set role service_role":"set role authenticated");
 if(url.pathname.startsWith("/rest/v1/rpc/")){
  const name=url.pathname.split("/").pop();const fields=RPC[name];if(!fields)throw Error("Unknown fixture RPC: "+name);
  const values=fields.map(k=>["p_items","p_attachments"].includes(k)&&body[k]!=null?JSON.stringify(body[k]):body[k]??null);const args=fields.map((_,i)=>"$"+(i+1)).join(",");
  const tableResult=["my_service_requests","search_service_providers","available_booking_slots","replacement_booking_candidates"].includes(name);
  const result=await db.query(tableResult?`select * from ${name}(${args})`:`select ${name}(${args}) as value`,values);
  return send(tableResult?result.rows:result.rows[0]?.value??null);
 }
 const name=url.pathname.split("/").pop();if(!Object.hasOwn(tableColumns,name))throw Error("Unknown fixture table: "+name);
 const clauses=[];const values=[];
 for(const k of ["id","owner_id","provider_id","user_id","archived","seeker_id","role","status","is_verified","transaction_id","request_id","read_at"]){
  const val=url.searchParams.get(k);if(!val)continue;
  if(k==="read_at"&&val==="is.null")clauses.push("read_at is null");
  else if(val.startsWith("eq.")){values.push(["archived","is_verified"].includes(k)?val.slice(3)==="true":val.slice(3));clauses.push(`${k}=$${values.length}`)}
  else if(val.startsWith("in.(")&&["id","status","provider_id","transaction_id"].includes(k)){const list=val.slice(4,-1).split(",").filter(Boolean);if(list.length){clauses.push(`${k} in (${list.map(v=>{values.push(v);return "$"+values.length}).join(",")})`);}}
 }
 const where=clauses.length?" where "+clauses.join(" and "):"";
 if(req.method==="GET"||req.method==="HEAD"){
  if(name==="home_equipment_requests"){const result=await db.query(`select l.request_id,l.equipment_id,jsonb_build_object('id',r.id,'status',r.status,'created_at',r.created_at,'provider_id',r.provider_id) as request from home_equipment_requests l join service_requests r on r.id=l.request_id${where.replace("owner_id","l.owner_id")}`,values);return send(result.rows);}
  const select=name==="service_requests"?"id,seeker_id,provider_id,status,created_at,started_at,updated_at,preferred_at":"*";
  const offset=Math.max(0,Math.min(10000,Number(url.searchParams.get("offset"))||0));
  const requestedLimit=url.searchParams.has("limit")?Number(url.searchParams.get("limit")):100;
  const limit=Number.isFinite(requestedLimit)?Math.max(0,Math.min(1000,requestedLimit)):100;
  const result=await db.query(`select ${select} from ${name}${where} limit ${limit} offset ${offset}`,values);
  const total=(await db.query(`select count(${name==="service_requests"?"id":"*"})::int as n from ${name}${where}`,values)).rows[0].n;
  return send(result.rows,200,total);
 }
 const keys=Object.keys(body);
 if(!keys.length||keys.some(k=>!tableColumns[name].includes(k)))throw Error("Unsupported fixture columns");
 if(req.method==="POST"){await db.query(`insert into ${name}(${keys.join(",")}) values (${keys.map((_,i)=>"$"+(i+1)).join(",")})`,keys.map(k=>body[k]));return send(null,201);}
 if(req.method==="PATCH"){
  const assign=keys.map(k=>{values.push(body[k]);return k+"=$"+values.length}).join(",");
  await db.query(`update ${name} set ${assign}${where}`,values);return send(null,204);
 }
 throw Error("Unsupported fixture method");
 }catch(e){console.error("FIXTURE ERROR",req.method,url.pathname,e.message,body);send({message:e.message,code:e.code||"400"},400)}
 finally{await db.exec("reset role")}
 }).catch(e=>{console.error(e);if(!res.headersSent)send({message:"Fixture failure"},500);});
});
server.listen(54321,"127.0.0.1",()=>console.log("Database-backed test fixture listening"));
