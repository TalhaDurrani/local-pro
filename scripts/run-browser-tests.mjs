import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

// Always override production .env values. These tests must use loopback fixtures.
const env={...process.env,
 NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321",
 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"sb_publishable_test_only",
 SUPABASE_SERVICE_ROLE_KEY:"fixture_admin_key",
 PROLOCAL_SCHEMA_READY:"0014",NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
 WEB_PUSH_PUBLIC_KEY:"",WEB_PUSH_PRIVATE_KEY:"",WEB_PUSH_SUBJECT:"",CRON_SECRET:"",
 WHATSAPP_VERIFICATION_ENABLED:"false",TEST_WHATSAPP_SIGNUP_GATE:"0",
};
delete env.VERCEL;delete env.VERCEL_ENV;
const children=new Set();
function start(args){
 const child=spawn(process.execPath,args,{stdio:"inherit",env,windowsHide:true});
 children.add(child);child.once("exit",()=>children.delete(child));
 return child;
}
async function run(args){
 const child=start(args);const [code]=await once(child,"exit");
 if(code!==0)throw Error(`Browser test command failed: ${args.join(" ")} (${code})`);
}
async function stop(child){
 if(!child||child.exitCode!==null)return;
 const stopped=once(child,"exit");
 if(process.platform==="win32")spawnSync("taskkill",["/PID",String(child.pid),"/T","/F"],{stdio:"ignore",windowsHide:true});
 else child.kill("SIGTERM");
 await stopped;
}
async function waitFor(url,child){
 const end=Date.now()+90000;
 while(Date.now()<end){
  if(child.exitCode!==null)throw Error(`Fixture process exited before ${url} became ready`);
  try{const response=await fetch(url,{signal:AbortSignal.timeout(1500)});if(response.status<500)return;}catch{}
  await delay(300);
 }
 throw Error(`Timed out waiting for ${url}`);
}
// Do not attach test users to an unrelated server already using these ports.
for(const port of [9002,54321]){
 try{await fetch(`http://127.0.0.1:${port}`,{signal:AbortSignal.timeout(1000)});throw Error(`Port ${port} is already in use; stop that local server before running browser tests.`);}catch(error){if(error.message.includes("already in use"))throw error;}
}
try{
 let fixture=start(["tests/fixtures/mock-supabase.mjs"]);
 await waitFor("http://127.0.0.1:54321/auth/v1/settings",fixture);
 await run(["node_modules/next/dist/bin/next","build"]);
 const app=start(["node_modules/next/dist/bin/next","start","--port","9002","--hostname","127.0.0.1"]);
 await waitFor("http://127.0.0.1:9002",app);
 await run(["tests/two-sided-workflow-browser.mjs"]);
 await stop(fixture);
 fixture=start(["tests/fixtures/mock-supabase.mjs"]);
 await waitFor("http://127.0.0.1:54321/auth/v1/settings",fixture);
 await run(["tests/v3-family-sharing-browser.mjs"]);
 console.info("PASS: customer/provider/admin booking and family-sharing browser scenarios (isolated fixtures only).");
}finally{
 await Promise.all([...children].map(stop));
}
