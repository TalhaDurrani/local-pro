"use client";
import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {REQUEST_MEDIA_BUCKET} from "@/lib/request-drafts";
type MediaRow={object_name:string;media_kind:"photo"|"audio";mime_type:string;size_bytes:number};
export default function RequestMedia({requestId}:{requestId:string}){
 const {language,user}=useAppContext();const tr=(en:string,ur:string)=>language==="ur"?ur:en;
 const generation=useRef(0);const[reload,setReload]=useState(0);
 const [rows,setRows]=useState<MediaRow[]>([]);const [shown,setShown]=useState<Record<string,string>>({});const [busy,setBusy]=useState<string|null>(null);const [error,setError]=useState(false);
 useEffect(()=>{let active=true;generation.current++;setRows([]);setShown({});setBusy(null);setError(false);void(async()=>{
  const {data,error}=await supabase.from("service_request_media").select("object_name,media_kind,mime_type,size_bytes").eq("request_id",requestId);
  if(active){setRows((data??[]) as MediaRow[]);setError(!!error);}
 })();return()=>{active=false;generation.current++;};},[requestId,user?.id,reload]);
 useEffect(()=>()=>{Object.values(shown).forEach(u=>URL.revokeObjectURL(u));},[shown]);
 async function open(row:MediaRow){
  const current=generation.current;setBusy(row.object_name);setError(false);
  try{const {data,error}=await supabase.storage.from(REQUEST_MEDIA_BUCKET).download(row.object_name);if(error||!data)throw error;
   if(current!==generation.current)return;const url=URL.createObjectURL(new Blob([data],{type:row.mime_type}));
   // Replace previous preview; no external URL, credentials or public share.
   setShown({[row.object_name]:url});
  }catch{if(current===generation.current)setError(true);}finally{if(current===generation.current)setBusy(null);}
 }
 if(!rows.length&&!error)return null;
 return <section className="border rounded-xl p-3 space-y-2"><h4 className="font-semibold">{tr("Shared problem photos and voice notes","مسئلے کی تصاویر اور آواز")}</h4>
  {rows.map((r,i)=><div key={r.object_name} className="space-y-1">
   {shown[r.object_name]?(r.media_kind==="photo"?<img alt={tr("Shared problem photo","مسئلے کی تصویر")} className="max-h-64 max-w-full rounded-lg object-contain" src={shown[r.object_name]}/>:<audio aria-label={tr("Shared voice note","مسئلے کی آواز")} controls src={shown[r.object_name]} className="max-w-full"/>):<Button type="button" variant="outline" disabled={!!busy} onClick={()=>void open(r)}>{busy===r.object_name?tr("Loading…","لوڈ ہو رہا ہے"):r.media_kind==="photo"?tr(`View photo ${i+1}`,`تصویر ${i+1} دیکھیں`):tr("Listen to voice note","آواز سنیں")} · {Math.round(r.size_bytes/1024)} KB</Button>}
   {shown[r.object_name]&&<Button type="button" variant="ghost" size="sm" onClick={()=>setShown({})}>{tr("Close preview","بند کریں")}</Button>}
  </div>)}
  {error&&<p role="alert" className="text-sm text-muted-foreground">{tr("Could not load these attachments. Retry when connected.","فائلیں لوڈ نہیں ہوئیں۔ انٹرنیٹ آنے پر دوبارہ کوشش کریں۔")} <Button type="button" size="sm" variant="ghost" onClick={()=>setReload(v=>v+1)}>{tr("Retry","دوبارہ کوشش کریں")}</Button></p>}
 </section>
}
