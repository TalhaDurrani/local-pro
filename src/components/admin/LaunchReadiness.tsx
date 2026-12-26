"use client";
import { useCallback, useEffect, useState } from "react";
import { useAppContext } from "@/context/AppContext";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Readiness={databaseSecurity:boolean;platformPrivileges:{public_schema_locked:boolean;trigger_helpers_locked:boolean;map_reference_read_only:boolean|null}|null;verifiedProviders:number|null;freshGpsProviders:number|null;emailConfirmation:boolean|null;phoneVerification:boolean|null;pushConfigured:boolean;onlinePayments:boolean};
export default function LaunchReadiness(){
 const {language}=useAppContext();const ur=language==="ur";const tr=(a:string,b:string)=>ur?b:a;
 const [data,setData]=useState<Readiness|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState(false);
 const load=useCallback(async()=>{setBusy(true);setError(false);try{const response=await fetch("/api/admin/readiness",{cache:"no-store"});if(!response.ok)throw Error();setData(await response.json());}catch{setData(null);setError(true)}finally{setBusy(false)}},[]);
 useEffect(()=>{void load()},[load]);
 const state=(v:boolean|null)=>v===null?tr("Could not verify","تصدیق نہیں ہوئی"):v?tr("Configured","فعال ہے"):tr("Not configured","فعال نہیں");
 const rows=data?[
  [tr("Database privacy checks","ڈیٹابیس رازداری"),data.databaseSecurity?tr("Passed","کامیاب"):tr("FAILED — investigate before onboarding","ناکام — نئے صارفین سے پہلے درست کریں")],
  [tr("Client database privileges","کلائنٹ ڈیٹابیس اختیارات"),data.platformPrivileges?(data.platformPrivileges.public_schema_locked&&data.platformPrivileges.trigger_helpers_locked?tr("Restricted","محدود ہیں"):tr("Review required","جائزہ ضروری ہے")):tr("Could not verify","تصدیق نہیں ہوئی")],
  [tr("Managed map reference permissions","نقشے کے حوالہ جاتی اختیارات"),data.platformPrivileges?.map_reference_read_only===true?tr("Read only","صرف پڑھنے کی اجازت"):data.platformPrivileges?.map_reference_read_only===false?tr("Requires Supabase owner remediation","سپا بیس مالک کی درستگی ضروری ہے"):tr("Could not verify","تصدیق نہیں ہوئی")],
  [tr("Admin-verified providers","ایڈمن کے تصدیق شدہ کاریگر"),data.verifiedProviders??tr("Could not verify","تصدیق نہیں ہوئی")],
  [tr("Providers with GPS updated in 7 days","سات دن میں تازہ لوکیشن والے کاریگر"),data.freshGpsProviders??tr("Could not verify","تصدیق نہیں ہوئی")],
  [tr("Email ownership confirmation","ای میل ملکیت کی تصدیق"),state(data.emailConfirmation)],
  [tr("SMS phone verification","ایس ایم ایس تصدیق"),state(data.phoneVerification)],
  [tr("Background push credentials","پس منظر اطلاعات کی ترتیب"),state(data.pushConfigured)],
  [tr("Online checkout","آن لائن ادائیگی"),tr("Unavailable — cash records only","دستیاب نہیں — صرف نقد ریکارڈ")],
 ]:[];
 return <Card><CardHeader className="flex flex-row items-center justify-between gap-3"><CardTitle>{tr("Operational readiness","عملی تیاری")}</CardTitle><Button variant="outline" onClick={()=>void load()} disabled={busy}>{tr("Refresh checks","دوبارہ چیک کریں")}</Button></CardHeader><CardContent className="space-y-3">
 <p className="text-sm text-muted-foreground">{tr("Configuration and database checks do not prove a real booking, SMS or notification was delivered. Verify those with approved test accounts and devices.","ترتیب اور ڈیٹابیس کی جانچ حقیقی بکنگ یا پیغام کی ترسیل کا ثبوت نہیں۔ آزمائشی اکاؤنٹس اور آلات پر جانچیں۔")}</p>
 {error&&<p role="alert" className="text-destructive">{tr("Readiness checks could not be loaded. Retry before relying on these indicators.","جانچ لوڈ نہیں ہوئی۔ ان نتائج پر اعتماد سے پہلے دوبارہ کوشش کریں۔")}</p>}
 {busy&&!data&&<p role="status">{tr("Checking…","چیک ہو رہا ہے…")}</p>}
 <dl className="divide-y">{rows.map(([label,value])=><div key={String(label)} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><dt>{label}</dt><dd className="font-semibold">{value}</dd></div>)}</dl>
 </CardContent></Card>;
}
