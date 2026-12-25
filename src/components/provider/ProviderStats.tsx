"use client";
import {useCallback,useEffect,useState} from "react";
import {MapPin,Star,Briefcase,Wallet,ShieldCheck,Wifi,Loader2} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {Card,CardContent} from "@/components/ui/card";
import {Switch} from "@/components/ui/switch";
import {toast} from "@/hooks/use-toast";
import {formatPkr,localDate} from "@/lib/home-manager";
import {getGpsPosition,categoryLabel} from "@/lib/service-categories";
import type {ServiceRequest} from "@/hooks/useServiceRequests";
type Stats={category:string;is_online:boolean;services_delivered:number;average_rating:number;is_verified:boolean;location_updated_at:string|null};
export default function ProviderStats({items}:{items:ServiceRequest[]}){
 const{user,language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const[details,setDetails]=useState<Stats|null>(null);const[loading,setLoading]=useState(true);const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 const load=useCallback(async()=>{if(!user?.id)return;const {data,error}=await supabase.from("provider_details").select("category,is_online,services_delivered,average_rating,is_verified,location_updated_at").eq("provider_id",user.id).maybeSingle();if(error)setError(error.message);else{setDetails(data as Stats);setError("")}setLoading(false);},[user?.id]);
 const completed=items.filter(i=>i.status==="completed");const newJobs=items.filter(i=>i.status==="pending").length;const month=localDate().slice(0,7);const value=completed.filter(r=>r.report?.confirmed_at?.slice(0,7)===month).reduce((s,r)=>s+(r.report?.state==="confirmed"?Number(r.report.cost_pkr):0),0);
 const active=items.some(r=>r.status==="accepted"&&r.started_at);
 useEffect(()=>{void load()},[load,completed.length]);
 async function toggle(next:boolean){if(!user)return;setBusy(true);try{const{error}=await supabase.from("provider_details").update({is_online:next}).eq("provider_id",user.id);if(error)throw error;await load();}catch(e:any){toast({title:tr("Update failed","تبدیلی نہیں ہوئی"),description:e.message,variant:"destructive"});}finally{setBusy(false);}}
 async function updateLocation(){setBusy(true);try{const gps=await getGpsPosition();const{error}=await supabase.rpc("set_provider_service_location",{p_lat:gps.lat,p_lng:gps.lng});if(error)throw error;await load();toast({title:tr("GPS updated","لوکیشن اپ ڈیٹ ہو گئی")});}catch(e:any){toast({title:tr("Could not update GPS","لوکیشن دستیاب نہیں"),description:e.message,variant:"destructive"});}finally{setBusy(false);}}
 if(loading)return <Loader2 className="animate-spin"/>;
 if(!details)return <Card><CardContent className="p-4"><p className="text-destructive">{error||tr("Provider profile not found","پروفائل دستیاب نہیں")}</p><Button onClick={load}>{tr("Retry","دوبارہ")}</Button></CardContent></Card>;
 return <div className="space-y-4" id="availability">
 <Card className="bg-primary/5 border-primary/20 rounded-2xl"><CardContent className="p-5 flex items-center flex-wrap gap-4"><div className={`h-12 w-12 grid place-items-center rounded-xl ${details.is_online?"bg-primary text-primary-foreground":"bg-muted"}`}><Wifi className="h-7 w-7"/></div><div className="flex-1"><h2 className="text-base sm:text-xl font-bold">{details.is_online?tr("I am available","میں دستیاب ہوں"):tr("I am offline","میں دستیاب نہیں")}</h2><p className="text-sm text-muted-foreground">{active?tr("Current job is in progress","ایک کام جاری ہے"):details.is_online?tr("Customers can find you","صارف آپ کو تلاش کر سکتے ہیں"):tr("Turn on when ready","دستیاب ہونے پر آن کریں")}</p></div><Switch aria-label={tr("Available for work","کام کے لیے دستیاب")} checked={!!details.is_online} onCheckedChange={toggle} disabled={busy}/></CardContent></Card>
 <Card><CardContent className="p-4 flex flex-wrap items-center gap-3"><div className="flex-1"><p className="font-semibold">{tr("Service location","کام کی لوکیشن")}</p><p className="text-xs text-muted-foreground">{details.location_updated_at?new Date(details.location_updated_at).toLocaleString():tr("Not set. City matching still works.","لوکیشن نہیں ہے۔ شہر سے تلاش ہو سکتی ہے۔")}</p></div><Button className="h-12" onClick={()=>void updateLocation()} disabled={busy}><MapPin className="h-5 w-5 me-1"/>{tr("Update GPS","لوکیشن دیں")}</Button></CardContent></Card>
 <div className="grid grid-cols-2 min-[375px]:grid-cols-3 gap-3">
 {[{icon:Briefcase,label:tr("New jobs","نئے کام"),v:String(newJobs)},{icon:ShieldCheck,label:tr("Jobs done","مکمل کام"),v:String(details.services_delivered||0)},{icon:Star,label:tr("Rating","ریٹنگ"),v:Number(details.average_rating||0)>0?Number(details.average_rating).toFixed(1):"—"}].map(s=><Card key={s.label}><CardContent className="p-3 space-y-2"><s.icon className="text-primary h-5 w-5"/><p className="text-xl font-bold">{s.v}</p><p className="text-xs text-muted-foreground">{s.label}</p></CardContent></Card>)}</div>
 <div id="earnings" className="rounded-3xl bg-gradient-to-br from-[#123b32] to-[#225c48] text-white p-5 scroll-mt-24">
 <p className="text-[10px] uppercase tracking-wider font-bold text-emerald-100 flex items-center gap-2"><Wallet className="h-5 w-5"/>{tr("Confirmed service charges · month","اس ماہ تصدیق شدہ سروس رقم")}</p><h2 className="text-3xl font-bold mt-3">{formatPkr(value)}</h2>
 <p className="text-xs text-emerald-100/90 mt-3">{tr("Recorded work, not gateway payouts.","یہ سروس کا ریکارڈ ہے، ایپ سے ادائیگی نہیں۔")}</p></div>
 <div className="flex items-center gap-2 text-sm"><ShieldCheck className="h-5 w-5 text-primary"/>{categoryLabel(details.category,ur)} · {details.is_verified?tr("Verified","تصدیق شدہ"):tr("Verification pending","تصدیق باقی")}</div>
 </div>
}
