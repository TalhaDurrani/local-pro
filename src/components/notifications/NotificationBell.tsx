"use client";
import {useCallback,useEffect,useState} from "react";
import Link from "next/link";
import {Bell,CheckCheck,Inbox} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {DropdownMenu,DropdownMenuContent,DropdownMenuLabel,DropdownMenuSeparator,DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {toast} from "@/hooks/use-toast";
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
 const [items,setItems]=useState<Notice[]>([]);const[open,setOpen]=useState(false);const[error,setError]=useState("");const[permission,setPermission]=useState<NotificationPermission|null>(null);
 const label=(n:Notice)=>ur&&urNotices[n.title]?{title:urNotices[n.title][0],body:urNotices[n.title][1]}:n;
 const load=useCallback(async()=>{if(!user?.id)return;const{data,error}=await supabase.from("notifications").select("id,user_id,kind,title,body,ref_id,created_at,read_at").eq("user_id",user.id).order("created_at",{ascending:false}).limit(20);if(error)setError(error.message);else{setItems((data||[]) as Notice[]);setError("");}},[user?.id]);
 useEffect(()=>{setItems([]);if(!user?.id)return;void load();if("Notification" in window)setPermission(Notification.permission);
 const channel=supabase.channel(`notifications-${user.id}`).on("postgres_changes",{event:"INSERT",schema:"public",table:"notifications",filter:`user_id=eq.${user.id}`},payload=>{
 const n=payload.new as Notice;setItems(prev=>[n,...prev.filter(i=>i.id!==n.id)].slice(0,20));const message=ur&&urNotices[n.title]?{title:urNotices[n.title][0],body:urNotices[n.title][1]}:n;
 if(document.visibilityState!=="visible"&&"Notification" in window&&Notification.permission==="granted"){try{new Notification(message.title,{body:message.body??undefined,tag:n.id});}catch{}}
 else toast({title:message.title,description:message.body||undefined});
 }).on("postgres_changes",{event:"UPDATE",schema:"public",table:"notifications",filter:`user_id=eq.${user.id}`},()=>void load()).subscribe();
 const interval=window.setInterval(()=>{if(document.visibilityState==="visible")void load();},30000);return()=>{clearInterval(interval);void supabase.removeChannel(channel);};},[user?.id,load,ur]);
 const unread=items.filter(n=>!n.read_at).length;
 async function mark(ids:string[]){if(!ids.length)return;const {error}=await supabase.from("notifications").update({read_at:new Date().toISOString()}).in("id",ids);if(error){toast({title:tr("Could not mark notification","اطلاع اپ ڈیٹ نہیں ہوئی"),description:error.message,variant:"destructive"});return;}await load();}
 if(!user)return null;
 return <DropdownMenu open={open} onOpenChange={v=>{setOpen(v);if(v)void load();}}><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="relative" aria-label={tr("Notifications","اطلاعات")}><Bell className="h-5 w-5"/>{unread>0&&<span className="absolute top-0.5 end-0.5 bg-destructive text-destructive-foreground rounded-full px-1 text-[10px]">{unread>9?"9+":unread}</span>}</Button></DropdownMenuTrigger>
 <DropdownMenuContent align="end" className="w-[min(20rem,90vw)] bg-card"><DropdownMenuLabel className="flex justify-between items-center"><span>{tr("Notifications","اطلاعات")}</span>{unread>0&&<Button variant="ghost" size="sm" onClick={()=>void mark(items.filter(n=>!n.read_at).map(n=>n.id))}><CheckCheck className="h-4 w-4 me-1"/>{tr("Mark all read","سب پڑھیں")}</Button>}</DropdownMenuLabel><DropdownMenuSeparator/>
 {permission==="default"&&<Button variant="ghost" size="sm" className="w-full" onClick={()=>void Notification.requestPermission().then(setPermission)}>{tr("Enable device alerts","موبائل اطلاعات آن کریں")}</Button>}
 {error&&<p className="p-3 text-sm text-destructive" role="alert">{tr("Could not load notifications","اطلاعات لوڈ نہیں ہوئیں")}</p>}
 {!items.length&&!error?<div className="p-6 text-center grid justify-items-center gap-2 text-muted-foreground"><Inbox className="h-8 w-8"/>{tr("You're all caught up.","کوئی نئی اطلاع نہیں")}</div>:<div className="max-h-80 overflow-y-auto">{items.map(n=>{const m=label(n);return <Link href="/dashboard#bookings" onClick={()=>{void mark([n.id]);setOpen(false)}} className={`block p-3 border-b text-sm ${!n.read_at?"bg-primary/5":""}`} key={n.id}><p className="font-semibold">{m.title}</p><p className="text-xs text-muted-foreground">{m.body}</p><p className="text-[10px] text-muted-foreground">{new Date(n.created_at).toLocaleString()}</p></Link>})}</div>}
 </DropdownMenuContent></DropdownMenu>
}
