import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyReleaseSchema } from "../scripts/verify-release-schema.mjs";
import { createClient } from "@supabase/supabase-js";
const env = { NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture-server-key" };
const security = { contract_version: 1, profiles_rls: true, profiles_private_boundary: true, legacy_profile_access_removed: true, protected_profile_fields: true, protected_provider_fields: true, application_rls: true };
function fake(failing = "", contract = security) {
  const calls = [];
  return { calls, create: () => ({ async rpc(name) { assert.equal(name, "release_security_checks"); return { data: contract, error: null }; }, from(table) { return { select(columns, options) {
    assert.equal(options, undefined);
    assert.ok(columns.includes(","));
    return { async limit(n) { assert.equal(n, 0); calls.push(table); return {error: table === failing ? {code:"PGRST"} : null}; }};
  } }; } }) };
}
test("checks all required tables without requesting rows", async () => {
  const client = fake(); await verifyReleaseSchema(env, client.create);
  assert.equal(client.calls.length, 19);
});

test("schema alone cannot pass when the security contract is missing or weakened", async () => {
  for (const contract of [null, {}, {...security,contract_version:0}, {...security,profiles_private_boundary:false}, {...security,protected_provider_fields:undefined}]) {
    await assert.rejects(verifyReleaseSchema(env, fake("",contract).create), /database security checks failed/);
  }
});
test("missing target schema stops deployment", async () => {
  const client = fake("payment_reconciliations");
  await assert.rejects(verifyReleaseSchema(env, client.create), /payment_reconciliations \(PGRST\)/);
});

test("provider error text and credentials are never included in build errors", async () => {
  const create = () => ({ from() { return { select() { return { async limit(n) {
    assert.equal(n, 0);
    return { error: { code: "42703", message: "private-provider-response", details: env.SUPABASE_SERVICE_ROLE_KEY } };
  } }; } }; } });
  await assert.rejects(verifyReleaseSchema(env, create), error => {
    assert.match(error.message, /provider_details \(42703\)/);
    assert.match(error.message, /prepare-v3-release.mjs/);
    assert.doesNotMatch(error.message, /private-provider-response|fixture-server-key|fixture.invalid/);
    return true;
  });
});

test("real PostgREST 404 responses fail verification using zero-row GET requests", async () => {
  const requests = [];
  const create = (url, key, options) => createClient(url, key, {
    ...options,
    global: { fetch: async (input, init) => {
      const request = new URL(input);
      requests.push(request);
      assert.equal(init.method, "GET");
      assert.equal(request.searchParams.get("limit"), "0");
      return new Response(JSON.stringify({ code: "PGRST205", message: "private-provider-response" }), {
        status: 404, headers: { "Content-Type": "application/json" },
      });
    } },
  });
  await assert.rejects(verifyReleaseSchema(env, create), /booking_cases \(PGRST205\)/);
  assert.equal(requests.length, 19);
});

test("unsafe provider codes are redacted and thrown requests still block deployment", async () => {
  const create = () => ({ from(table) { return { select() { return { async limit() {
    if (table === "profiles") throw new Error("private-network-response");
    return { error: { code: "private-code-with-secrets" } };
  } }; } }; } });
  await assert.rejects(verifyReleaseSchema(env, create), error => {
    assert.match(error.message, /provider_details \(unknown\)/);
    assert.match(error.message, /profiles/);
    assert.doesNotMatch(error.message, /private-code|private-network/);
    return true;
  });
});
test("missing or publishable server key stops deployment", async () => {
  await assert.rejects(verifyReleaseSchema({}, fake().create), /server-only/);
  await assert.rejects(verifyReleaseSchema({...env,SUPABASE_SERVICE_ROLE_KEY:"sb_publishable_bad"}, fake().create), /server-only/);
});

test("preview builds cannot use the production database even when all schema checks pass", async () => {
  const client = fake();
  await assert.rejects(verifyReleaseSchema({...env,VERCEL_ENV:"preview"},client.create), /isolated staging/);
  assert.equal(client.calls.length,0);
});
