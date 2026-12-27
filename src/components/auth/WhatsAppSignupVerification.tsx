"use client";
import {useEffect,useRef,useState} from "react";
import {CheckCircle2,MessageCircle} from "lucide-react";
import {Button} from "@/components/ui/button";

export type SignupProof={capability:string;binding:string};
export default function WhatsAppSignupVerification({phone,email,role,binding,urdu,onProof}:{phone:string|null;email:string|null;role:"user"|"provider";binding:string|null;urdu:boolean;onProof:(proof:SignupProof|null)=>void}){
 const tr=(en:string,ur:string)=>urdu?ur:en;
 const [challenge,setChallenge]=useState<{url:string;capability:string;expires:number}|null>(null);
 const [verified,setVerified]=useState(false);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState<"pending"|"expired"|"limited"|"retry"|null>(null);
 const mounted=useRef(true);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  if(!challenge||verified)return;
  const timer=setTimeout(()=>{if(mounted.current){setNotice("expired");setChallenge(null);onProof(null);}},Math.max(0,challenge.expires-Date.now()));
  return()=>clearTimeout(timer);
 },[challenge,verified,onProof]);
 async function start(){
  if(!phone||!email||!binding||busy)return;
  setBusy(true);setNotice(null);setVerified(false);onProof(null);
  try{
   const response=await fetch("/api/auth/whatsapp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"start",phone,email,role})});
   const body=await response.json().catch(()=>null);
   if(!mounted.current)return;
   if(!response.ok||typeof body?.url!=="string"||typeof body?.capability!=="string"||!/^([A-Za-z0-9_-]{43})$/.test(body.capability)){
    setNotice(response.status===429?"limited":"retry");return;
   }
   const url=new URL(body.url);
   if(url.origin!=="https://wa.me"||!/^\/\d+$/.test(url.pathname)||!/^ProLocal verify [A-Za-z0-9_-]{43}$/.test(url.searchParams.get("text")||"")){setNotice("retry");return;}
   setChallenge({url:url.toString(),capability:body.capability,expires:Date.now()+Math.min(300,Number(body.expiresIn)||300)*1000});
  }catch{if(mounted.current)setNotice("retry");}
  finally{if(mounted.current)setBusy(false);}
 }
 async function check(){
  if(!challenge||!binding||busy)return;
  setBusy(true);setNotice(null);
  try{
   const response=await fetch("/api/auth/whatsapp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"status",capability:challenge.capability})});
   const body=await response.json().catch(()=>null);
   if(!mounted.current)return;
   if(!response.ok){setNotice("retry");return;}
   if(body?.status==="verified"){
    setVerified(true);onProof({capability:challenge.capability,binding});
   }else if(body?.status==="pending"){setNotice("pending");}
   else{setChallenge(null);setVerified(false);onProof(null);setNotice("expired");}
  }catch{if(mounted.current)setNotice("retry");}
  finally{if(mounted.current)setBusy(false);}
 }
 function restart(){setChallenge(null);setVerified(false);setNotice(null);onProof(null);}
 return <section className="rounded-xl border border-border bg-card p-4 space-y-3" aria-label={tr("Required WhatsApp verification","ضروری واٹس ایپ تصدیق")}>
  <h3 className="font-semibold flex gap-2 items-center"><MessageCircle className="h-5 w-5 text-primary"/>{tr("Verify your WhatsApp number","اپنے واٹس ایپ نمبر کی تصدیق کریں")}</h3>
  {verified?<div role="status" className="text-sm text-primary space-y-2">
    <p><CheckCircle2 className="inline h-4 w-4"/> {tr("WhatsApp number verified. You can create your account now.","واٹس ایپ نمبر تصدیق شدہ ہے۔ اب اکاؤنٹ بنا سکتے ہیں۔")}</p>
    <Button type="button" variant="ghost" size="sm" onClick={restart}>{tr("Start over","دوبارہ شروع کریں")}</Button>
  </div>:<>
    <p className="text-sm text-muted-foreground">{tr("Enter your email and Pakistani mobile number. Open the prepared message in WhatsApp, send it from that number, then return here and check. Required before account creation.","اپنی ای میل اور پاکستانی موبائل نمبر درج کریں۔ واٹس ایپ میں تیار پیغام اسی نمبر سے بھیجیں، پھر واپس آکر تصدیق چیک کریں۔ اکاؤنٹ بنانے سے پہلے یہ ضروری ہے۔")}</p>
    {phone&&<span dir="ltr" className="text-sm font-semibold">{"+92"+phone.slice(1)}</span>}
    <div className="flex flex-wrap gap-2">
     {!challenge?<Button type="button" onClick={()=>void start()} disabled={busy||!phone||!email||!binding}>{tr("Prepare WhatsApp message","واٹس ایپ پیغام تیار کریں")}</Button>:
      <><Button asChild><a href={challenge.url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{tr("1. Open WhatsApp and send","1۔ واٹس ایپ کھول کر بھیجیں")}</a></Button>
      <Button type="button" variant="outline" onClick={()=>void check()} disabled={busy}>{tr("2. I sent it — check","2۔ بھیج دیا — تصدیق کریں")}</Button>
      <Button type="button" variant="ghost" size="sm" onClick={restart} disabled={busy}>{tr("Start over","دوبارہ شروع کریں")}</Button></>}
    </div>
    <p className="text-xs text-muted-foreground">{tr("Send the message only for your own signup. Do not copy the link or code to another person. The message expires in 5 minutes. If WhatsApp does not share your actual number, verification cannot complete; check your number and privacy settings, then retry.","پیغام صرف اپنا اکاؤنٹ بنانے کے لیے بھیجیں۔ لنک یا کوڈ کسی کو نہ دیں۔ پیغام 5 منٹ میں ختم ہو جاتا ہے۔ اگر واٹس ایپ اصل نمبر نہ دے تو تصدیق نہیں ہو سکتی؛ نمبر اور پرائیویسی سیٹنگز چیک کر کے دوبارہ کوشش کریں۔")}</p>
  </>}
  {notice&&<p role="status" className="text-sm text-muted-foreground">{notice==="limited"?tr("Too many requests. Please wait and retry.","زیادہ درخواستیں ہو گئیں۔ انتظار کے بعد کوشش کریں۔"):notice==="pending"?tr("Not confirmed yet. Send the message unchanged from the entered number, then check again.","ابھی تصدیق نہیں ہوئی۔ درج نمبر سے پیغام بدلے بغیر بھیجیں اور دوبارہ چیک کریں۔"):notice==="expired"?tr("The message expired. Prepare a new one.","پیغام ختم ہو گیا ہے۔ نیا پیغام تیار کریں۔"):tr("Verification unavailable. Retry later; no account has been created.","تصدیق دستیاب نہیں۔ بعد میں دوبارہ کوشش کریں؛ اکاؤنٹ نہیں بنا۔")}</p>}
 </section>;
}
