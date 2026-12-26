import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { makeDatabase } from "./fixtures/workflow-db.mjs";
const {db,A,P}=await makeDatabase({v3:true});
try {
 await db.exec(await readFile(new URL("../supabase/migrations/20261226145508_least_privilege_runtime.sql",import.meta.url),"utf8"));
 const exposed=await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and p.prorettype='trigger'::regtype
   and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE'))`);
 assert.deepEqual(exposed.rows,[]);
 assert.equal((await db.query("select has_function_privilege('anon','public.recompute_provider_rating(uuid)','EXECUTE') as allowed")).rows[0].allowed,false);
 assert.equal((await db.query("select has_function_privilege('authenticated','public.is_superadmin()','EXECUTE') as allowed")).rows[0].allowed,true);
 for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_schema_privilege($1,'public','CREATE') as allowed",[role])).rows[0].allowed,false);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[A]);
 await db.exec("set role authenticated");
 // Signup/profile and booking trigger functions must continue to execute through
 // their normal entry points after direct EXECUTE grants are removed.
 const request=await db.query("select request_service($1,null,null,null,'Privilege test',null,'Fixture address') as id",[P]);
 assert.ok(request.rows[0].id);
 assert.equal((await db.query("select count(*)::int as n from my_service_requests()")).rows[0].n,1);
 await assert.rejects(db.query("select platform_readiness_checks()"),/permission denied/);
 await db.exec("reset role; set role service_role");
 const readiness=(await db.query("select platform_readiness_checks() as checks")).rows[0].checks;
 assert.equal(readiness.public_schema_locked,true);
 assert.equal(readiness.trigger_helpers_locked,true);
 assert.equal(readiness.map_reference_read_only,null);
 console.log("PASS: trigger helpers are not client RPCs, policy helpers remain usable, schema CREATE denied, normal booking triggers continue working, migration replays");
}finally{await db.close()}
