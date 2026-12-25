"use client";
import { useEffect,useMemo,useState,type FormEvent } from "react";
import Link from "next/link";
import {useSearchParams} from "next/navigation";
import {ArrowRight,CheckCircle2,Clock,MapPin,Search,ShieldCheck,Star,RefreshCw,Loader2} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {Card,CardContent} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Badge} from "@/components/ui/badge";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle} from "@/components/ui/dialog";
import {toast} from "@/hooks/use-toast";
import AudioHelp from "@/components/booking/AudioHelp";
import {PAKISTAN_DATA} from "@/lib/pakistan-data";
import {equipmentServiceCategory,type EquipmentCategory} from "@/lib/home-manager";
import {SERVICE_CATEGORIES,categoryLabel,getGpsPosition} from "@/lib/service-categories";
import type {ServiceRequest} from "@/hooks/useServiceRequests";

type Provider={id:string;full_name:string;city:string;district:string|null;category:string;average_rating:number;services_delivered:number;is_online:boolean;is_verified:boolean;distance_meters:number|null;review_count:number};
type Profile={id:string;full_name:string;city:string;category:string;average_rating:number;services_delivered:number;is_online:boolean;is_verified:boolean;review_count:number;reviews:{rating:number;comment:string|null;created_at:string}[]};
const field="h-11 w-full border border-input rounded-xl px-3 bg-background text-sm";
const errText=(e:unknown)=>typeof e==="object"&&e&&"message" in e?String(e.message):"Try again.";

export default function SeekerFeed({items,onRefresh}:{items:ServiceRequest[];onRefresh:()=>void}){
 const {user,language,location}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const params=useSearchParams();const equipmentId=params.get("equipment");const initialCategory=params.get("category");const nearbyMode=params.get("nearby");const followProvider=params.get("provider");const followWarranty=params.get("warranty")==="1";
 const [asset,setAsset]=useState<{id:string;name:string;category:EquipmentCategory;brand_model:string|null}|null>(null);
 const [assetError,setAssetError]=useState("");
 const [providers,setProviders]=useState<Provider[]>([]);const [loading,setLoading]=useState(true);const [error,setError]=useState("");
 const [query,setQuery]=useState("");const [term,setTerm]=useState("");
 const [category,setCategory]=useState(initialCategory||"all");const [city,setCity]=useState(user?.city||"all");
 const [gps,setGps]=useState<{lat:number;lng:number}|null>(null);const [locating,setLocating]=useState(false);
 const [online,setOnline]=useState(false);const [verified,setVerified]=useState(false);const [sort,setSort]=useState("recommended");const [reload,setReload]=useState(0);
 const [profile,setProfile]=useState<Profile|null>(null);const [profileLoading,setProfileLoading]=useState(false);const [profileError,setProfileError]=useState("");const [profileOpen,setProfileOpen]=useState(false);
 const [booking,setBooking]=useState<Provider|null>(null);const [description,setDescription]=useState("");const [preferred,setPreferred]=useState("");const [manual,setManual]=useState(false);const [address,setAddress]=useState("");const [bookingGps,setBookingGps]=useState<{lat:number;lng:number}|null>(null);const [bookingError,setBookingError]=useState("");const [busy,setBusy]=useState(false);
 const cities=useMemo(()=>[...new Set(PAKISTAN_DATA.flatMap(p=>p.cities).concat(user?.city?[user.city]:[]))].sort(),[user?.city]);
 const activeIds=new Set(items.filter(i=>i.status==="pending"||i.status==="accepted").map(i=>i.provider_id));
 useEffect(()=>{const timer=setTimeout(()=>setTerm(query.trim()),300);return()=>clearTimeout(timer)},[query]);
 useEffect(()=>{if(initialCategory&&!equipmentId)setCategory(initialCategory)},[initialCategory,equipmentId]);
 useEffect(()=>{if(user?.city)setCity(user.city)},[user?.city]);
 useEffect(()=>{if(nearbyMode==="1"&&location?.lat!=null&&location.lng!=null){setGps({lat:location.lat,lng:location.lng});setSort("distance");}},[nearbyMode,location?.lat,location?.lng]);
 useEffect(()=>{
  let cancelled=false;setAsset(null);setAssetError("");
  if(!equipmentId||!user?.id)return;
  if(!/^[0-9a-f-]{36}$/i.test(equipmentId)){setAssetError("Invalid equipment link.");return;}
  void(async()=>{const{data,error}=await supabase.from("home_equipment").select("id,name,category,brand_model").eq("id",equipmentId).eq("owner_id",user.id).eq("archived",false).maybeSingle();if(cancelled)return;if(error||!data){setAssetError("Equipment unavailable. Return to My Home.");return;}const a=data as NonNullable<typeof asset>;setAsset(a);setCategory(equipmentServiceCategory[a.category]||"all");})();
  return()=>{cancelled=true;};
 },[equipmentId,user?.id]);
 useEffect(()=>{
  let cancelled=false;setLoading(true);setError("");
  void(async()=>{
 if(followProvider){
   const {data,error}=await supabase.rpc("get_public_provider",{p_provider_id:followProvider});
   if(cancelled)return;
   if(error){setError(error.message);setProviders([]);}else if(data){const p=data as Profile;setProviders([{...p,district:null,distance_meters:null}]);}
   setLoading(false);return;
 }
 const {data,error}=await supabase.rpc("search_service_providers",{p_city:gps?null:city==="all"?null:city,p_category:category==="all"?null:category,p_query:term||null,p_lat:gps?.lat??null,p_lng:gps?.lng??null,p_online_only:online,p_verified_only:verified,p_sort:sort});if(cancelled)return;if(error){setError(error.message);setProviders([]);}else setProviders((data||[]) as Provider[]);setLoading(false);})();
  return()=>{cancelled=true;};
 },[city,category,term,gps,online,verified,sort,reload,followProvider]);
 const locate=async(bookingOnly=false)=>{setLocating(true);try{const loc=await getGpsPosition();if(bookingOnly){setBookingGps(loc);setManual(false);setBookingError("");}else{setGps(loc);setSort("distance");} }catch(e){if(bookingOnly){setManual(true);setBookingError(errText(e));}else toast({title:tr("GPS unavailable","لوکیشن دستیاب نہیں"),description:errText(e)});}finally{setLocating(false);}};
 function openBooking(p:Provider){
  if(equipmentId&&asset?.id!==equipmentId)return;
  setBooking(p);setBookingError("");setDescription(followWarranty?tr("Warranty follow-up; please review the earlier repair.","وارنٹی کے بارے میں دوبارہ مرمت کی درخواست۔"):asset?tr(`Service for ${asset.name}`,`${asset.name} کی سروس`):"");setPreferred("");setManual(!gps);setBookingGps(gps);setAddress("");setProfileOpen(false);
 }
 async function submit(e:FormEvent){e.preventDefault();if(!booking)return;setBusy(true);setBookingError("");
  try{
   if(!description.trim())throw new Error(tr("Describe the work needed.","کام کی تفصیل لکھیں۔"));
   const time=preferred?new Date(preferred):null;if(time&&(!Number.isFinite(time.getTime())||time.getTime()<=Date.now()))throw new Error(tr("Select a future preferred time.","مستقبل کا وقت منتخب کریں۔"));
   if(manual&&address.trim().length<5)throw new Error(tr("Enter your full service address.","مکمل پتہ درج کریں۔"));
   if(!manual&&!bookingGps)throw new Error(tr("Use GPS or enter an address.","لوکیشن یا پتہ درج کریں۔"));
   const{error}=await supabase.rpc("request_service",{p_provider_id:booking.id,p_equipment_id:equipmentId||null,p_lat:manual?null:bookingGps?.lat??null,p_lng:manual?null:bookingGps?.lng??null,p_problem_description:description.trim(),p_preferred_at:time?.toISOString()??null,p_service_address:manual?address.trim():null});if(error)throw error;
   setBooking(null);onRefresh();toast({title:tr("Request sent","درخواست بھیج دی گئی")});
  }catch(e){setBookingError(errText(e));}finally{setBusy(false);}
 }
 async function showProfile(p:Provider){setProfileOpen(true);setProfile(null);setProfileError("");setProfileLoading(true);const{data,error}=await supabase.rpc("get_public_provider",{p_provider_id:p.id});if(error)setProfileError(error.message);else setProfile(data as Profile);setProfileLoading(false);}
 const blocked=!!equipmentId&&asset?.id!==equipmentId;
 return <section id="services" className="space-y-4 scroll-mt-24">
 <div className="flex justify-between items-center gap-3"><div><p className="text-[11px] font-bold uppercase tracking-wider text-primary">{tr("Service booking","خدمات کی بکنگ")}</p><h2 className="font-headline text-2xl md:text-3xl font-bold">{tr("Find your local expert.","اپنے علاقے کے ماہر تلاش کریں۔")}</h2><p className="text-sm text-muted-foreground">{tr("Compare distance, availability and customer reviews.","فاصلہ، دستیابی اور جائزے دیکھیں۔")}</p></div><Button variant="outline" size="icon" aria-label="Refresh providers" onClick={()=>setReload(v=>v+1)}><RefreshCw className="h-4 w-4"/></Button></div>
 {equipmentId&&<Card className="border-primary/20 bg-primary/5"><CardContent className="p-4 flex flex-wrap items-center justify-between gap-3"><div><p className="text-xs font-semibold text-primary">{tr("BOOKING FOR YOUR HOME","آپ کے گھر کی بکنگ")}</p><h3 className="font-bold">{asset?.name||assetError||tr("Loading equipment…","آلات لوڈ ہو رہے ہیں")}</h3><p className="text-xs text-muted-foreground">{tr("Only the selected item’s details are shared with your booked provider.","صرف منتخب آلے کی تفصیلات فراہم کی جائیں گی۔")}</p></div><Button asChild size="sm" variant="outline"><Link href="/home">{tr("My Home","میرا گھر")}</Link></Button><Button asChild size="sm" variant="ghost"><Link href="/dashboard#services">{tr("Normal booking","عام بکنگ")}</Link></Button></CardContent></Card>}
 {followProvider?<Card><CardContent className="p-4 flex flex-wrap gap-2 justify-between items-center"><p className="font-semibold">{followWarranty?tr("Warranty follow-up · previous provider","وارنٹی کی درخواست · سابقہ کاریگر"):tr("Rebook previous provider","سابقہ کاریگر دوبارہ بک کریں")}</p><Button asChild variant="outline"><Link href={equipmentId?`/dashboard?equipment=${equipmentId}#services`:"/dashboard#services"}>{tr("Browse other providers","دیگر کاریگر دیکھیں")}</Link></Button></CardContent></Card>:<Card><CardContent className="p-4 space-y-3">
 <div className="relative"><Search className="absolute top-3 left-3 h-5 w-5 text-muted-foreground"/><Input aria-label={tr("Search providers","ماہر تلاش کریں")} className="pl-10 h-12 rounded-xl" placeholder={tr("Search services or professionals","خدمت یا ماہر تلاش کریں")} value={query} onChange={e=>setQuery(e.target.value)}/></div>
 <div className="grid grid-cols-1 sm:grid-cols-3 gap-3"><div><Label htmlFor="service-category">{tr("Category","قسم")}</Label><select className={field} id="service-category" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">{tr("All services","تمام خدمات")}</option>{SERVICE_CATEGORIES.map(c=><option key={c.value} value={c.value}>{ur?c.ur:c.value}</option>)}</select></div>
 <div><Label htmlFor="service-city">{tr("City (fallback)","شہر")}</Label><select id="service-city" className={field} value={city} disabled={!!gps} onChange={e=>setCity(e.target.value)}><option value="all">{tr("All cities","تمام شہر")}</option>{cities.map(c=><option key={c}>{c}</option>)}</select></div>
 <div><Label htmlFor="provider-sort">{tr("Sort","ترتیب")}</Label><select id="provider-sort" className={field} value={sort} onChange={e=>setSort(e.target.value)}><option value="recommended">{tr("Recommended","تجویز کردہ")}</option><option value="distance" disabled={!gps}>{tr("Nearest","قریب ترین")}</option><option value="rating">{tr("Top rated","بہترین ریٹنگ")}</option></select></div></div>
 <div className="flex flex-wrap gap-2">
 <Button variant={gps?"default":"outline"} onClick={()=>gps?(setGps(null),setSort("recommended")):void locate()} disabled={locating}><MapPin className="h-4 w-4 me-1"/>{gps?tr("Switch to city","شہر کے لحاظ سے"):locating?tr("Finding…","تلاش ہو رہی ہے"):tr("Use my GPS","قریب ترین تلاش کریں")}</Button>
 <Button variant={online?"default":"outline"} aria-pressed={online} onClick={()=>setOnline(v=>!v)}>{tr("Available now","ابھی دستیاب")}</Button>
 <Button variant={verified?"default":"outline"} aria-pressed={verified} onClick={()=>setVerified(v=>!v)}><ShieldCheck className="h-4 w-4 me-1"/>{tr("Verified only","صرف تصدیق شدہ")}</Button>
 </div><p className="text-xs text-muted-foreground">{gps?tr("Searching updated GPS locations within 50 km. Switch to city for more results.","۵۰ کلومیٹر کے اندر تازہ لوکیشن تلاش کی جا رہی ہے۔"):tr("City results do not imply GPS distance. Turn on GPS for nearby results.","قریب کے نتائج کے لیے لوکیشن استعمال کریں۔")}</p>
 </CardContent></Card>}
 {error&&<p role="alert" className="text-sm text-destructive">{error} <Button variant="ghost" onClick={()=>setReload(v=>v+1)}>{tr("Retry","دوبارہ")}</Button></p>}
 {loading?<div className="p-12 flex justify-center"><Loader2 className="animate-spin text-primary"/></div>:!providers.length&&!error?<Card><CardContent className="p-6 text-center text-muted-foreground">{tr("No matching professionals. Try a different category, city, or turn off filters.","کوئی ماہر نہیں ملا۔ شہر یا فلٹر تبدیل کریں۔")}</CardContent></Card>:<div className="grid md:grid-cols-2 gap-4">{providers.map(p=><Card key={p.id} className="rounded-2xl"><CardContent className="p-4 space-y-4"><div className="flex items-start gap-3"><div className="h-12 w-12 rounded-xl bg-primary/10 grid place-items-center text-primary font-bold shrink-0">{p.full_name?.split(" ").map(s=>s[0]).slice(0,2).join("").toUpperCase()||"PR"}</div><div className="flex-1 min-w-0"><h3 className="font-bold truncate">{p.full_name}</h3><p className="text-sm text-muted-foreground">{categoryLabel(p.category,ur)}</p>{p.is_verified&&<div className="flex items-center gap-1 text-xs font-medium text-primary"><ShieldCheck className="h-4 w-4"/>{tr("Verified professional","تصدیق شدہ ماہر")}</div>}</div><div className="text-sm font-bold text-right"><p className="flex items-center gap-1"><Star className="h-4 w-4 fill-amber-400 text-amber-500"/>{p.review_count?Number(p.average_rating).toFixed(1):"—"}</p><p className="text-xs text-muted-foreground">{p.review_count||0} {tr("reviews","جائزے")}</p></div></div>
 <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground"><span className="flex items-center gap-1"><MapPin className="h-4 w-4 text-primary"/>{p.distance_meters!=null?`${(p.distance_meters/1000).toFixed(1)} km`:p.city}</span><span className="flex items-center gap-1"><Clock className="h-4 w-4 text-primary"/>{p.is_online?tr("Available now","دستیاب"):tr("Not currently available","فی الحال دستیاب نہیں")}</span><span>{p.services_delivered} {tr("jobs","کام")}</span></div>
 <div className="flex items-center justify-between gap-3 border-t pt-3"><Button variant="ghost" onClick={()=>void showProfile(p)}>{tr("View profile","پروفائل دیکھیں")}</Button><Button disabled={blocked||activeIds.has(p.id)} onClick={()=>openBooking(p)}>{activeIds.has(p.id)?tr("Request active","درخواست جاری"):tr("Book service","بک کریں")} <ArrowRight className="h-4 w-4 ms-1"/></Button></div>
 </CardContent></Card>)}</div>}
 <Dialog open={profileOpen} onOpenChange={setProfileOpen}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{profile?.full_name||tr("Provider profile","ماہر کی پروفائل")}</DialogTitle><DialogDescription>{tr("Public service details and customer reviews.","خدمت کی تفصیلات اور جائزے")}</DialogDescription></DialogHeader>{profileLoading?<Loader2 className="animate-spin"/>:profileError?<p role="alert" className="text-destructive">{profileError}</p>:profile&&<div className="space-y-4"><div className="flex flex-wrap gap-2"><Badge variant="secondary">{categoryLabel(profile.category,ur)}</Badge><Badge variant="outline">{profile.city}</Badge>{profile.is_verified&&<Badge>{tr("Verified","تصدیق شدہ")}</Badge>}</div><p>{profile.services_delivered} {tr("completed jobs","مکمل کام")} · {Number(profile.average_rating).toFixed(1)} ★</p><h3 className="font-bold">{tr("Recent reviews","حالیہ جائزے")}</h3>{profile.reviews.length?profile.reviews.map((r,i)=><div key={i} className="border rounded-xl p-3"><p>{r.rating} ★ · {new Date(r.created_at).toLocaleDateString()}</p><p className="text-sm break-words">{r.comment||tr("No comment","کوئی تبصرہ نہیں")}</p></div>):<p className="text-muted-foreground text-sm">{tr("No reviews yet","ابھی کوئی جائزہ نہیں")}</p>}<Button disabled={blocked||activeIds.has(profile.id)} onClick={()=>{const p=providers.find(v=>v.id===profile.id);if(p)openBooking(p);}}>{tr("Book service","بک کریں")}</Button></div>}</DialogContent></Dialog>
 <Dialog open={!!booking} onOpenChange={v=>{if(!v&&!busy)setBooking(null)}}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{tr("Request service","خدمت کی درخواست")} · {booking?.full_name}</DialogTitle><DialogDescription>{tr("Your provider receives work details. Exact address and contact are released after acceptance.","پتہ اور نمبر درخواست قبول ہونے کے بعد دکھائی دیں گے۔")}</DialogDescription></DialogHeader><form onSubmit={submit} className="space-y-4">
 <AudioHelp urdu={ur} text={tr("Choose the problem, set a GPS location or address, then send the request.","مسئلہ منتخب کریں، لوکیشن یا پتہ دیں اور درخواست بھیجیں۔")}/>
 <div className="grid grid-cols-2 gap-2">{[tr("Not working","خراب ہے"),tr("Water leak","پانی لیک"),tr("Installation","لگوانا ہے"),tr("Maintenance","سروس چاہیے"),tr("Electrical fault","بجلی کا مسئلہ"),tr("Other repair","دیگر مرمت")].map(issue=><Button type="button" key={issue} variant={description===issue?"default":"outline"} className="min-h-11 whitespace-normal" onClick={()=>setDescription(issue)}>{issue}</Button>)}</div>
 <div><Label htmlFor="job-description">{tr("What needs fixing?","کیا کام کروانا ہے؟")}</Label><Textarea id="job-description" maxLength={1000} required value={description} onChange={e=>setDescription(e.target.value)}/></div>
 <div><Label htmlFor="preferred-time">{tr("Preferred visit time (optional)","پسندیدہ وقت (اختیاری)")}</Label><Input type="datetime-local" id="preferred-time" value={preferred} onChange={e=>setPreferred(e.target.value)}/><p className="text-xs text-muted-foreground">{tr("This is a requested time, not a reserved appointment.","یہ مجوزہ وقت ہے، حتمی وقت نہیں۔")}</p></div>
 <div className="flex gap-2 flex-wrap"><Button type="button" variant={!manual?"default":"outline"} disabled={locating} onClick={()=>void locate(true)}><MapPin className="h-4 w-4 me-1"/>{tr("Use GPS","لوکیشن بھیجیں")}</Button><Button type="button" variant={manual?"default":"outline"} onClick={()=>setManual(true)}>{tr("Enter address","پتہ لکھیں")}</Button></div>
 {manual?<div><Label htmlFor="service-address">{tr("Service address","خدمت کا پتہ")}</Label><Textarea id="service-address" required minLength={5} maxLength={250} value={address} onChange={e=>setAddress(e.target.value)}/></div>:<p className="text-sm text-primary">{bookingGps?tr("GPS location ready","لوکیشن تیار ہے"):tr("Choose GPS or address","لوکیشن یا پتہ منتخب کریں")}</p>}
 {bookingError&&<p role="alert" className="text-sm text-destructive">{bookingError}</p>}<Button type="submit" className="w-full h-12" disabled={busy||blocked}>{busy?tr("Sending…","بھیجا جا رہا ہے"):tr("Send request","درخواست بھیجیں")}</Button></form></DialogContent></Dialog>
 </section>
}
