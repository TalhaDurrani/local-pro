import assert from "node:assert/strict";
import {test} from "node:test";
import {normalizePakistanMobile,pakistanMobileE164,postAuthPath,authCallbackUrl} from "../src/lib/auth-flow.ts";
test("canonical Pakistan phone validation",()=>{
 assert.equal(normalizePakistanMobile("+92 (300) 1234567"),"03001234567");
 assert.equal(pakistanMobileE164("03001234567"),"+923001234567");
 assert.equal(normalizePakistanMobile("x03001234567"),null);
 assert.equal(normalizePakistanMobile("1"),null);
 assert.equal(normalizePakistanMobile("02123456789"),null);
});
test("safe callback and category continuation",()=>{
 assert.equal(postAuthPath("https://evil.example","Plumber"),"/dashboard?category=Plumber#services");
 assert.equal(postAuthPath("//evil.example","x"),"/dashboard");
 assert.equal(postAuthPath("/dashboard","AC Technician"),"/dashboard?category=AC%20Technician#services");
 const callback=new URL(authCallbackUrl("https://local-pro-five.vercel.app","signup","/dashboard","Electrician"));
 assert.equal(callback.origin,"https://local-pro-five.vercel.app");
 assert.equal(callback.pathname,"/auth/callback");
 assert.equal(callback.searchParams.get("category"),"Electrician");
 assert.equal(new URL(authCallbackUrl(callback.origin,"recovery","https://evil.example","Plumber")).searchParams.has("next"),false);
});
