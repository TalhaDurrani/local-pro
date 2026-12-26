// Isolated PostgreSQL fixture only. No live database or customer records.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareV3Release, v3Migrations } from "../scripts/prepare-v3-release.mjs";
import { verifyReleaseSchema } from "../scripts/verify-release-schema.mjs";
import { makeDatabase } from "./fixtures/workflow-db.mjs";

const sql = await prepareV3Release();
assert.equal((sql.match(/^begin;$/gim) ?? []).length, 1);
assert.equal((sql.match(/^commit;$/gim) ?? []).length, 1);
let previous = -1;
for (const name of v3Migrations) {
  const index = sql.indexOf(`-- Source: supabase/migrations/${name}`);
  assert.ok(index > previous, `${name} appears in canonical order`);
  previous = index;
}
assert.match(sql, /notify pgrst, 'reload schema';/);

const { db, A, P } = await makeDatabase();
const env = { NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture-only" };
const create = () => ({ async rpc() { return {data:(await db.query("select release_security_checks() as checks")).rows[0].checks,error:null}; }, from(table) { return { select(columns) { return { async limit(n) {
  assert.equal(n, 0);
  try {
    await db.query(`select ${columns} from public.${table} limit 0`);
    return { error: null };
  } catch (error) { return { error: { code: error.code } }; }
} }; } }; } });

try {
  await db.query("insert into service_requests(seeker_id,provider_id) values($1,$2)", [A, P]);
  const before = (await db.query("select count(*)::int as n from profiles")).rows[0].n;
  // Model Supabase's existing service-role privileges on the legacy schema.
  await db.exec("grant select on all tables in schema public to service_role");
  await db.exec("set role service_role");
  await assert.rejects(verifyReleaseSchema(env, create), /provider_details \(42703\).*booking_cases \(42P01\)/);
  await db.exec("reset role");

  // Deliberately omit Storage: a failure in migration 0010 must also undo 0008/9.
  await assert.rejects(db.exec(sql), /storage.buckets.*does not exist/);
  await db.exec("rollback");
  assert.equal((await db.query("select to_regclass('public.booking_cases') as table_name")).rows[0].table_name, null);
  assert.equal((await db.query("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='service_requests' and column_name='booking_v3'")).rows[0].n, 0);

  // Test-only Storage metadata adapter. Real Storage transport is a staging gate.
  await db.exec(`
    create schema storage;
    create table storage.buckets(id text primary key,name text not null,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),name text not null,metadata jsonb,unique(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon,authenticated,service_role;
    grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
  `);
  await db.exec(sql);
  await db.exec(await readFile(new URL("../supabase/migrations/20261226143800_production_security_boundary.sql",import.meta.url),"utf8"));
  assert.equal((await db.query("select count(*)::int as n from profiles")).rows[0].n, before);
  assert.equal((await db.query("select booking_v3 from service_requests")).rows[0].booking_v3, false);
  assert.deepEqual((await db.query("select secondary_skills,service_radius_km from provider_details where provider_id=$1", [P])).rows[0], { secondary_skills: [], service_radius_km: 50 });
  assert.equal((await db.query("select count(*)::int as n from profiles where deactivated_at is not null or deactivated_by is not null")).rows[0].n, 0);
  assert.equal((await db.query("select column_default from information_schema.columns where table_schema='public' and table_name='service_requests' and column_name='booking_v3'")).rows[0].column_default, "true");
  assert.equal((await db.query("select public from storage.buckets where id='service-request-media'")).rows[0].public, false);
  assert.equal((await db.query("select count(*)::int as n from pg_trigger where tgname='guard_v3_payment_account_closure' and not tgisinternal")).rows[0].n, 1);
  for (const [table, column] of [["profiles", "deactivated_at"], ["profiles", "deactivated_by"], ["provider_details", "secondary_skills"], ["provider_details", "service_radius_km"]]) {
    for (const role of ["anon", "authenticated"]) {
      assert.equal((await db.query("select has_column_privilege($1,$2,$3,'UPDATE') as allowed", [role, table, column])).rows[0].allowed, false);
    }
  }
  await assert.rejects(db.query("update provider_details set service_radius_km=51"), /check constraint/);
  await assert.rejects(db.query("update provider_details set secondary_skills=array['Unsupported']"), /check constraint/);
  await db.exec("set role service_role");
  await verifyReleaseSchema(env, create);
  console.log("PASS: all seven canonical migrations apply atomically; all 19 schema probes pass; records, defaults, constraints, private Storage and restricted updates verified; missing Storage rolls back the entire bundle");
} finally {
  await db.close();
}
