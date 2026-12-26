"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CalendarClock, Copy, Home, LockKeyhole, RefreshCw, ShieldCheck, Users } from "lucide-react";
import { useAppContext } from "@/context/AppContext";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Access = "viewer" | "caretaker";
type Invite = {id:string;label:string;access_level:Access;expires_at:string};
type Member = {member_id:string;display_name:string;label:string;state:"pending"|"active";access_level:Access;available:boolean};
type Shared = {owner_id:string;name:string|null;state:"pending"|"active";access_level:Access;available:boolean};
type Sharing = {invites:Invite[];members:Member[];shared_homes:Shared[]};
type SharedEquipment = {id:string;name:string;category:string;next_service_date:string|null;warranty_until:string|null;service_dates:{service_date:string;warranty_until:string|null}[]};
type Snapshot = {access_level:Access;equipment:SharedEquipment[]};
const initial:Sharing={invites:[],members:[],shared_homes:[]};
const errMessage=(e:unknown)=>typeof e==="object"&&e&&"message" in e?String(e.message):"Please try again.";

export default function FamilySharing({hasHome,userId}:{hasHome:boolean;userId:string}){
 const {language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const eqLabel=(c:string)=>ur?({"AC":"اے سی","Electrical":"بجلی","UPS / Solar":"یو پی ایس / سولر","Plumbing":"پلمبنگ","Appliance":"گھریلو آلات","Other":"دیگر"} as Record<string,string>)[c]||c:c;
 const accessLabel=(a:Access)=>a==="viewer"?tr("Viewer","صرف دیکھیں"):tr("Maintenance caretaker","یاد دہانی سنبھالیں");
 const [sharing,setSharing]=useState<Sharing>(initial);
 const [error,setError]=useState("");const [notice,setNotice]=useState("");
 const [busy,setBusy]=useState(false);
 const [label,setLabel]=useState("");const [level,setLevel]=useState<Access>("viewer");const [ownerConsent,setOwnerConsent]=useState(false);
 const [created,setCreated]=useState<{id:string;code:string;expires_at:string}|null>(null);
 const [input,setInput]=useState("");const [memberConsent,setMemberConsent]=useState(false);
 const [opened,setOpened]=useState<string|null>(null);const [snapshot,setSnapshot]=useState<Snapshot|null>(null);const [viewLoading,setViewLoading]=useState(false);
 const [dates,setDates]=useState<Record<string,string>>({});

 const load=useCallback(async()=>{
  const{data,error}=await supabase.rpc("my_home_family_sharing");
  if(error){setSharing(initial);setSnapshot(null);setError(error.message);return;}
  setSharing((data||initial) as Sharing);setError("");
 },[]);
 useEffect(()=>{setCreated(null);setSnapshot(null);setOpened(null);void load();},[load,userId]);
 useEffect(()=>{void load();},[hasHome,load]);
 // Revalidate live membership when returning to the app and periodically while open.
 // No sharing information or invitation tokens are persisted in browser storage.
 useEffect(()=>{
  let cancelled=false;
  async function refreshView(){
   if(!opened)return;
   const{data,error}=await supabase.rpc("shared_home_maintenance",{p_owner_id:opened});
   if(cancelled)return;
   if(error){setSnapshot(null);setOpened(null);setError(error.message);await load();return;}
   setSnapshot(data as Snapshot);
  }
  const check=()=>{if(document.visibilityState==="visible"){void load();void refreshView();}};
  const timer=window.setInterval(check,20000);
  document.addEventListener("visibilitychange",check);
  return()=>{cancelled=true;window.clearInterval(timer);document.removeEventListener("visibilitychange",check);};
 },[opened,load]);
 useEffect(()=>{
  if(opened&&!sharing.shared_homes.some(h=>h.owner_id===opened&&h.available&&h.state==="active")){
   setSnapshot(null);setOpened(null);
  }
 },[opened,sharing]);

 async function action<T>(fn:()=>Promise<T>){
  setBusy(true);setError("");setNotice("");
  try{await fn();await load();}catch(e){setError(errMessage(e));}finally{setBusy(false);}
 }
 function create(e:FormEvent){
  e.preventDefault();void action(async()=>{
   const {data,error}=await supabase.rpc("create_home_family_invite",{p_label:label.trim(),p_access_level:level,p_consent:ownerConsent});
   if(error)throw error;setCreated(data as NonNullable<typeof created>);setLabel("");setOwnerConsent(false);
   setNotice(tr("Invitation created. Share this code privately yourself.","دعوت بن گئی۔ یہ کوڈ خود نجی طور پر شیئر کریں۔"));
  });
 }
 function accept(e:FormEvent){
  e.preventDefault();void action(async()=>{
   const {error}=await supabase.rpc("request_home_family_access",{p_code:input.trim(),p_consent:memberConsent});
   if(error)throw error;setInput("");setMemberConsent(false);setNotice(tr("Request sent. Wait for the owner to approve your access.","درخواست بھیج دی گئی۔ مالک کی منظوری کا انتظار کریں۔"));
  });
 }
 async function copyCode(){
  if(!created)return;
  try{await navigator.clipboard.writeText(created.code);setNotice(tr("Code copied. Send it only to your intended recipient.","کوڈ کاپی ہو گیا۔ صرف مطلوبہ فرد کو بھیجیں۔"));}
  catch{setNotice(tr("Select and copy the code manually.","کوڈ کو منتخب کرکے دستی طور پر کاپی کریں۔"));}
 }
 function revokeInvite(id:string){void action(async()=>{
  const{error}=await supabase.rpc("revoke_home_family_invite",{p_invite_id:id});if(error)throw error;
  if(created?.id===id)setCreated(null);setNotice(tr("Invitation cancelled.","دعوت منسوخ ہو گئی۔"));
 });}
 function decide(id:string,approve:boolean){void action(async()=>{
  const{error}=await supabase.rpc("decide_home_family_access",{p_member_id:id,p_approve:approve});if(error)throw error;
  setNotice(approve?tr("Shared access approved.","شیئر کی اجازت منظور۔"):tr("Access removed.","اجازت ختم ہو گئی۔"));
 });}
 function leave(owner:string){void action(async()=>{
  const{error}=await supabase.rpc("leave_shared_home",{p_owner_id:owner});if(error)throw error;
  if(opened===owner){setOpened(null);setSnapshot(null);}setNotice(tr("You left the shared home.","آپ نے شیئر کیا ہوا گھر چھوڑ دیا۔"));
 });}
 async function viewHome(h:Shared){
  setSnapshot(null);setOpened(h.owner_id);setViewLoading(true);setDates({});setError("");
  try{const{data,error}=await supabase.rpc("shared_home_maintenance",{p_owner_id:h.owner_id});if(error)throw error;setSnapshot(data as Snapshot);}
  catch(e){setOpened(null);setError(errMessage(e));void load();}finally{setViewLoading(false);}
 }
 function saveDate(e:FormEvent,asset:SharedEquipment){
  e.preventDefault();if(!opened)return;const owner=opened;
  void action(async()=>{
   const {error}=await supabase.rpc("update_shared_home_reminder",{p_owner_id:owner,p_equipment_id:asset.id,p_next_service_date:(dates[asset.id]??asset.next_service_date)||null});
   if(error)throw error;
   const {data,error:readError}=await supabase.rpc("shared_home_maintenance",{p_owner_id:owner});if(readError){setSnapshot(null);setOpened(null);throw readError;}
   setSnapshot(data as Snapshot);setNotice(tr("Maintenance reminder updated.","اگلی سروس کی یاد دہانی اپ ڈیٹ ہو گئی۔"));
  });
 }

 return <Card className="border-primary/20 rounded-2xl"><CardHeader><CardTitle className="flex items-center gap-3"><Users className="h-6 w-6 text-primary"/>{tr("Family & household access","گھر والوں کی رسائی")}</CardTitle>
 <p className="text-sm text-muted-foreground">{tr("Share selected maintenance details with people you trust. They never see your bills, booking records, contact details or private service notes.","قابل اعتماد افراد سے صرف سروس کی مخصوص تفصیلات شیئر کریں۔ انہیں بل، بکنگ، رابطہ یا نجی نوٹس نظر نہیں آئیں گے۔")}</p>
 </CardHeader><CardContent className="space-y-6">
 <div className="flex items-center gap-2 p-3 rounded-xl bg-primary/5 text-sm"><LockKeyhole className="h-5 w-5 shrink-0 text-primary"/>{tr("A one-time code requests access. You must approve the account before it can view anything.","ایک بار استعمال ہونے والا کوڈ رسائی کی درخواست دیتا ہے۔ معلومات دیکھنے سے پہلے آپ کی منظوری ضروری ہے۔")}</div>
 <Button variant="outline" size="sm" onClick={()=>void load()} disabled={busy}><RefreshCw className="h-4 w-4 me-2"/>{tr("Refresh sharing","رسائی تازہ کریں")}</Button>
 {error&&<p role="alert" className="text-sm text-destructive break-words">{tr("Sharing could not complete. Check access or try again.","شیئرنگ مکمل نہیں ہوئی۔ اجازت دیکھیں یا دوبارہ کوشش کریں۔")} {!ur&&error}</p>}
 {notice&&<p role="status" className="text-sm text-primary">{notice}</p>}
 {hasHome&&<section className="space-y-3">
  <h3 className="font-semibold">{tr("Invite a household member","گھر کے فرد کو دعوت دیں")}</h3>
  <form className="space-y-3" onSubmit={create}>
   <div><Label htmlFor="family-label">{tr("Private label (e.g. sister)","نجی شناخت (مثلاً بہن)")}</Label><Input id="family-label" maxLength={80} required value={label} onChange={e=>setLabel(e.target.value)}/></div>
   <fieldset className="space-y-2"><legend className="text-sm font-medium">{tr("Access level","اجازت کی قسم")}</legend>
    <label className="flex gap-2 border rounded-xl p-3 items-start"><input className="mt-1" type="radio" name="family-level" checked={level==="viewer"} onChange={()=>setLevel("viewer")}/><span><strong>{accessLabel("viewer")}</strong><br/><small>{tr("Equipment labels, service and warranty dates only.","صرف آلات کے نام، سروس اور وارنٹی کی تاریخیں۔")}</small></span></label>
    <label className="flex gap-2 border rounded-xl p-3 items-start"><input className="mt-1" type="radio" name="family-level" checked={level==="caretaker"} onChange={()=>setLevel("caretaker")}/><span><strong>{accessLabel("caretaker")}</strong><br/><small>{tr("View maintenance and edit next service reminders only.","سروس کی معلومات اور اگلی سروس کی یاد دہانی بدلنے کی اجازت۔")}</small></span></label>
   </fieldset>
   <label className="flex items-start gap-2 text-sm"><input className="mt-1" type="checkbox" checked={ownerConsent} onChange={e=>setOwnerConsent(e.target.checked)} required/>{tr("I agree to share the selected equipment labels and maintenance dates after I approve a recipient.","میں وصول کنندہ کو منظور کرنے کے بعد صرف آلات کے نام اور سروس کی تاریخیں شیئر کرنے پر رضامند ہوں۔")}</label>
   <Button disabled={busy||!ownerConsent||!label.trim()} type="submit">{tr("Generate private invitation","نجی دعوت بنائیں")}</Button>
  </form>
  {created&&<div className="rounded-xl border border-primary/40 p-4 space-y-3">
   <p className="font-semibold">{tr("One-time code · expires in 24 hours","ایک بار استعمال کا کوڈ · ۲۴ گھنٹے میں ختم")}</p>
   <Label htmlFor="family-generated-code">{tr("Invitation code (shown once)","دعوت کا کوڈ (صرف ایک بار دکھائی دیتا ہے)")}</Label>
   <Input id="family-generated-code" dir="ltr" readOnly value={created.code} onFocus={e=>e.target.select()} className="font-mono"/>
   <p className="text-xs text-muted-foreground">{tr("Share this code privately yourself. It grants no access until you approve the requesting account.","یہ کوڈ خود نجی طور پر شیئر کریں۔ درخواست دینے والے اکاؤنٹ کی منظوری تک رسائی نہیں ملتی۔")}</p>
   <div className="flex gap-2 flex-wrap"><Button variant="outline" type="button" onClick={()=>void copyCode()}><Copy className="h-4 w-4 me-2"/>{tr("Copy code","کوڈ کاپی کریں")}</Button><Button variant="ghost" type="button" onClick={()=>setCreated(null)}>{tr("Hide code","کوڈ چھپائیں")}</Button></div>
  </div>}
  {sharing.invites.length>0&&<div className="space-y-2"><p className="font-semibold text-sm">{tr("Unused invitations","غیر استعمال شدہ دعوتیں")}</p>{sharing.invites.map(i=><div className="flex items-center justify-between gap-3 flex-wrap border p-3 rounded-xl" key={i.id}><div><p className="font-medium break-words">{i.label}</p><p className="text-xs text-muted-foreground">{accessLabel(i.access_level)} · {new Date(i.expires_at).toLocaleString()}</p></div><Button variant="outline" size="sm" disabled={busy} onClick={()=>revokeInvite(i.id)}>{tr("Cancel code","دعوت منسوخ کریں")}</Button></div>)}</div>}
  {sharing.members.length>0&&<div className="space-y-3"><p className="font-semibold text-sm">{tr("Requested and active members","درخواستیں اور فعال افراد")}</p>{sharing.members.map(m=><div key={m.member_id} className="rounded-xl border p-3 space-y-3">
   <div className="flex items-center gap-2 flex-wrap"><p className="font-semibold break-words">{m.display_name||tr("Customer","صارف")}</p><Badge variant={m.state==="active"&&m.available?"secondary":"outline"}>{!m.available?tr("Unavailable account","اکاؤنٹ دستیاب نہیں"):m.state==="active"?tr("Active","فعال"):tr("Awaiting your approval","آپ کی منظوری باقی ہے")}</Badge></div>
   <p className="text-sm">{m.label} · {accessLabel(m.access_level)}</p>
   {m.state==="pending"&&<p className="text-xs text-muted-foreground">{tr("Approve only if you recognize this is the intended person's account.","صرف اسی صورت منظور کریں جب یہ مطلوبہ فرد کا اکاؤنٹ ہو۔")}</p>}
   <div className="flex flex-wrap gap-2">{m.state==="pending"&&m.available&&<Button size="sm" disabled={busy} onClick={()=>decide(m.member_id,true)}><ShieldCheck className="h-4 w-4 me-1"/>{tr("Approve access","رسائی منظور کریں")}</Button>}<Button size="sm" variant="destructive" disabled={busy} onClick={()=>decide(m.member_id,false)}>{m.state==="active"?tr("Remove access","رسائی ختم کریں"):tr("Reject request","درخواست رد کریں")}</Button></div>
  </div>)}</div>}
 </section>}
 <section className="space-y-3 border-t pt-4"><h3 className="font-semibold">{tr("Join a shared home","شیئر کیے ہوئے گھر میں شامل ہوں")}</h3>
 <form onSubmit={accept} className="space-y-3"><div><Label htmlFor="family-code">{tr("Invitation code","دعوت کا کوڈ")}</Label><Input autoComplete="off" spellCheck={false} dir="ltr" id="family-code" value={input} onChange={e=>setInput(e.target.value)} required maxLength={64}/></div>
 <label className="flex gap-2 items-start text-sm"><input className="mt-1" type="checkbox" required checked={memberConsent} onChange={e=>setMemberConsent(e.target.checked)}/>{tr("I consent to revealing my account display name to the home owner for approval.","میں گھر کے مالک کو منظوری کے لیے اپنے اکاؤنٹ کا نمایاں نام دکھانے پر رضامند ہوں۔")}</label>
 <Button type="submit" variant="outline" disabled={busy||!memberConsent||input.trim().length!==64}>{tr("Request access","رسائی کی درخواست دیں")}</Button></form></section>
 <section className="space-y-3"><h3 className="font-semibold">{tr("Homes shared with me","میرے ساتھ شیئر کیے گئے گھر")}</h3>
 {sharing.shared_homes.length===0&&<p className="text-muted-foreground text-sm">{tr("No shared homes yet.","ابھی کوئی شیئر کیا ہوا گھر نہیں۔")}</p>}
 {sharing.shared_homes.map(h=><div key={h.owner_id} className="rounded-xl border p-3 space-y-3">
  <div className="flex items-center gap-2 flex-wrap"><Home className="h-5 w-5 text-primary"/><strong>{h.available?h.name||tr("Approval pending","منظوری باقی ہے"):tr("Shared home unavailable","گھر دستیاب نہیں")}</strong><Badge variant="outline">{accessLabel(h.access_level)}</Badge></div>
  <div className="flex gap-2 flex-wrap">{h.available&&h.state==="active"&&<Button disabled={busy||viewLoading} variant="outline" size="sm" onClick={()=>void viewHome(h)}>{tr("View maintenance","سروس دیکھیں")}</Button>}<Button size="sm" variant="ghost" disabled={busy} onClick={()=>leave(h.owner_id)}>{h.state==="pending"?tr("Withdraw request","درخواست واپس لیں"):tr("Leave shared home","شیئر کیا ہوا گھر چھوڑیں")}</Button></div>
 </div>)}
 {viewLoading&&<p role="status">{tr("Loading maintenance…","سروس لوڈ ہو رہی ہے…")}</p>}
 {opened&&snapshot&&<div className="space-y-3 rounded-xl bg-muted/30 p-3">
  <div className="flex justify-between items-center gap-2"><h4 className="font-semibold">{tr("Shared equipment and maintenance","شیئر کیے گئے آلات اور سروس")}</h4><Button variant="ghost" size="sm" onClick={()=>{setOpened(null);setSnapshot(null);setDates({});}}>{tr("Close","بند کریں")}</Button></div>
  {snapshot.equipment.length===0&&<p className="text-sm text-muted-foreground">{tr("No equipment yet.","ابھی کوئی آلہ نہیں۔")}</p>}
  {snapshot.equipment.map(a=><div key={a.id} className="rounded-xl bg-card border p-3 space-y-2">
   <h5 className="font-semibold break-words">{a.name}</h5><Badge variant="outline">{eqLabel(a.category)}</Badge>
   <p className="text-sm"><CalendarClock className="h-4 w-4 inline me-1"/>{tr("Next service","اگلی سروس")}: {a.next_service_date||tr("Not set","درج نہیں")}</p>
   <p className="text-sm">{tr("Equipment warranty","آلے کی وارنٹی")}: {a.warranty_until||tr("Not set","درج نہیں")}</p>
   {a.service_dates.length>0&&<div className="text-xs text-muted-foreground"><strong>{tr("Recent service dates","حالیہ سروس کی تاریخیں")}</strong>{a.service_dates.map((d,i)=><p key={i}>{d.service_date}{d.warranty_until&&` · ${tr("Warranty","وارنٹی")} ${d.warranty_until}`}</p>)}</div>}
   {snapshot.access_level==="caretaker"&&<form onSubmit={e=>saveDate(e,a)} className="space-y-2"><Label htmlFor={`family-due-${a.id}`}>{tr("Change next reminder","اگلی یاد دہانی بدلیں")}</Label><Input type="date" id={`family-due-${a.id}`} value={dates[a.id]??a.next_service_date??""} onChange={e=>setDates(old=>({...old,[a.id]:e.target.value}))}/><Button size="sm" type="submit" disabled={busy}>{tr("Save reminder","یاد دہانی محفوظ کریں")}</Button></form>}
  </div>)}
 </div>}
 </section>
 </CardContent></Card>;
}
