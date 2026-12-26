"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import Link from "next/link";
import {Bell,CheckCheck,Inbox} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {DropdownMenu,DropdownMenuContent,DropdownMenuLabel,DropdownMenuSeparator,DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {toast} from "@/hooks/use-toast";
import {checkDevicePush,enableDevicePush,disableDevicePush,type PushState} from "@/lib/push/client";
interface Notice{id:string;user_id:string;kind:string;title:string;body:string|null;ref_id:string|null;created_at:string;read_at:string|null}
const urNotices:Record<string,[string,string]>={
 "New service request":["نئی درخواست","ایک صارف کو آپ کی خدمت چاہیے۔"],
 "Request accepted":["درخواست قبول","کاریگر نے آپ کا کام قبول کر لیا۔"],
 "Request declined":["درخواست مسترد","کاریگر یہ کام نہیں کر سکتا۔"],
 "Job started":["کام شروع","کاریگر نے کام شروع کر دیا۔"],
 "Service report ready":["سروس رپورٹ تیار","کام، رقم اور اگلی سروس کی تفصیلات دیکھیں۔"],
 "Report correction requested":["درستگی کی درخواست","صارف نے رپورٹ درست کرنے کو کہا ہے۔"],
 "Service confirmed":["سروس کی تصدیق","کام مکمل ہو گیا۔ ریٹنگ دیں۔"],
 "Job confirmed":["کام کی تصدیق","صارف نے سروس رپورٹ کی تصدیق کر دی۔"],
 "Booking cancelled":["بکنگ منسوخ","بکنگ منسوخ ہو گئی۔"]
};
export default function NotificationBell(){
 const{user,language}=useAppContext();const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const [items,setItems]=useState<Notice[]>([]);const[unread,setUnread]=useState(0);const[open,setOpen]=useState(false);const[error,setError]=useState("");const[push,setPush]=useState<PushState>("checking");const[pushBusy,setPushBusy]=useState(false);
 const generation=useRef(0);const owner=useRef(user?.id);owner.current=user?.id;
 const label=(n:Notice)=>ur&&urNotices[n.title]?{title:urNotices[n.title][0],body:urNotices[n.title][1]}:n;
 const load=useCallback(async()=>{
  if(!user?.id)return;const current=++generation.current;
  const [notices,total]=await Promise.all([
   supabase.from("notifications").select("id,user_id,kind,title,body,ref_id,created_at,read_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(20),
   supabase.from("notifications").select("id",{count:"exact"}).eq("user_id",user.id).is("read_at",null).limit(0),
  ]);
  if(owner.current!==user.id||current!==generation.current)return;
  if(notices.error||total.error||typeof total.count!=="number")setError("Notifications unavailable");
  else{setItems((notices.data||[]) as Notice[]);setUnread(total.count);setError("");}
 },[user?.id]);
 useEffect(()=>{generation.current++;setItems([]);setUnread(0);if(!user?.id)return;void load();
 const channel=supabase.channel(`notifications-${user.id}`).on("postgres_changes",{event:"INSERT",schema:"public",table:"notifications",filter:`user_id=eq.${user.id}`},payload=>{
 const n=payload.new as Notice;void load();const message=ur&&urNotices[n.title]?{title:urNotices[n.title][0],body:urNotices[n.title][1]}:n;
 if(document.visibilityState==="visible")toast({title:message.title,description:message.body||undefined});
 }).on("postgres_changes",{event:"UPDATE",schema:"public",table:"notifications",filter:`user_id=eq.${user.id}`},()=>void load()).subscribe(status=>{if(status==="SUBSCRIBED")void load()});
 const interval=window.setInterval(()=>{if(document.visibilityState==="visible")void load();},30000);return()=>{generation.current++;clearInterval(interval);void supabase.removeChannel(channel);};},[user?.id,load,ur]);
 useEffect(()=>{if(!user?.id)return;let cancelled=false;setPush("checking");void checkDevicePush(user.id,language).then(state=>{if(!cancelled)setPush(state)});return()=>{cancelled=true};},[user?.id,language]);
 async function togglePush(){if(!user?.id)return;setPushBusy(true);try{
  if(push==="enabled"){const ok=await disableDevicePush();setPush(ok?"off":"error");}
  else setPush(await enableDevicePush(user.id,language));
 }finally{setPushBusy(false)}}
 const pushText:Record<PushState,string>={checking:tr("Checking background notifications…","پس منظر کی اطلاعات چیک ہو رہی ہیں…"),unsupported:tr("Background alerts unsupported in this browser. On iPhone, add ProLocal to your Home Screen first.","اس براؤزر میں پس منظر کی اطلاعات دستیاب نہیں۔ آئی فون پر پہلے پرو لوکل ہوم اسکرین میں شامل کریں۔"),unconfigured:tr("Background delivery has not been configured yet.","پس منظر کی ترسیل ابھی ترتیب نہیں دی گئی۔"),denied:tr("Notifications blocked. Allow notifications in browser settings and reload.","اطلاعات بند ہیں۔ براؤزر سیٹنگ سے اجازت دیں اور دوبارہ لوڈ کریں۔"),off:tr("Get updates even when the app is closed.","ایپ بند ہونے پر بھی اپ ڈیٹس حاصل کریں۔"),enabled:tr("This device is subscribed. Delivery depends on your browser and service availability.","یہ آلہ سبسکرائب ہے۔ ترسیل براؤزر اور سروس کی دستیابی پر منحصر ہے۔"),error:tr("Background alerts could not be confirmed. Try again.","پس منظر کی اطلاعات کی تصدیق نہیں ہوئی۔ دوبارہ کوشش کریں۔")};
 async function mark(ids:string[]|null){if(!user?.id||(ids&&!ids.length))return;let update=supabase.from("notifications").update({read_at:new Date().toISOString()}).eq("user_id",user.id).is("read_at",null);if(ids)update=update.in("id",ids);const {error}=await update;if(error){toast({title:tr("Could not mark notification","اطلاع اپ ڈیٹ نہیں ہوئی"),description:error.message,variant:"destructive"});return;}await load();}
 if(!user)return null;
 return <DropdownMenu open={open} onOpenChange={v=>{setOpen(v);if(v)void load();}}><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="relative" aria-label={tr("Notifications","اطلاعات")}><Bell className="h-5 w-5"/>{unread>0&&<span className="absolute top-0.5 end-0.5 bg-destructive text-destructive-foreground rounded-full px-1 text-[10px]">{unread>9?"9+":unread}</span>}</Button></DropdownMenuTrigger>
 <DropdownMenuContent align="end" className="w-[min(20rem,90vw)] bg-card"><DropdownMenuLabel className="flex justify-between items-center"><span>{tr("Notifications","اطلاعات")}</span>{unread>0&&<Button variant="ghost" size="sm" onClick={()=>void mark(null)}><CheckCheck className="h-4 w-4 me-1"/>{tr("Mark all read","سب پڑھیں")}</Button>}</DropdownMenuLabel><DropdownMenuSeparator/>
 <div className="px-3 py-2 border-b"><p className="text-xs text-muted-foreground" role="status">{pushText[push]}</p>{(push==="off"||push==="enabled"||push==="error")&&<Button variant="outline" size="sm" className="w-full mt-2" disabled={pushBusy} onClick={()=>void togglePush()}>{push==="enabled"?tr("Disable device alerts","موبائل اطلاعات بند کریں"):tr("Enable device alerts","موبائل اطلاعات آن کریں")}</Button>}</div>
 {error&&<p className="p-3 text-sm text-destructive" role="alert">{tr("Could not load notifications","اطلاعات لوڈ نہیں ہوئیں")}</p>}
 {!items.length&&!error?<div className="p-6 text-center grid justify-items-center gap-2 text-muted-foreground"><Inbox className="h-8 w-8"/>{tr("You're all caught up.","کوئی نئی اطلاع نہیں")}</div>:<div className="max-h-80 overflow-y-auto">{items.map(n=>{const m=label(n);return <Link href="/dashboard#bookings" onClick={()=>{void mark([n.id]);setOpen(false)}} className={`block p-3 border-b text-sm ${!n.read_at?"bg-primary/5":""}`} key={n.id}><p className="font-semibold">{m.title}</p><p className="text-xs text-muted-foreground">{m.body}</p><p className="text-[10px] text-muted-foreground">{new Date(n.created_at).toLocaleString()}</p></Link>})}</div>}
 </DropdownMenuContent></DropdownMenu>
}
