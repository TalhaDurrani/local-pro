import assert from "node:assert/strict";
import {test} from "node:test";
import {readAuthCapabilities} from "../src/lib/auth-capabilities.ts";

test("authentication capabilities fail closed and never claim an unverified configuration",async()=>{
 const originalFetch=globalThis.fetch;
 const originalUrl=process.env.NEXT_PUBLIC_SUPABASE_URL;
 const originalKey=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
 process.env.NEXT_PUBLIC_SUPABASE_URL="https://fixture.invalid";
 process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="fixture-key";
 try {
  const response=value=>async()=>new Response(JSON.stringify(value),{status:200});
  globalThis.fetch=response({external:{email:true,phone:false},mailer_autoconfirm:true});
  assert.deepEqual(await readAuthCapabilities(),{available:true,phoneVerification:false,emailConfirmation:false});
  globalThis.fetch=response({external:{email:true,phone:true},mailer_autoconfirm:false,phone_autoconfirm:false});
  assert.deepEqual(await readAuthCapabilities(),{available:true,phoneVerification:true,emailConfirmation:true});
  globalThis.fetch=response({external:{phone:true},phone_autoconfirm:true});
  assert.equal((await readAuthCapabilities()).phoneVerification,false);
  globalThis.fetch=async()=>{throw Error("private-provider-error")};
  assert.deepEqual(await readAuthCapabilities(),{available:false,phoneVerification:false,emailConfirmation:false});
 } finally {
  globalThis.fetch=originalFetch;
  if(originalUrl===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_URL;else process.env.NEXT_PUBLIC_SUPABASE_URL=originalUrl;
  if(originalKey===undefined)delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;else process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=originalKey;
 }
});
