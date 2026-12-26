import assert from "node:assert/strict";
import {test} from "node:test";
import {allowedPushEndpoint,parsePushSubscription,pushPayload,deliveryOutcome} from "../src/lib/push/validation.ts";
import webpush from "web-push";

test("push URLs accept only known TLS push hosts, no credentials, ports, or lookalikes",()=>{
 assert.equal(allowedPushEndpoint("https://fcm.googleapis.com/fcm/send/test"),true);
 assert.equal(allowedPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/test"),true);
 assert.equal(allowedPushEndpoint("https://web.push.apple.com/QWERTY"),true);
 for(const url of ["http://fcm.googleapis.com/test","https://localhost/test","https://127.0.0.1/test","https://169.254.169.254/test","https://fcm.googleapis.com.evil.test/test","https://fcm.googleapis.com@evil.test/test","https://fcm.googleapis.com:444/test","https://fcm.googleapis.com/test#fragment"])assert.equal(allowedPushEndpoint(url),false,url);
});
test("valid browser subscription key format and locale normalization",()=>{
 const keys=webpush.generateVAPIDKeys();
 const auth=Buffer.alloc(16,1).toString("base64url");
 const endpoint="https://fcm.googleapis.com/fcm/send/test";
 assert.deepEqual(parsePushSubscription({endpoint,keys:{p256dh:keys.publicKey,auth},language:"ur"}),{endpoint,p256dh:keys.publicKey,auth,language:"ur"});
 assert.equal(parsePushSubscription({endpoint,keys:{p256dh:keys.publicKey,auth:"invalid"}}),null);
});
test("lock-screen payload is generic and same-origin; no customer identity or payment information",()=>{
 const p=JSON.parse(pushPayload("11111111-1111-1111-1111-111111111111","ur"));
 assert.equal(p.url,"/dashboard#bookings");
 assert.equal(p.title,"ProLocal");
 assert.equal(p.body,"آپ کے اکاؤنٹ میں نئی اطلاع ہے۔");
 assert.equal(p.tag,"prolocal-11111111-1111-1111-1111-111111111111");
});
test("gone/expired subscriptions removed, invalid dropped, transient retries",()=>{
 assert.equal(deliveryOutcome({statusCode:404}),"expired");assert.equal(deliveryOutcome({statusCode:410}),"expired");
 assert.equal(deliveryOutcome({statusCode:400}),"dropped");assert.equal(deliveryOutcome({statusCode:413}),"dropped");
 assert.equal(deliveryOutcome({statusCode:429}),"retry");assert.equal(deliveryOutcome({statusCode:503}),"retry");assert.equal(deliveryOutcome(new Error()),"retry");
});

test("denied notification permission never registers a worker or creates a subscription",async()=>{
 const {checkDevicePush,enableDevicePush}=await import("../src/lib/push/client.ts");
 const oldWindow=globalThis.window,oldNotification=globalThis.Notification,oldFetch=globalThis.fetch;
 const oldNavigator=Object.getOwnPropertyDescriptor(globalThis,"navigator");
 try{
  globalThis.window={isSecureContext:true,PushManager:function(){},Notification:{}};
  globalThis.Notification={permission:"denied",requestPermission:async()=>"denied"};
  Object.defineProperty(globalThis,"navigator",{configurable:true,value:{serviceWorker:{register:()=>{throw new Error("Must not register")}}}});
  globalThis.fetch=async()=>({ok:true,json:async()=>({configured:true,publicKey:"fixture"})});
  assert.equal(await checkDevicePush("fixture","ur"),"denied");
  assert.equal(await enableDevicePush("fixture","ur"),"denied");
 }finally{
  if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
  if(oldNotification===undefined)delete globalThis.Notification;else globalThis.Notification=oldNotification;
  globalThis.fetch=oldFetch;if(oldNavigator)Object.defineProperty(globalThis,"navigator",oldNavigator);else delete globalThis.navigator;
 }
});
