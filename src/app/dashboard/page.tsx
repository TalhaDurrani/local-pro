"use client";
import {Suspense,useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import Link from "next/link";
import {AirVent,CalendarCheck,ChevronRight,Droplet,Loader2,Search,Wrench,Zap,MapPin} from "lucide-react";
import {useAppContext} from "@/context/AppContext";
import Navbar from "@/components/layout/Navbar";
import SeekerFeed from "@/components/dashboard/SeekerFeed";
import ProviderStats from "@/components/provider/ProviderStats";
import BookingList from "@/components/booking/BookingList";
import BookingProgress from "@/components/booking/BookingProgress";
import AudioHelp from "@/components/booking/AudioHelp";
import HomeOverview from "@/components/dashboard/HomeOverview";
import ServicePayments from "@/components/payments/ServicePayments";
import {useServiceRequests,requestLabel} from "@/hooks/useServiceRequests";
import {Button} from "@/components/ui/button";
import {Card,CardContent} from "@/components/ui/card";
import {getGpsPosition} from "@/lib/service-categories";
import {toast} from "@/hooks/use-toast";

export default function DashboardPage(){
 const{user,loading,language,setLocation}=useAppContext();const router=useRouter();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const model=useServiceRequests({userId:user?.id,role:user?.role});
 const[locating,setLocating]=useState(false);
 useEffect(()=>{if(loading)return;if(!user)router.push("/");else if(user.role==="superadmin")router.replace("/admin");},[user,loading,router]);
 if(loading||!user||user.role==="superadmin")return <div className="min-h-screen grid place-items-center"><Loader2 className="h-10 w-10 animate-spin text-primary"/></div>;
 const provider=user.role==="provider";
 const current=model.items.find(r=>r.status==="accepted"||r.status==="pending");
 const goCategory=(c:string)=>router.push(`/dashboard?category=${encodeURIComponent(c)}#services`);
 const nearby=async()=>{setLocating(true);try{const gps=await getGpsPosition();setLocation({...gps,address:user.city});router.push("/dashboard?nearby=1#services");}catch(e:any){toast({title:tr("GPS not available","لوکیشن دستیاب نہیں"),description:e.message});router.push("/dashboard#services");}finally{setLocating(false);}};
 return <div className="min-h-screen bg-background text-foreground"><Navbar/>
 <main className="px-4 pt-6 pb-24 md:px-8 md:py-10 max-w-5xl mx-auto space-y-6">
 <header className="flex items-start justify-between gap-3">
 <div><h1 className="font-headline text-3xl md:text-4xl font-bold tracking-tight">{tr("Welcome","خوش آمدید")}، {user.full_name.split(" ")[0]}.</h1><p className="text-sm text-muted-foreground mt-2">{provider?tr("Manage work, availability and income.","کام، دستیابی اور حساب سنبھالیں۔"):tr("Find trusted help for your home.","اپنے گھر کے لیے قابلِ اعتماد مدد تلاش کریں۔")}</p></div>
 <AudioHelp urdu={ur} text={provider?tr("New jobs, availability, start work and submit report.","نئے کام دیکھیں، دستیابی آن کریں اور کام کی رپورٹ بھیجیں۔"):tr("Choose a service, find nearby professionals, book and check your home.","خدمت منتخب کریں، قریب کے کاریگر تلاش کریں، بک کریں اور اپنے گھر کا ریکارڈ دیکھیں۔")}/>
 </header>
 {provider?<><ProviderStats items={model.items}/><BookingList {...model} provider/></>:<>
 <div className="flex gap-2">
 <Button variant="outline" className="flex-1 justify-start h-12 rounded-2xl" asChild><Link href="/dashboard#services"><Search className="h-5 w-5 me-2"/>{tr("Search services","خدمات تلاش کریں")}<ChevronRight className="h-4 w-4 ms-auto"/></Link></Button>
 <Button onClick={()=>void nearby()} disabled={locating} className="h-12"><MapPin className="h-5 w-5 me-1"/>{tr("Nearby","قریب ترین")}</Button></div>
 <HomeOverview revision={model.items.filter(i=>i.status==="completed").length}/>
 <section className="space-y-3"><div className="flex justify-between items-center"><h2 className="font-headline font-bold text-lg">{tr("Explore services","خدمات دیکھیں")}</h2><Link className="text-sm font-bold text-primary" href="/dashboard#services">{tr("See all","سب دیکھیں")} →</Link></div>
 <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{[{c:"AC Technician",label:tr("AC service","اے سی سروس"),icon:AirVent,color:"bg-emerald-100 text-emerald-800"},{c:"Electrician",label:tr("Electrical","الیکٹریشن"),icon:Zap,color:"bg-amber-100 text-amber-800"},{c:"Plumber",label:tr("Plumbing","پلمبر"),icon:Droplet,color:"bg-sky-100 text-sky-800"},{c:"Home Maintenance",label:tr("Repairs","مرمت"),icon:Wrench,color:"bg-violet-100 text-violet-800"}].map(s=><button key={s.c} onClick={()=>goCategory(s.c)} className="border border-border rounded-2xl bg-card p-4 flex flex-col items-center gap-2 hover:border-primary transition"><span className={`grid place-items-center w-12 h-12 rounded-xl ${s.color}`}><s.icon className="h-6 w-6"/></span><span className="text-sm font-bold">{s.label}</span></button>)}</div></section>
 {current&&<Card><CardContent className="p-4 space-y-3"><div className="flex items-center gap-3"><CalendarCheck className="h-7 w-7 text-primary"/><div className="flex-1"><p className="font-bold">{current.equipment?.name||current.provider?.full_name||tr("Active booking","جاری بکنگ")}</p><p className="text-sm text-muted-foreground">{current.problem_description||requestLabel(current)}</p></div><Button asChild variant="outline" size="sm"><Link href="/dashboard#bookings">{tr("Details","تفصیل")}</Link></Button></div><BookingProgress request={current}/></CardContent></Card>}
 <Suspense fallback={<Loader2 className="animate-spin"/>}><SeekerFeed items={model.items} onRefresh={model.refresh}/></Suspense><BookingList {...model} provider={false}/>
 </>}
 <ServicePayments items={model.items}/>
 </main></div>
}
