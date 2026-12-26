"use client";
import {useCallback,useEffect,useState} from "react";
import {CalendarDays,Clock} from "lucide-react";
import {Card,CardContent} from "@/components/ui/card";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
type Hours={weekday:number;starts:string;ends:string};
type Appointment={id:string;request_id:string;starts_at:string;ends_at:string;state:string;problem_description:string|null};
type Schedule={hours:Hours[];appointments:Appointment[]};
const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const urDays=["اتوار","پیر","منگل","بدھ","جمعرات","جمعہ","ہفتہ"];
export default function BookingCalendar({provider,version}:{provider:boolean;version:string}){
 const{language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const[data,setData]=useState<Schedule|null>(null);const[editing,setEditing]=useState(false);const[day,setDay]=useState(1);const[start,setStart]=useState("09:00");const[end,setEnd]=useState("17:00");const[status,setStatus]=useState("");const[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{const{data,error}=await supabase.rpc("my_booking_calendar");if(!error)setData(data as Schedule);},[]);
 useEffect(()=>{void load()},[load,version]);
 const selectDay=(d:number)=>{setDay(d);const h=data?.hours.find(x=>x.weekday===d);setStart(h?.starts.slice(0,5)||"09:00");setEnd(h?.ends.slice(0,5)||"17:00");};
 async function save(remove=false){setBusy(true);setStatus("");try{const{error}=await supabase.rpc("set_provider_booking_hours",{p_day:day,p_start:remove?null:start,p_end:remove?null:end});if(error)throw error;await load();setStatus(tr("Working hours updated","اوقات محفوظ ہو گئے"));}catch(e){setStatus(e&&typeof e==="object"&&"message" in e?String(e.message):tr("Could not save","محفوظ نہیں ہوا"));}finally{setBusy(false)}}
 if(!data)return null;
 return <Card><CardContent className="p-4 space-y-3"><h3 className="font-bold text-lg flex items-center gap-2"><CalendarDays className="text-primary h-5 w-5"/>{tr("Appointment calendar","وزٹ کیلنڈر")}</h3><p className="text-xs text-muted-foreground">{tr("Agreed appointments are reserved; proposals still need approval.","منظور شدہ وقت محفوظ ہے، تجویز کے لیے منظوری ضروری ہے۔")}</p>{data.appointments.length?data.appointments.map(a=><a key={a.id} href={"#booking-"+a.request_id} className="block rounded-md border p-2 text-sm"><div className="font-medium flex gap-2"><Clock className="h-4 w-4"/>{new Date(a.starts_at).toLocaleString()} – {new Date(a.ends_at).toLocaleTimeString()}</div><p className="break-words">{a.problem_description||tr("Service booking","سروس بکنگ")} · {a.state==="agreed"?tr("Confirmed","منظور"):tr("Proposed","مجوزہ")}</p></a>):<p className="text-sm text-muted-foreground">{tr("No upcoming appointments","آنے والے وزٹ نہیں")}</p>}
 {provider&&<><h4 className="font-semibold text-sm">{tr("Your working hours (Pakistan time)","آپ کے کام کے اوقات (پاکستان کا وقت)")}</h4>{data.hours.length?data.hours.map(h=><p key={h.weekday} className="text-sm">{(ur?urDays:days)[h.weekday]}: {h.starts.slice(0,5)}–{h.ends.slice(0,5)}</p>):<p className="text-sm text-muted-foreground">{tr("Set your regular hours so customers can see available slots.","اوقات مقرر کریں تاکہ صارف خالی وقت دیکھ سکے۔")}</p>}<Button variant="outline" className="w-full" onClick={()=>{setEditing(!editing);selectDay(day)}}>{tr("Edit working hours","اوقات تبدیل کریں")}</Button>
 {editing&&<form className="space-y-2" onSubmit={e=>{e.preventDefault();void save()}}><Label htmlFor="booking-day">{tr("Day","دن")}</Label><select id="booking-day" className="p-2 border rounded-md w-full bg-background" value={day} onChange={e=>selectDay(Number(e.target.value))}>{(ur?urDays:days).map((d,i)=><option key={i} value={i}>{d}</option>)}</select><div className="grid grid-cols-2 gap-2"><div><Label htmlFor="hours-from">{tr("From","سے")}</Label><Input type="time" id="hours-from" value={start} onChange={e=>setStart(e.target.value)} required/></div><div><Label htmlFor="hours-to">{tr("To","تک")}</Label><Input type="time" id="hours-to" value={end} onChange={e=>setEnd(e.target.value)} required/></div></div><Button type="submit" disabled={busy}>{tr("Save hours","اوقات محفوظ کریں")}</Button> <Button variant="outline" type="button" disabled={busy} onClick={()=>void save(true)}>{tr("Mark day closed","چھٹی مقرر کریں")}</Button></form>}{status&&<p role="status" className="text-sm">{status}</p>}</>}
 </CardContent></Card>
}
