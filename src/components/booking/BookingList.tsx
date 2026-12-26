"use client";
import {useState,type FormEvent} from "react";
import dynamic from "next/dynamic";
import {Check,CheckCircle2,Clock,MapPin,Phone,Play,ClipboardCheck,RefreshCw,Star,X,Loader2,Wrench} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Card,CardContent} from "@/components/ui/card";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {toast} from "@/hooks/use-toast";
import {localDate} from "@/lib/home-manager";
import {type ServiceRequest,requestLabel} from "@/hooks/useServiceRequests";
import BookingProgress from "./BookingProgress";
import BookingV3Panel from "./BookingV3Panel";
import BookingCalendar from "./BookingCalendar";
import RequestMedia from "./RequestMedia";
import ServiceReportCard from "./ServiceReportCard";
import AudioHelp from "./AudioHelp";
import LeaveReviewDialog from "@/components/reviews/LeaveReviewDialog";

const MapView=dynamic(()=>import("@/components/provider/MapView"),{ssr:false,loading:()=> <div className="h-64 bg-muted rounded-xl animate-pulse"/>});
const WORK_OPTIONS=[["Repaired","مرمت کی"],["Replaced part","پرزہ تبدیل کیا"],["Installed","لگایا"],["Cleaned / serviced","صفائی یا سروس کی"],["Inspected / checked","چیک کیا"]] as const;
function plusDays(date:string,days:number){const t=new Date(date+"T12:00:00");t.setDate(t.getDate()+days);return localDate(t);}
const emptyReport=()=>({date:localDate(),note:"",cost:"",warranty:"",next:""});
const message=(e:unknown)=>typeof e==="object"&&e&&"message" in e?String(e.message):"Please try again.";
const categories=["all","active","history"] as const;
export default function BookingList({items,loading,error,refresh,provider}:{items:ServiceRequest[];loading:boolean;error:string;refresh:()=>void;provider:boolean}){
 const{language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const[filter,setFilter]=useState<typeof categories[number]>(provider?"active":"all");const[busy,setBusy]=useState<string|null>(null);
 const[reportFor,setReportFor]=useState<ServiceRequest|null>(null);const[form,setForm]=useState(emptyReport);
 const[work,setWork]=useState<string[]>([]);const[revisionFor,setRevisionFor]=useState<ServiceRequest|null>(null);const[revision,setRevision]=useState("");
 const[reviewFor,setReviewFor]=useState<ServiceRequest|null>(null);const[mapFor,setMapFor]=useState<string|null>(null);
 const[confirm,setConfirm]=useState<ServiceRequest|null>(null);const[dialogError,setDialogError]=useState("");
 const shown=items.filter(r=>filter==="all"||(filter==="active"?(r.status==="pending"||r.status==="accepted"):!(r.status==="pending"||r.status==="accepted")));
 function label(r:ServiceRequest){const v=requestLabel(r);return ur?(({"Requested":"نئی درخواست","Accepted":"قبول شدہ","In progress":"کام جاری","Awaiting confirmation":"تصدیق کا انتظار","Correction requested":"درستگی مطلوب","Completed":"کام مکمل","Declined":"انکار","Cancelled":"منسوخ"} as Record<string,string>)[v]||v):v;}
 async function action(r:ServiceRequest,a:string){setBusy(r.id);try{const{error}=await supabase.rpc("change_service_request",{p_request_id:r.id,p_action:a});if(error)throw error;refresh();toast({title:tr("Booking updated","درخواست اپ ڈیٹ ہو گئی")});}catch(e){toast({title:tr("Could not update booking","درخواست تبدیل نہیں ہو سکی"),description:message(e),variant:"destructive"});}finally{setBusy(null);}}
 const openReport=(r:ServiceRequest)=>{setDialogError("");setWork([]);setForm(r.report?{date:r.report.service_date,note:r.report.work_description,cost:String(r.report.cost_pkr),warranty:r.report.warranty_until||"",next:r.report.next_service_date||""}:emptyReport());setReportFor(r);};
 async function saveReport(e:FormEvent){e.preventDefault();if(!reportFor)return;setBusy(reportFor.id);setDialogError("");
  try{const cost=Number(form.cost);const notes=[...work,form.note.trim()].filter(Boolean).join(" · ");if(!notes||notes.length>1000)throw new Error(tr("Choose the work done or describe it in up to 1000 characters.","کام منتخب کریں یا تفصیل لکھیں۔"));if(!form.cost.trim()||!Number.isFinite(cost)||cost<0||cost>9999999999.99)throw new Error(tr("Enter the actual charge (0 if free).","اصل رقم درج کریں، مفت ہو تو صفر۔"));
   const{error}=await supabase.rpc("submit_service_report",{p_request_id:reportFor.id,p_service_date:form.date,p_work_description:notes,p_cost_pkr:cost,p_warranty_until:form.warranty||null,p_next_service_date:form.next||null});if(error)throw error;setReportFor(null);refresh();toast({title:tr("Sent for customer confirmation","صارف کو تصدیق کے لیے بھیج دیا")});
  }catch(e){setDialogError(message(e));}finally{setBusy(null);}
 }
 async function revise(e:FormEvent){e.preventDefault();if(!revisionFor)return;setBusy(revisionFor.id);setDialogError("");try{const{error}=await supabase.rpc("request_report_revision",{p_request_id:revisionFor.id,p_reason:revision.trim()});if(error)throw error;setRevisionFor(null);refresh();toast({title:tr("Correction requested","درستگی کی درخواست بھیج دی")});}catch(e){setDialogError(message(e));}finally{setBusy(null);}}
 async function confirmReport(){if(!confirm)return;setBusy(confirm.id);setDialogError("");try{const{error}=await supabase.rpc("confirm_service_report",{p_request_id:confirm.id});if(error)throw error;setConfirm(null);refresh();toast({title:tr("Service confirmed","کام کی تصدیق ہو گئی"),description:confirm.equipment?tr("Linked home history and maintenance date updated.","گھر کا ریکارڈ اپ ڈیٹ ہو گیا۔"):tr("Booking completed.","بکنگ مکمل ہو گئی۔")});}catch(e){setDialogError(message(e));}finally{setBusy(null);}}
 return <section id="bookings" className="scroll-mt-24 space-y-4">
 <div className="flex flex-wrap justify-between gap-2 items-center"><div><h2 className="font-headline font-bold text-2xl">{provider?tr("Your jobs","آپ کے کام"):tr("My bookings","میری بکنگ")}</h2><p className="text-sm text-muted-foreground">{provider?tr("One clear next action for each job.","ہر کام کے لیے ایک آسان اگلا قدم۔"):tr("Track and confirm every service.","ہر خدمت کا ریکارڈ دیکھیں۔")}</p></div><Button variant="outline" size="icon" onClick={refresh} aria-label="Refresh bookings"><RefreshCw className="h-4 w-4"/></Button></div>
 <BookingCalendar provider={provider} version={items.map(r=>r.updated_at).join("|")}/>
 <div className="flex flex-wrap gap-2">{categories.map(f=><Button size="default" variant={filter===f?"default":"outline"} onClick={()=>setFilter(f)} key={f}>{f==="all"?tr("All","تمام"):f==="active"?tr("Active","جاری"):tr("History","پرانے")}</Button>)}</div>
 {loading&&<Loader2 className="h-5 w-5 animate-spin text-primary"/>}
 {error&&<p role="alert" className="text-destructive text-sm">{error}</p>}
 {!loading&&!error&&!shown.length&&<Card><CardContent className="flex flex-col items-center p-8 gap-3 text-center"><Clock className="h-10 w-10 text-muted-foreground"/><p className="font-semibold">{tr("No bookings here yet","ابھی کوئی درخواست نہیں")}</p></CardContent></Card>}
 <div className="grid lg:grid-cols-2 gap-4">{shown.map(r=>{
  const partner=provider?r.seeker:r.provider;const active=r.status==="accepted";const canCancel=(r.status==="pending"||active)&&!r.started_at&&!r.report;
  const canReport=provider&&active&&!!r.started_at&&(!r.report||r.report.state==="revision_requested");
  return <Card key={r.id} id={"booking-"+r.id} className="rounded-2xl scroll-mt-24"><CardContent className="p-4 md:p-5 space-y-4">
   <div className="flex items-start gap-3"><div className="h-12 w-12 rounded-xl bg-primary/10 text-primary grid place-items-center shrink-0"><Wrench className="h-6 w-6"/></div><div className="flex-1 min-w-0"><h3 className="font-bold break-words text-lg">{r.equipment?.name||partner?.full_name||tr("Service request","خدمت کی درخواست")}</h3><p className="text-sm text-muted-foreground">{r.equipment?partner?.full_name:tr("General service","عام خدمت")} {r.equipment?.category&&`· ${r.equipment.category}`}</p><p className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</p></div><Badge variant={r.status==="cancelled"||r.status==="declined"?"destructive":"secondary"}>{label(r)}</Badge></div>
   {r.problem_description&&<div className="rounded-xl bg-muted/50 p-3"><p className="font-semibold whitespace-pre-wrap break-words text-base">{r.problem_description}</p>{r.equipment?.brand_model&&<p className="text-xs text-muted-foreground mt-1">{r.equipment.brand_model}</p>}</div>}
   <RequestMedia requestId={r.id}/>
   {r.preferred_at&&<div className="flex gap-2 items-center text-sm text-muted-foreground"><Clock className="h-4 w-4"/>{tr("Preferred visit","مجوزہ وقت")}: {new Date(r.preferred_at).toLocaleString()}</div>}
   <BookingProgress request={r}/>
   {<AudioHelp urdu={ur} text={`${label(r)}. ${r.problem_description||""}. ${provider&&r.status==="pending"?tr("Accept or decline this job.","درخواست قبول کریں یا انکار کریں۔"):""}`} />}
   {provider&&r.status==="pending"&&<div className="grid grid-cols-2 gap-3"><Button className="h-16 flex-col gap-1 text-base" onClick={()=>void action(r,"accept")} disabled={!!busy}><Check className="h-7 w-7"/>{tr("Accept","قبول کریں")}</Button><Button variant="outline" className="h-16 flex-col gap-1 text-base border-destructive/50 text-destructive" onClick={()=>void action(r,"decline")} disabled={!!busy}><X className="h-7 w-7"/>{tr("Decline","انکار کریں")}</Button></div>}
   {(active||r.status==="completed")&&partner?.phone&&<Button variant="outline" className="h-12 w-full" asChild><a href={`tel:${partner.phone}`}><Phone className="h-5 w-5 me-2"/>{tr("Call","کال کریں")} {partner.full_name}</a></Button>}
   {provider&&active&&r.service_address&&<div className="flex items-center gap-2 text-sm bg-muted/50 rounded-xl p-3"><MapPin className="h-5 w-5 shrink-0"/>{r.service_address}</div>}
   {provider&&active&&r.seeker_lat!=null&&r.seeker_lng!=null&&<><Button variant="outline" className="h-12 w-full" onClick={()=>setMapFor(mapFor===r.id?null:r.id)}><MapPin className="h-5 w-5 me-2"/>{mapFor===r.id?tr("Hide map","نقشہ بند کریں"):tr("Show route","راستہ دیکھیں")}</Button>{mapFor===r.id&&<MapView destLat={r.seeker_lat} destLng={r.seeker_lng} destLabel={tr("Customer","صارف")}/>}</>}
   <BookingV3Panel request={r} provider={provider} refresh={refresh}/>
   {provider&&active&&!r.started_at&&<Button className="w-full h-14 text-lg" disabled={!!busy} onClick={()=>void action(r,"start")}><Play className="h-6 w-6 me-2"/>{tr("Start job","کام شروع کریں")}</Button>}
   {r.report&&<ServiceReportCard report={r.report}/>}
   {canReport&&<Button className="h-14 w-full text-lg" onClick={()=>openReport(r)} disabled={!!busy}><ClipboardCheck className="h-6 w-6 me-2"/>{r.report?tr("Correct report","رپورٹ درست کریں"):tr("Finish · report work","کام مکمل، رپورٹ دیں")}</Button>}
   {provider&&r.report?.state==="submitted"&&<p className="text-center text-sm font-semibold text-primary">{tr("Waiting for customer confirmation","صارف کی تصدیق کا انتظار")}</p>}
   {!provider&&r.report?.state==="submitted"&&<div className="grid grid-cols-1 sm:grid-cols-2 gap-2"><Button className="h-12" onClick={()=>{setConfirm(r);setDialogError("")}}><CheckCircle2 className="h-5 w-5 me-2"/>{tr("Confirm work","کام کی تصدیق")}</Button><Button variant="outline" className="h-12" onClick={()=>{setRevisionFor(r);setRevision("");setDialogError("")}}>{tr("Ask for correction","درستگی کی درخواست")}</Button></div>}
   {!provider&&r.status==="completed"&&!r.reviewed&&<Button variant="outline" className="w-full h-12" onClick={()=>setReviewFor(r)}><Star className="h-5 w-5 me-2"/>{tr("Leave a review","ریٹنگ دیں")}</Button>}
   {!provider&&r.reviewed&&<p className="text-sm text-primary">{tr("Review submitted","ریٹنگ دے دی گئی")}</p>}
   {canCancel&&(!provider||r.status==="accepted")&&<Button variant="ghost" className="w-full text-destructive" disabled={!!busy} onClick={()=>void action(r,"cancel")}>{tr("Cancel booking","بکنگ منسوخ کریں")}</Button>}
  </CardContent></Card>
 })}</div>
 <Dialog open={!!reportFor} onOpenChange={o=>{if(!o&&!busy)setReportFor(null)}}><DialogContent className="max-h-[92vh] overflow-y-auto"><DialogHeader><DialogTitle>{tr("What work did you do?","آپ نے کیا کام کیا؟")}</DialogTitle><DialogDescription>{tr("Choose work, enter actual charges, and send to the customer.","کام منتخب کریں، رقم درج کریں اور صارف کو بھیجیں۔")}</DialogDescription></DialogHeader><form className="space-y-4" onSubmit={saveReport}>
 <div className="grid grid-cols-2 gap-2">{WORK_OPTIONS.map(([en,u])=>{const val=ur?u:en;return <Button key={en} type="button" className="h-14 whitespace-normal" variant={work.includes(val)?"default":"outline"} aria-pressed={work.includes(val)} onClick={()=>setWork(prev=>prev.includes(val)?prev.filter(v=>v!==val):[...prev,val])}>{work.includes(val)&&<Check className="h-4 w-4 me-1"/>}{val}</Button>})}</div>
 <div><Label htmlFor="work-note">{tr("More detail (optional)","مزید تفصیل (اختیاری)")}</Label><Textarea id="work-note" maxLength={1000} value={form.note} onChange={e=>setForm({...form,note:e.target.value})}/></div>
 <div><Label htmlFor="report-cost">{tr("Actual charge (PKR)","اصل رقم (روپے)")}</Label><Input className="h-14 text-xl" type="number" min={0} max="9999999999.99" step=".01" inputMode="decimal" id="report-cost" required value={form.cost} onChange={e=>setForm({...form,cost:e.target.value})}/><Button variant="outline" type="button" className="mt-2" onClick={()=>setForm({...form,cost:"0"})}>{tr("No charge","مفت")}</Button></div>
 <div><Label htmlFor="date-done">{tr("Service date","کام کی تاریخ")}</Label><Input type="date" id="date-done" max={localDate()} required value={form.date} onChange={e=>setForm({...form,date:e.target.value})}/></div>
 <div><Label>{tr("Warranty (optional)","وارنٹی (اختیاری)")}</Label><div className="flex flex-wrap gap-2">{[0,7,30,90].map(n=><Button type="button" variant={form.warranty===(n?plusDays(form.date,n):"")?"default":"outline"} onClick={()=>setForm({...form,warranty:n?plusDays(form.date,n):""})} key={n}>{n?`${n} ${tr("days","دن")}`:tr("None","نہیں")}</Button>)}</div><Input className="mt-2" type="date" aria-label="Warranty until" min={form.date} value={form.warranty} onChange={e=>setForm({...form,warranty:e.target.value})}/></div>
 <div><Label>{tr("Next service reminder","اگلی سروس")}</Label><div className="flex flex-wrap gap-2">{[0,30,90,180].map(n=><Button type="button" variant={form.next===(n?plusDays(form.date,n):"")?"default":"outline"} onClick={()=>setForm({...form,next:n?plusDays(form.date,n):""})} key={n}>{n?`${n} ${tr("days","دن")}`:tr("None","نہیں")}</Button>)}</div><Input className="mt-2" type="date" aria-label="Next service date" min={form.date} value={form.next} onChange={e=>setForm({...form,next:e.target.value})}/></div>
 {dialogError&&<p role="alert" className="text-destructive">{dialogError}</p>}<Button type="submit" className="w-full h-14 text-lg" disabled={!!busy}>{tr("Send report","رپورٹ بھیجیں")}</Button>
 </form></DialogContent></Dialog>
 <Dialog open={!!revisionFor} onOpenChange={o=>{if(!o&&!busy)setRevisionFor(null)}}><DialogContent><DialogHeader><DialogTitle>{tr("Request correction","درستگی کی درخواست")}</DialogTitle><DialogDescription>{tr("Tell the provider what needs changing.","بتائیں کیا درست کرنا ہے۔")}</DialogDescription></DialogHeader><form onSubmit={revise} className="space-y-3"><div className="flex flex-wrap gap-2">{[tr("Wrong charge","غلط رقم"),tr("Work incomplete","کام نامکمل"),tr("Warranty incorrect","وارنٹی غلط")].map(t=><Button type="button" variant={revision===t?"default":"outline"} onClick={()=>setRevision(t)} key={t}>{t}</Button>)}</div><Textarea required maxLength={1000} value={revision} onChange={e=>setRevision(e.target.value)} aria-label={tr("Reason","وجہ")}/>{dialogError&&<p role="alert">{dialogError}</p>}<Button type="submit" disabled={!!busy}>{tr("Send correction","درستگی بھیجیں")}</Button></form></DialogContent></Dialog>
 <Dialog open={!!confirm} onOpenChange={o=>{if(!o&&!busy)setConfirm(null)}}><DialogContent><DialogHeader><DialogTitle>{tr("Confirm completed service?","کیا کام مکمل ہو گیا؟")}</DialogTitle><DialogDescription>{tr("This completes the booking and saves the confirmed cost, warranty and next maintenance date to the linked equipment.","کام مکمل ہو جائے گا اور خرچ، وارنٹی اور اگلی سروس گھر کے ریکارڈ میں محفوظ ہو گی۔")}</DialogDescription></DialogHeader>{confirm?.report&&<ServiceReportCard report={confirm.report}/>} {dialogError&&<p role="alert" className="text-destructive">{dialogError}</p>}<Button className="h-12" disabled={!!busy} onClick={()=>void confirmReport()}>{tr("Yes, confirm","ہاں، تصدیق کریں")}</Button><Button variant="outline" onClick={()=>setConfirm(null)} disabled={!!busy}>{tr("Go back","واپس")}</Button></DialogContent></Dialog>
 {reviewFor&&<LeaveReviewDialog open requestId={reviewFor.id} providerId={reviewFor.provider_id} providerName={reviewFor.provider?.full_name||tr("Provider","کاریگر")} onOpenChange={o=>{if(!o){setReviewFor(null);refresh()}}}/>}
 </section>
}
