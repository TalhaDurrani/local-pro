import {test} from "node:test";
import assert from "node:assert/strict";
import {isSameOriginMutation,publicRequestOrigin} from "../src/lib/request-origin.ts";
const req=(url,host,origin)=>new Request(url,{headers:{host,origin}});
test("standalone internal URL may use localhost while routed request host is loopback",()=>{assert.ok(isSameOriginMutation(req("http://localhost:9002/api","127.0.0.1:9002","http://127.0.0.1:9002")))});
test("public HTTPS host remains canonical behind an internal HTTP proxy",()=>{const r=req("http://localhost/api","local-pro-five.vercel.app","https://local-pro-five.vercel.app");assert.ok(isSameOriginMutation(r));assert.equal(publicRequestOrigin(r),"https://local-pro-five.vercel.app")});
test("cross-origin, malformed host and insecure public mutations are denied",()=>{assert.ok(!isSameOriginMutation(req("http://localhost/api","local-pro-five.vercel.app","https://evil.example")));assert.ok(!isSameOriginMutation(req("http://localhost/api","local-pro-five.vercel.app","http://local-pro-five.vercel.app")));assert.equal(publicRequestOrigin(req("http://localhost/api","evil.example/path","https://evil.example")),null)});
