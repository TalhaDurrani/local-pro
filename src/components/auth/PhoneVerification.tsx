"use client";
import {useCallback,useEffect,useState} from "react";
import {CheckCircle2,Phone} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {supabase} from "@/lib/supabase";
import {pakistanMobileE164} from "@/lib/auth-flow";

// Verification is independent from email login. Auth/SMS provider must actually
// be configured; no local OTP generation and no client-side verified boolean.
export default function PhoneVerification({phone,urdu}:{phone:string;urdu:boolean}){
 const tr=(en:string,ur:string)=>urdu?ur:en;
 const[number,setNumber]=useState<string|null>(null);
 const[verified,setVerified]=useState(false);const[loading,setLoading]=useState(true);
 const[busy,setBusy]=useState(false);const[msg,setMsg]=useState("");const[otp,setOtp]=useState("");
 const[requested,setRequested]=useState(false);
 const[smsAvailable,setSmsAvailable]=useState(false);
 useEffect(()=>{
  let current=true;
  void fetch("/api/auth/capabilities",{cache:"no-store"}).then(async response=>{
   const data=response.ok?await response.json():null;
   if(current)setSmsAvailable(data?.phoneVerification===true);
  }).catch(()=>{if(current)setSmsAvailable(false)});
  return()=>{current=false};
 },[]);
 const reload=useCallback(async()=>{
  setLoading(true);
  const {data,error}=await supabase.rpc("get_my_phone_verification");
  setVerified(!error&&data?.verified===true);setLoading(false);
 },[]);
 useEffect(()=>{setRequested(false);setOtp("");setNumber(pakistanMobileE164(phone));setMsg("");void reload();},[phone,reload]);
 async function request(){
  if(!number||!smsAvailable)return;
  setBusy(true);setMsg("");setRequested(false);
  try{
   const{error}=await supabase.auth.updateUser({phone:number});
   if(error){setMsg(tr("SMS could not be requested. Check the saved phone or ask support to verify that the SMS provider is configured.","ایس ایم ایس نہیں بھیجا جا سکا۔ محفوظ نمبر چیک کریں یا سپورٹ سے ایس ایم ایس سروس کی تصدیق کرائیں۔"));return;}
   await reload();setRequested(true);
   setMsg(tr("If SMS delivery is configured, enter the code sent by the authentication service.","اگر ایس ایم ایس سروس فعال ہے تو تصدیقی سروس سے آنے والا کوڈ درج کریں۔"));
  }catch{setMsg(tr("Connection interrupted. Try later.","کنکشن منقطع۔ بعد میں کوشش کریں۔"));}
  finally{setBusy(false);}
 }
 async function verify(e:React.FormEvent){
  e.preventDefault();if(!number||!requested||!/^\d{6}$/.test(otp))return;
  setBusy(true);setMsg("");
  try{
   const response=await fetch("/api/auth/verify-phone",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({token:otp})});
   if(!response.ok){setMsg(tr("Code not accepted or expired. Retry or request another SMS.","کوڈ غلط یا ختم ہو گیا۔ دوبارہ کوشش کریں یا نیا ایس ایم ایس منگوائیں۔"));return;}
   setOtp("");setRequested(false);
   const {data,error:statusError}=await supabase.rpc("get_my_phone_verification");
   const confirmed=!statusError&&data?.verified===true;
   setVerified(confirmed);
   setMsg(confirmed?tr("Phone verification confirmed by authentication service.","تصدیقی سروس نے نمبر کی تصدیق کر دی۔"):tr("Code accepted but verification is not yet confirmed. Refresh or contact support.","کوڈ قبول ہوا لیکن تصدیق ابھی مکمل نہیں۔ دوبارہ چیک کریں یا سپورٹ سے رابطہ کریں۔"));
  }catch{setMsg(tr("Verification interrupted. Try later.","تصدیق منقطع ہو گئی۔ بعد میں کوشش کریں۔"));}
  finally{setBusy(false);}
 }
 return <section className="rounded-xl border bg-card p-4 space-y-3 mt-6" aria-label={tr("Phone verification","موبائل نمبر کی تصدیق")}>
   <h3 className="flex gap-2 items-center font-semibold"><Phone className="h-5 w-5 text-primary"/>{tr("Verify your saved phone","محفوظ موبائل نمبر کی تصدیق")}</h3>
   <div className="flex justify-between gap-2 text-sm"><span dir="ltr">{number||phone}</span><span role="status" className={verified?"text-primary":"text-muted-foreground"}>{loading?tr("Checking…","چیک ہو رہا ہے…"):verified?<><CheckCircle2 className="inline h-4 w-4"/> {tr("Verified","تصدیق شدہ")}</>:tr("Not verified","غیر تصدیق شدہ")}</span></div>
   {!number&&<p className="text-sm text-muted-foreground">{tr("Save a valid Pakistani mobile number in Profile first.","پہلے پروفائل میں درست پاکستانی موبائل نمبر محفوظ کریں۔")}</p>}
   {!verified&&!smsAvailable&&<p className="text-sm text-muted-foreground" role="status">{tr("SMS verification is currently unavailable. Your saved phone number is not verified.","ایس ایم ایس تصدیق فی الحال دستیاب نہیں۔ آپ کا محفوظ نمبر غیر تصدیق شدہ ہے۔")}</p>}
   {!verified&&smsAvailable&&<Button type="button" variant="outline" disabled={busy||loading||!number} onClick={()=>void request()}>{requested?tr("Request new SMS","نیا ایس ایم ایس منگوائیں"):tr("Request real SMS code","اصل ایس ایم ایس کوڈ منگوائیں")}</Button>}
   {requested&&!verified&&<form onSubmit={verify} className="space-y-2"><Label htmlFor="phone-verify-otp">{tr("6-digit code","6 ہندسوں کا کوڈ")}</Label><Input id="phone-verify-otp" value={otp} onChange={e=>setOtp(e.target.value.replace(/\D/g,"").slice(0,6))} autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" required/><Button type="submit" disabled={busy||otp.length!==6}>{tr("Verify code","کوڈ کی تصدیق")}</Button></form>}
   <Button type="button" variant="ghost" size="sm" onClick={()=>void reload()} disabled={loading||busy}>{tr("Refresh verification status","تصدیق کا حال دوبارہ چیک کریں")}</Button>
   {msg&&<p role="status" className="text-sm text-muted-foreground">{msg}</p>}
 </section>;
}
