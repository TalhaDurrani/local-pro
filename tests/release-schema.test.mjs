import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyReleaseSchema } from "../scripts/verify-release-schema.mjs";
const env = { NEXT_PUBLIC_SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture-server-key" };
function fake(failing = "") {
  const calls = [];
  return { calls, create: () => ({ from(table) { return { select(columns, options) {
    assert.equal(options.head, true);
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
  await assert.rejects(verifyReleaseSchema(env, client.create), /payment_reconciliations/);
});
test("missing or publishable server key stops deployment", async () => {
  await assert.rejects(verifyReleaseSchema({}, fake().create), /server-only/);
  await assert.rejects(verifyReleaseSchema({...env,SUPABASE_SERVICE_ROLE_KEY:"sb_publishable_bad"}, fake().create), /server-only/);
});
