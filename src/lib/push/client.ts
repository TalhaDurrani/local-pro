"use client";
const OWNER="prolocal.push.owner";
export type PushState="checking"|"unsupported"|"unconfigured"|"denied"|"off"|"enabled"|"error";
function supported() {
  return typeof window!=="undefined" && window.isSecureContext && "serviceWorker" in navigator &&
    "PushManager" in window && "Notification" in window;
}
function vapidKey(value:string):ArrayBuffer {
  const binary=window.atob((value+"=".repeat((4-value.length%4)%4)).replace(/-/g,"+").replace(/_/g,"/"));
  return Uint8Array.from(binary,c=>c.charCodeAt(0)).buffer;
}
async function config(){
  const response=await fetch("/api/push/subscription",{cache:"no-store",signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new Error("Push configuration unavailable");
  return await response.json() as {configured:boolean;publicKey:string|null};
}
async function registration() {
  // Installing the worker is not a request for notification permission.
  const r=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
  return r.active?r:await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error("Worker not ready")),10000))]);
}
async function registerOnServer(sub:PushSubscription,owner:string,lang:string){
  const response=await fetch("/api/push/subscription",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...sub.toJSON(),language:lang}),signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw new Error("Registration failed");
  localStorage.setItem(OWNER,owner);
}
export async function checkDevicePush(owner:string,lang:string):Promise<PushState>{
  if(!supported())return "unsupported";
  try{
    const cfg=await config();
    if(!cfg.configured||!cfg.publicKey)return "unconfigured";
    if(Notification.permission==="denied")return "denied";
    const reg=await registration();
    const existing=await reg.pushManager.getSubscription();
    if(!existing||Notification.permission!=="granted"||localStorage.getItem(OWNER)!==owner)return "off";
    await registerOnServer(existing,owner,lang);
    return "enabled";
  }catch{return "error";}
}
export async function enableDevicePush(owner:string,lang:string):Promise<PushState>{
  if(!supported())return "unsupported";
  let created:PushSubscription|null=null;
  try{
    // Called only from a clear, explicit enable-button gesture; first await is the browser permission.
    const permission=await Notification.requestPermission();
    if(permission==="denied")return "denied";
    if(permission!=="granted")return "off";
    const cfg=await config();
    if(!cfg.configured||!cfg.publicKey)return "unconfigured";
    const reg=await registration();
    let sub=await reg.pushManager.getSubscription();
    if(sub&&localStorage.getItem(OWNER)!==owner){
      // A different account used this browser. Unsubscribe first so the old account cannot
      // keep receiving alerts on this device. Its endpoint will be purged on expiry.
      await sub.unsubscribe();sub=null;
    }
    if(!sub){sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:vapidKey(cfg.publicKey)});created=sub;}
    await registerOnServer(sub,owner,lang);
    return "enabled";
  }catch{
    if(created)await created.unsubscribe().catch(()=>false);
    return "error";
  }
}
export async function disableDevicePush():Promise<boolean>{
  if(!supported())return true;
  localStorage.removeItem(OWNER);
  try{
    const reg=await navigator.serviceWorker.getRegistration("/");
    const sub=await reg?.pushManager.getSubscription();
    if(!sub)return true;
    // Revoke locally even when server is offline; old endpoints expire and dispatch cleanup removes them.
    const revoked=await sub.unsubscribe();
    const deleted=await fetch("/api/push/subscription",{method:"DELETE",headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint:sub.endpoint}),signal:AbortSignal.timeout(5000)}).then(r=>r.ok).catch(()=>false);
    return revoked&&deleted;
  }catch{return false;}
}
