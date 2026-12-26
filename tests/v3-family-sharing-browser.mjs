// Synthetic local fixture only. No actual Supabase or live app access.
import {chromium} from "playwright";
import assert from "node:assert/strict";
const base=process.env.PROLOCAL_LOCAL_TEST_URL||"http://127.0.0.1:9002";
assert.match(base,/^http:\/\/127\.0\.0\.1:[0-9]+$/);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||undefined,headless:true});
const pageErrors=[];
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
const enc=o=>Buffer.from(JSON.stringify(o)).toString("base64url");
async function signed(id,email){
 const ctx=await browser.newContext({viewport:{width:390,height:844}});
 const exp=Math.floor(Date.now()/1000)+3600;const token=enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:id,role:"authenticated",aud:"authenticated",exp})+".ZmFrZQ";
 const user={id,aud:"authenticated",role:"authenticated",email,app_metadata:{provider:"email",providers:["email"]},user_metadata:{},created_at:"2026-12-25T00:00:00Z"};
 await ctx.addCookies([{name:"sb-127-auth-token",value:"base64-"+enc({access_token:token,token_type:"bearer",expires_in:3600,expires_at:exp,refresh_token:"fixture",user}),url:base}]);
 const page=await ctx.newPage();page.on("pageerror",e=>{pageErrors.push(e.message);console.error("PAGE ERROR",e.message)});return page;
}
const wait=loc=>loc.waitFor({timeout:35000});
try{
 const owner=await signed(A,"a@test.local"),member=await signed(B,"b@test.local");
 await owner.goto(base+"/home");await wait(owner.getByText("Create your home",{exact:true}));
 await owner.getByLabel("Home name",{exact:true}).fill("Family browser QA");await owner.getByRole("button",{name:"Save home",exact:true}).click();await wait(owner.getByRole("heading",{name:"Family browser QA",exact:true}));
 await owner.getByRole("button",{name:"Add equipment",exact:true}).click();await owner.getByLabel("Equipment name",{exact:true}).fill("Test AC");await owner.getByLabel("Brand / model (optional)",{exact:true}).fill("PRIVATE-SERIAL");await owner.getByRole("button",{name:"Save equipment",exact:true}).click();await wait(owner.getByRole("heading",{name:"Test AC",exact:true}));
 await owner.getByLabel("Private label (e.g. sister)",{exact:true}).fill("Caregiver");await owner.getByRole("radio",{name:/Maintenance caretaker/}).check();await owner.getByRole("checkbox",{name:/I agree to share/}).check();await owner.getByRole("button",{name:"Generate private invitation",exact:true}).click();await wait(owner.getByLabel("Invitation code (shown once)",{exact:true}));const code=await owner.getByLabel("Invitation code (shown once)",{exact:true}).inputValue();assert.match(code,/^[0-9a-f]{64}$/);
 await member.goto(base+"/home");await wait(member.getByLabel("Invitation code",{exact:true}));
 await member.getByLabel("Invitation code",{exact:true}).fill(code);await member.getByRole("checkbox",{name:/I consent to revealing/}).check();await member.getByRole("button",{name:"Request access",exact:true}).click();await wait(member.getByText("Approval pending",{exact:true}));assert.equal(await member.getByRole("button",{name:"View maintenance",exact:true}).count(),0);
 await owner.getByRole("button",{name:"Refresh sharing",exact:true}).click();await wait(owner.getByText("Awaiting your approval",{exact:true}));await owner.getByRole("button",{name:"Approve access",exact:true}).click();await wait(owner.getByRole("button",{name:"Remove access",exact:true}));
 await member.getByRole("button",{name:"Refresh sharing",exact:true}).click();await wait(member.getByRole("button",{name:"View maintenance",exact:true}));await member.getByRole("button",{name:"View maintenance",exact:true}).click();await wait(member.getByText("Test AC",{exact:true}));assert.equal(await member.getByText("PRIVATE-SERIAL",{exact:true}).count(),0);
 await member.getByLabel("Change next reminder",{exact:true}).fill("2027-01-10");await member.getByRole("button",{name:"Save reminder",exact:true}).click();await wait(member.getByText("Maintenance reminder updated.",{exact:true}));
 await owner.getByRole("button",{name:"Remove access",exact:true}).click();await wait(owner.getByText("Access removed.",{exact:true}));
 await member.getByRole("button",{name:"Refresh sharing",exact:true}).click();await wait(member.getByText("No shared homes yet.",{exact:true}));assert.equal(await member.getByText("Test AC",{exact:true}).count(),0);
 assert.deepEqual(pageErrors,[],"Browser runtime/hydration errors must fail the release check");
 console.log("PASS: mobile browser owner invite, member consent, pending approval, caretaker maintenance update, privacy and revocation");
} finally {await browser.close();}
