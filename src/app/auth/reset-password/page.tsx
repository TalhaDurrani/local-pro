"use client";
import {useState} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import Navbar from "@/components/layout/Navbar";
import {useAppContext} from "@/context/AppContext";

export default function ResetPasswordPage(){
 const{language}=useAppContext();const ur=language==="ur";const tr=(e:string,u:string)=>ur?u:e;
 const router=useRouter();
 const[password,setPassword]=useState("");const[confirm,setConfirm]=useState("");const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 async function submit(e:React.FormEvent){
  e.preventDefault();setError("");
  if(password!==confirm){setError(tr("Passwords do not match.","پاس ورڈ ایک جیسے نہیں ہیں۔"));return;}
  setBusy(true);
  try{
   const res=await fetch("/api/auth/reset-password",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({password})});
   if(!res.ok){setError(res.status===401?tr("This recovery link expired. Request a new link.","یہ بحالی کا لنک ختم ہو گیا ہے۔ نیا لنک حاصل کریں۔"):tr("Password could not be changed. Try a different password.","پاس ورڈ تبدیل نہیں ہو سکا۔ دوسرا پاس ورڈ آزمائیں۔"));return;}
   router.replace("/auth?mode=login&reset=1");router.refresh();
  }catch{setError(tr("Connection interrupted. Try again.","کنکشن منقطع ہو گیا۔ دوبارہ کوشش کریں۔"));}finally{setBusy(false);}
 }
 return <div className="min-h-screen bg-background"><Navbar/><main className="mx-auto max-w-md p-6 pt-16"><form onSubmit={submit} className="rounded-2xl border bg-card shadow-sm p-6 space-y-5">
 <h1 className="font-headline text-2xl font-bold">{tr("Choose a new password","نیا پاس ورڈ منتخب کریں")}</h1>
 <p className="text-sm text-muted-foreground">{tr("Open your recovery email in the same browser; the verified link expires.","بحالی کی ای میل اسی براؤزر میں کھولیں؛ تصدیق شدہ لنک کی مدت محدود ہے۔")}</p>
 <Label htmlFor="recovery-password">{tr("New password (at least 8 characters)","نیا پاس ورڈ (کم از کم 8 حروف)")}</Label><Input id="recovery-password" autoComplete="new-password" type="password" minLength={8} maxLength={128} required value={password} onChange={e=>setPassword(e.target.value)}/>
 <Label htmlFor="recovery-confirm">{tr("Confirm password","پاس ورڈ کی تصدیق")}</Label><Input id="recovery-confirm" autoComplete="new-password" type="password" minLength={8} maxLength={128} required value={confirm} onChange={e=>setConfirm(e.target.value)}/>
 {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 <Button className="w-full" disabled={busy}>{tr("Update password","پاس ورڈ تبدیل کریں")}</Button>
 <Link className="underline text-sm" href="/auth?mode=login">{tr("Return to login or request a new link","لاگ اِن پر واپس جائیں یا نیا لنک حاصل کریں")}</Link>
 </form></main></div>;
}
