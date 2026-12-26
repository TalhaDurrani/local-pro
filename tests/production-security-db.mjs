import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { makeDatabase } from "./fixtures/workflow-db.mjs";

const { db, A, B, P, M } = await makeDatabase({ v3: true, hardening: false });
const migration = await readFile(new URL("../supabase/migrations/20261226143800_production_security_boundary.sql", import.meta.url), "utf8");
const as = async (id, role = "authenticated") => {
  await db.exec("reset role");
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? ""]);
  await db.exec(`set role ${role}`);
};
const one = async (sql, values = []) => (await db.query(sql, values)).rows[0];
try {
  // Reproduce the historical live policy, which the original fixtures omitted.
  await db.exec(`
    create function public.is_request_counterparty(p_target_id uuid) returns boolean
    language sql stable security definer set search_path=public as $$
      select exists(select 1 from public.service_requests r
        where (r.provider_id=auth.uid() and r.seeker_id=p_target_id)
           or (r.seeker_id=auth.uid() and r.provider_id=p_target_id))
    $$;
    create policy profiles_select_scoped on public.profiles for select to authenticated
      using(id=auth.uid() or public.is_superadmin() or public.is_request_counterparty(id));
  `);
  await as(A);
  const request = (await one("select request_service($1,null,null,null,'Test leak',null,'Private address') as id", [P])).id;
  await as(P);
  assert.equal((await one("select count(*)::int as n from profiles where id=$1", [A])).n, 1, "legacy policy reproduces the live exposure");

  await db.exec("reset role");
  await db.exec(migration);
  await db.exec(migration);
  await as(P);
  for (const status of ["pending", "accepted", "completed"]) {
    await db.exec("reset role");
    // Status changes are fixture setup, never live mutations.
    await db.query("update service_requests set status=$1 where id=$2", [status, request]);
    await as(P);
    assert.equal((await one("select count(*)::int as n from profiles where id=$1", [A])).n, 0, `${status}: direct customer profile stays private`);
    assert.equal((await one("select count(*)::int as n from profiles where id=$1", [P])).n, 1, "own profile remains accessible");
    const projection = await one("select seeker from my_service_requests() where id=$1", [request]);
    assert.equal(projection.seeker.phone, status === "pending" ? null : "03000000001", "approved contact projection keeps working");
  }
  await db.exec("reset role");
  await db.exec("create policy unexpected_legacy_read on public.profiles for select to authenticated using(true)");
  await as(P);
  assert.equal((await one("select count(*)::int as n from profiles")).n, 1, "restrictive boundary survives an additional permissive policy");
  await as(B);
  assert.equal((await one("select count(*)::int as n from profiles")).n, 1, "unrelated customer sees only own profile");
  await as(M);
  assert.equal((await one("select count(*)::int as n from profiles")).n, 5, "admin oversight still works");
  await assert.rejects(db.query("select release_security_checks()"), /permission denied/);
  await as("", "anon");
  await assert.rejects(db.query("select * from profiles"), /permission denied/);
  await assert.rejects(db.query("select release_security_checks()"), /permission denied/);
  await as("", "service_role");
  const checks = (await one("select release_security_checks() as checks")).checks;
  assert.equal(checks.contract_version, 1);
  for (const [key, value] of Object.entries(checks)) if (key !== "contract_version") assert.equal(value, true, key);
  await db.exec("reset role");
  await db.exec("alter policy profiles_private_boundary on public.profiles using(true)");
  await as("", "service_role");
  assert.equal((await one("select release_security_checks() as checks")).checks.profiles_private_boundary, false, "contract detects a weakened policy");
  console.log("PASS: reproduced live legacy leak; migration replay; pending/accepted/completed direct privacy; approved contact projection; hostile permissive policy; admin/self isolation; server-only contract and policy-drift detection");
} finally { await db.close(); }
