import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyReleaseSchema } from "../scripts/verify-release-schema.mjs";
import { createClient } from "@supabase/supabase-js";
const env = { NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture-server-key" };
function fake(failing = "") {
  const calls = [];
  return { calls, create: () => ({ from(table) { return { select(columns, options) {
    assert.equal(options, undefined);
    assert.ok(columns.includes(","));
    return { async limit(n) { assert.equal(n, 0); calls.push(table); return {error: table === failing ? {code:"PGRST"} : null}; }};
  } }; } }) };
}
test("checks all required tables without requesting rows", async () => {
  const client = fake(); await verifyReleaseSchema(env, client.create);
  assert.equal(client.calls.length, 19);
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
