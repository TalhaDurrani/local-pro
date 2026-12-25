"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {ArrowRight,CalendarClock,Home,Wallet,Wrench} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {Card,CardContent} from "@/components/ui/card";
import {formatPkr,localDate,reminderStatus,type Equipment,type ServiceRecord} from "@/lib/home-manager";
export default function HomeOverview({revision}:{revision:number}){
 const{user,language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const[name,setName]=useState("");const[equipment,setEquipment]=useState<Equipment[]>([]);const[records,setRecords]=useState<ServiceRecord[]>([]);const[loading,setLoading]=useState(true);const[error,setError]=useState("");
 useEffect(()=>{let ignore=false;if(!user?.id)return;setLoading(true);void(async()=>{const[h,e,r]=await Promise.all([
 supabase.from("homes").select("name").eq("owner_id",user.id).maybeSingle(),
 supabase.from("home_equipment").select("*").eq("owner_id",user.id).eq("archived",false),
 supabase.from("home_service_records").select("id,equipment_id,request_id,service_date,description,cost_pkr,warranty_until").eq("owner_id",user.id)
 ]);if(ignore)return;const failure=h.error||e.error||r.error;if(failure)setError(failure.message);else{setName(h.data?.name||"");setEquipment((e.data||[]) as Equipment[]);setRecords((r.data||[]) as ServiceRecord[]);setError("")}setLoading(false)})();return()=>{ignore=true};},[user?.id,revision]);
 const due=equipment.filter(e=>["due-soon","overdue"].includes(reminderStatus(e.next_service_date))).sort((a,b)=>(a.next_service_date||"").localeCompare(b.next_service_date||""));
 const spend=records.filter(r=>r.service_date.startsWith(localDate().slice(0,7))).reduce((total,r)=>total+Number(r.cost_pkr),0);
 return <section className="space-y-3">
 <div className="relative overflow-hidden rounded-3xl p-6 bg-gradient-to-br from-[#123b32] to-[#215a47] text-white shadow-lg shadow-emerald-950/10 min-h-[188px]">
 <div className="max-w-[64%] relative z-10"><p className="text-[10px] tracking-widest uppercase font-bold text-emerald-100 flex items-center gap-1.5"><Home className="h-4 w-4"/>{tr("DIGITAL HOME MANAGER","گھر کی دیکھ بھال")}</p><h2 className="text-3xl mt-3 font-headline font-bold">{name||tr("My Home","میرا گھر")}</h2><p className="text-sm text-emerald-100/85 mt-2">{tr("Everything your home needs, all in one place.","گھر کی تمام ضرورتیں ایک جگہ۔")}</p><Button asChild className="mt-4 bg-[#c4e7bd] text-[#123b32] hover:bg-[#d3efcc]"><Link href="/home">{name?tr("View my home","میرا گھر دیکھیں"):tr("Set up my home","میرا گھر بنائیں")}<ArrowRight className="h-4 w-4 ms-2"/></Link></Button></div>
 <svg viewBox="0 0 170 160" aria-hidden className="absolute end-0 bottom-0 w-[43%] max-w-[220px]"><ellipse cx="84" cy="141" rx="75" ry="12" fill="#0d3429" opacity=".6"/><path d="M36 72l54-30 55 39v50l-55 22-54-31z" fill="#83af93"/><path d="M36 72l54 32v49l-54-31z" fill="#d4e2bf"/><path d="M90 104l55-23v50l-55 22z" fill="#91b89c"/><path d="M24 73l66-56 66 57-66 37z" fill="#b8d9a9"/><path d="M90 17v94l66-37z" fill="#5c8c78"/><path d="M51 97l23 13v30l-23-13z" fill="#285d49"/><path d="M108 112l20-8v20l-20 8z" fill="#e5edcb"/><path d="M118 108v20m-10-6 20-8" stroke="#567a61"/><path d="M33 128q-7-18-16-11 2 13 16 11m1 0q4-17 15-15-1 12-15 15" fill="#9cd1a0"/><circle cx="142" cy="28" r="14" fill="#d5eed0" opacity=".18"/><path d="M136 28h12m-6-6v12" stroke="#c7e7c1" strokeWidth="2"/></svg>
 </div>
 {error&&<p role="alert" className="text-xs text-destructive">{error}</p>}
 <div className="grid grid-cols-2 min-[375px]:grid-cols-3 gap-3">
 {[{icon:Wrench,label:tr("Equipment","آلات"),value:equipment.length},{icon:CalendarClock,label:tr("Services due","سروس باقی"),value:due.length},{icon:Wallet,label:tr("This month","اس ماہ"),value:formatPkr(spend)}].map((s,i)=><Card key={s.label} className={i===2?"col-span-2 min-[375px]:col-span-1":""}><CardContent className="p-3"><s.icon className="h-5 w-5 text-primary mb-1"/><div className="text-base sm:text-xl font-bold truncate">{loading||error?"—":s.value}</div><div className="text-xs text-muted-foreground">{s.label}</div></CardContent></Card>)}</div>
 <div className="flex items-center justify-between gap-2"><h3 className="font-headline font-bold text-lg">{tr("Upcoming maintenance","آنے والی مرمت و سروس")}</h3><Link className="text-primary font-bold text-sm" href="/home">{tr("View all","سب دیکھیں")} →</Link></div>
 <Card className={due[0]?"border-amber-300":""}><CardContent className="p-4 flex flex-wrap items-center gap-3"><div className="h-11 w-11 grid place-items-center rounded-xl bg-amber-100 text-amber-800 shrink-0"><CalendarClock className="h-6 w-6"/></div><div className="flex-1"><p className="font-semibold">{loading?tr("Loading…","لوڈ ہو رہا ہے"):error?tr("Couldn't load reminders","ریکارڈ نہیں ملا"):due[0]?.name||tr("No upcoming service","کوئی آنے والی سروس نہیں")}</p>{due[0]&&<p className="text-xs text-muted-foreground">{tr("Service due","سروس کی تاریخ")}: {due[0].next_service_date}</p>}</div><Button asChild size="sm"><Link href={due[0]?`/dashboard?equipment=${due[0].id}#services`:"/home"}>{due[0]?tr("Book now","ابھی بک کریں"):tr("My Home","میرا گھر")}</Link></Button></CardContent></Card>
 </section>
}
