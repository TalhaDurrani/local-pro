"use client";
import {useCallback,useEffect,useState,type FormEvent} from "react";
import {Wallet,RefreshCw,CheckCircle2,AlertCircle,Loader2} from "lucide-react";
import {useAppContext} from "@/context/AppContext";
import {supabase} from "@/lib/supabase";
import type {ServiceRequest} from "@/hooks/useServiceRequests";
import {formatPkr} from "@/lib/home-manager";
import {Button} from "@/components/ui/button";
import {Card,CardContent,CardHeader,CardTitle} from "@/components/ui/card";
import {Badge} from "@/components/ui/badge";
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription} from "@/components/ui/dialog";
import {Textarea} from "@/components/ui/textarea";
import {Label} from "@/components/ui/label";
import {toast} from "@/hooks/use-toast";
import AudioHelp from "@/components/booking/AudioHelp";
type Payment={id:string;request_id:string;amount_pkr:number;method:"cash"|"gateway";status:string;created_at:string;cases:{id:string;kind:string;status:string;reason:string;reviewer_note:string|null}[]};
export const paymentLabels:Record<string,[string,string]>={awaiting_cash:["Cash not yet reported","نقد ادائیگی ابھی رپورٹ نہیں ہوئی"],cash_reported:["Customer reports cash paid","صارف نے نقد رقم دینے کی اطلاع دی"],cash_acknowledged:["Both parties acknowledged cash","دونوں نے نقد رقم کی تصدیق کی"],awaiting_gateway:["Waiting for verified gateway receipt","گیٹ وے تصدیق کا انتظار"],gateway_confirmed:["Gateway receipt verified","گیٹ وے رسید تصدیق شدہ"],gateway_failed:["Gateway payment failed","آن لائن ادائیگی ناکام"],gateway_refunded:["Gateway reports full refund","گیٹ وے سے مکمل رقم واپس"]};
export function labelPayment(status:string,urdu:boolean){return paymentLabels[status]?.[urdu?1:0]||status;}
export default function ServicePayments({items}:{items:ServiceRequest[]}){
 const {user,language}=useAppContext();const ur=language==="ur";const tr=(a:string,b:string)=>ur?b:a;
 const [rows,setRows]=useState<Payment[]>([]);const [error,setError]=useState("");const [loading,setLoading]=useState(true);const [busy,setBusy]=useState("");
 const [confirm,setConfirm]=useState<{p?:Payment;request?:ServiceRequest;action:string}|null>(null);
 const [caseFor,setCaseFor]=useState<Payment|null>(null);const [kind,setKind]=useState("payment_issue");const [reason,setReason]=useState("");
 const provider=user?.role==="provider";
 const completed=items.filter(r=>r.status==="completed"&&r.report?.state==="confirmed"&&Number(r.report.cost_pkr)>0);
 const load=useCallback(async()=>{if(!user?.id)return;setLoading(true);const{data,error}=await supabase.rpc("my_service_payments");if(error)setError(error.message);else{setRows(Array.isArray(data)?data as Payment[]:[]);setError("");}setLoading(false)},[user?.id]);
 useEffect(()=>{void load();const focus=()=>void load();window.addEventListener("focus",focus);return()=>window.removeEventListener("focus",focus)},[load]);
 const byRequest=new Map(rows.map(p=>[p.request_id,p]));
 const amount=confirm?.p?.amount_pkr??Number(confirm?.request?.report?.cost_pkr??0);
 async function apply(){if(!confirm)return;setBusy(confirm.p?.id||confirm.request?.id||"payment");setError("");try{
  const result=confirm.action==="begin"?await supabase.rpc("begin_cash_payment",{p_request_id:confirm.request!.id}):await supabase.rpc("record_cash_payment_action",{p_payment_id:confirm.p!.id,p_action:confirm.action});
  if(result.error)throw result.error;setConfirm(null);await load();toast({title:tr("Payment record updated","ادائیگی کا ریکارڈ اپ ڈیٹ ہو گیا")});
 }catch(e:any){setError(e.message||tr("Could not update payment","ادائیگی اپ ڈیٹ نہیں ہوئی"));}finally{setBusy("");}}
 async function openCase(e:FormEvent){e.preventDefault();if(!caseFor)return;setBusy(caseFor.id);setError("");try{const{error}=await supabase.rpc("open_service_payment_case",{p_payment_id:caseFor.id,p_kind:kind,p_reason:reason.trim()});if(error)throw error;setCaseFor(null);await load();toast({title:tr("Support case opened; no money moved","شکایت درج ہو گئی؛ رقم منتقل نہیں ہوئی")});}catch(e:any){setError(e.message||"Case failed")}finally{setBusy("")}}
 return <section id="service-payments" className="space-y-3 scroll-mt-24"><Card className="rounded-2xl"><CardHeader className="flex flex-row items-center justify-between gap-2"><CardTitle className="flex gap-2 items-center"><Wallet className="h-6 w-6 text-primary"/>{tr("Service payments & support","سروس کی ادائیگی اور مدد")}</CardTitle><Button variant="outline" size="icon" aria-label={tr("Refresh payment records","ادائیگی دوبارہ دیکھیں")} onClick={()=>void load()}><RefreshCw className="h-4 w-4"/></Button></CardHeader><CardContent className="space-y-3">
 <p className="text-sm text-muted-foreground">{tr("Cash acknowledgement records what both parties report. It is not a bank transfer or payout. Online payment requires an enabled, verified payment provider.","نقد تصدیق دونوں افراد کی اطلاع کا ریکارڈ ہے، بینک ادائیگی نہیں۔ آن لائن ادائیگی کے لیے تصدیق شدہ گیٹ وے ضروری ہے۔")}</p>
 <AudioHelp urdu={ur} text={tr("Only report money you have actually paid or received. Contact support if anything is wrong.","صرف واقعی دی ہوئی یا وصول شدہ رقم کی تصدیق کریں۔ مشکل ہو تو مدد کی درخواست کریں۔")}/>
 {error&&<p className="text-sm text-destructive" role="alert">{error}</p>}{loading&&<Loader2 className="h-5 w-5 animate-spin"/>}
 {!loading&&!completed.length&&!rows.length&&!error&&<p className="text-muted-foreground text-sm">{tr("No confirmed payable services yet.","ابھی قابل ادائیگی سروس نہیں۔")}</p>}
 {completed.filter(r=>!byRequest.has(r.id)).map(r=><div key={r.id} className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3"><div><p className="font-semibold">{r.equipment?.name||r.problem_description||tr("Completed service","مکمل خدمت")}</p><p className="font-bold">{formatPkr(Number(r.report?.cost_pkr))}</p><p className="text-xs text-muted-foreground">{tr("No payment recorded","ادائیگی درج نہیں")}</p></div>{!provider&&<Button disabled={!!busy} onClick={()=>setConfirm({request:r,action:"begin"})}>{tr("Record cash payment","نقد ادائیگی درج کریں")}</Button>}</div>)}
 {rows.map(p=>{const r=items.find(i=>i.id===p.request_id);return <div key={p.id} className="p-4 border rounded-xl space-y-3"><div className="flex justify-between items-start gap-3"><div><p className="font-semibold">{r?.equipment?.name||r?.problem_description||tr("Service payment","سروس کی ادائیگی")}</p><p className="font-bold text-xl">{formatPkr(Number(p.amount_pkr))}</p></div><Badge variant="outline" className="whitespace-normal max-w-[50%]">{labelPayment(p.status,ur)}</Badge></div>
 {p.status==="awaiting_cash"&&!provider&&<Button disabled={!!busy} className="w-full h-12" onClick={()=>setConfirm({p,action:"report_paid"})}>{tr("I paid the cash amount","میں نے نقد رقم دے دی")}</Button>}
 {p.status==="cash_reported"&&provider&&<Button disabled={!!busy} className="w-full h-12" onClick={()=>setConfirm({p,action:"acknowledge_received"})}><CheckCircle2 className="h-5 w-5 me-2"/>{tr("I actually received this cash","مجھے واقعی نقد رقم مل گئی")}</Button>}
 {p.cases?.map(c=><div className="bg-muted/50 rounded-lg p-2 text-sm" key={c.id}><p>{c.kind==="refund_review"?tr("Refund review","رقم واپسی کا جائزہ"):tr("Payment issue","ادائیگی کی شکایت")} · {c.status}</p><p>{c.reason}</p>{c.reviewer_note&&<p>{c.reviewer_note}</p>}</div>)}
 <Button variant="outline" disabled={!!busy} onClick={()=>{setCaseFor(p);setReason("");setKind("payment_issue");setError("")}}><AlertCircle className="h-4 w-4 me-2"/>{tr("Payment help / dispute","ادائیگی کی شکایت")}</Button></div>})}
 </CardContent></Card>
 <Dialog open={!!confirm} onOpenChange={v=>{if(!v&&!busy)setConfirm(null)}}><DialogContent><DialogHeader><DialogTitle>{tr("Confirm exact cash action","نقد ادائیگی کی تصدیق")}</DialogTitle><DialogDescription>{confirm?.action==="begin"?tr("This opens a cash record only. It does not say cash was paid.","اس سے نقد ادائیگی کا ریکارڈ بنے گا؛ ادائیگی کی تصدیق نہیں۔"):tr("Continue only if you personally paid or received this amount. It is a cash acknowledgement, not a bank receipt.","صرف واقعی دی یا وصول کی گئی رقم کی تصدیق کریں۔ یہ بینک رسید نہیں۔")}</DialogDescription></DialogHeader><p className="text-2xl font-bold">{formatPkr(amount)}</p>{error&&<p className="text-destructive" role="alert">{error}</p>}<Button disabled={!!busy} onClick={()=>void apply()}>{tr("Confirm","تصدیق کریں")}</Button></DialogContent></Dialog>
 <Dialog open={!!caseFor} onOpenChange={v=>{if(!v&&!busy)setCaseFor(null)}}><DialogContent><DialogHeader><DialogTitle>{tr("Payment support case","ادائیگی کی شکایت")}</DialogTitle><DialogDescription>{tr("A review request does not move money or issue a refund.","جائزے کی درخواست سے رقم واپس یا منتقل نہیں ہوتی۔")}</DialogDescription></DialogHeader><form onSubmit={openCase} className="space-y-3"><Label htmlFor="payment-case-kind">{tr("Issue type","مسئلے کی قسم")}</Label><select id="payment-case-kind" className="w-full rounded-md border bg-background p-2" value={kind} onChange={e=>setKind(e.target.value)}><option value="payment_issue">{tr("Payment issue","ادائیگی کی شکایت")}</option>{!provider&&["cash_acknowledged","gateway_confirmed"].includes(caseFor?.status||"")&&<option value="refund_review">{tr("Request refund review","رقم واپسی کا جائزہ")}</option>}</select><Label htmlFor="payment-case-reason">{tr("Reason","وجہ")}</Label><Textarea id="payment-case-reason" value={reason} onChange={e=>setReason(e.target.value)} minLength={4} maxLength={1000} required/>{error&&<p className="text-destructive" role="alert">{error}</p>}<Button disabled={!!busy} type="submit">{tr("Submit case","شکایت درج کریں")}</Button></form></DialogContent></Dialog>
 </section>
}
