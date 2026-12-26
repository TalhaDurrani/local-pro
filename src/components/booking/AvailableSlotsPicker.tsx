"use client";
import {useEffect,useState} from "react";
import {CalendarClock,Loader2} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
type Slot={starts_at:string;ends_at:string};
const dateInPakistan=(value:Date)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Karachi",year:"numeric",month:"2-digit",day:"2-digit"}).format(value);
function localInput(value:string){const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16)}
export default function AvailableSlotsPicker({providerId,value,onChoose}:{providerId:string;value:string;onChoose:(value:string)=>void}){
 const{language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const[date,setDate]=useState(dateInPakistan(new Date()));const[slots,setSlots]=useState<Slot[]>([]);const[loading,setLoading]=useState(false);const[error,setError]=useState("");
 useEffect(()=>{if(!date||!providerId)return;let current=true;setLoading(true);setError("");setSlots([]);
 void (async()=>{const{data,error}=await supabase.rpc("available_booking_slots",{p_provider_id:providerId,p_date:date,p_minutes:60});if(!current)return;if(error)setError(tr("Could not load available slots. Suggest a time manually.","دستیاب وقت نہ مل سکا۔ اپنا وقت تجویز کریں۔"));else setSlots(Array.isArray(data)?data as Slot[]:[]);setLoading(false);})();return()=>{current=false}},[providerId,date,language]);
 const time=(value:string)=>new Intl.DateTimeFormat(ur?"ur-PK":"en-PK",{timeZone:"Asia/Karachi",hour:"numeric",minute:"2-digit"}).format(new Date(value));
 return <div className="border rounded-xl p-3 space-y-3"><h4 className="font-semibold flex gap-2 items-center"><CalendarClock className="w-5 h-5 text-primary"/>{tr("Available one-hour slots (Pakistan time)","دستیاب ایک گھنٹے کے اوقات (پاکستان کا وقت)")}</h4><Label htmlFor="available-slot-date">{tr("Visit day","وزٹ کا دن")}</Label><Input type="date" id="available-slot-date" min={dateInPakistan(new Date())} max={dateInPakistan(new Date(Date.now()+89*86400000))} value={date} onChange={e=>setDate(e.target.value)}/>
 {loading&&<Loader2 className="h-5 w-5 animate-spin"/>}{error&&<p className="text-sm text-muted-foreground">{error}</p>}
 {!loading&&!error&&!slots.length&&<p className="text-sm text-muted-foreground">{tr("No listed slots for this day. Choose another day or propose a visit time below.","اس دن کوئی مقررہ وقت نہیں۔ دوسرا دن یا نیچے اپنا وقت تجویز کریں۔")}</p>}
 <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">{slots.map(s=><Button type="button" key={s.starts_at} aria-pressed={localInput(s.starts_at)===value} variant={localInput(s.starts_at)===value?"default":"outline"} className="whitespace-normal h-12" onClick={()=>onChoose(localInput(s.starts_at))}>{time(s.starts_at)}</Button>)}</div><p className="text-xs text-muted-foreground">{tr("A slot is only reserved after both parties agree; availability can change.","دونوں کی منظوری کے بعد وقت محفوظ ہوگا۔ دستیابی تبدیل ہو سکتی ہے۔")}</p></div>
}
