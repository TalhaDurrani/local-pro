"use client";
import { type ServiceReport } from "@/hooks/useServiceRequests";
import { formatPkr } from "@/lib/home-manager";
import { Card, CardContent } from "@/components/ui/card";
import {useAppContext} from "@/context/AppContext";
export default function ServiceReportCard({report}:{report:ServiceReport}) {
 const{language}=useAppContext();const tr=(en:string,ur:string)=>language==="ur"?ur:en;
 return <Card className="border-primary/20 bg-primary/5"><CardContent className="p-4 space-y-3">
 <div className="flex justify-between items-start gap-2"><div><p className="text-xs font-semibold uppercase tracking-wide text-primary">{tr("Service report","سروس رپورٹ")}</p><p className="text-sm text-muted-foreground">{report.service_date}</p></div><p className="font-bold text-lg">{formatPkr(Number(report.cost_pkr))}</p></div>
 <p className="text-sm whitespace-pre-wrap break-words">{report.work_description}</p>
 <div className="grid grid-cols-2 gap-2 text-xs"><div><p className="text-muted-foreground">{tr("Repair warranty","مرمت کی وارنٹی")}</p><p className="font-semibold">{report.warranty_until||tr("Not specified","مقرر نہیں")}</p></div><div><p className="text-muted-foreground">{tr("Next maintenance","اگلی سروس")}</p><p className="font-semibold">{report.next_service_date||tr("Not specified","مقرر نہیں")}</p></div></div>
 {report.state==="revision_requested"&&<p className="text-sm text-destructive"><strong>{tr("Correction:","درستگی:")}</strong> {report.revision_note}</p>}
 <p className="text-xs text-muted-foreground">{tr("Recorded service charge. No payment is processed by ProLocal.","سروس کی درج شدہ رقم۔ پرو لوکل نے ادائیگی نہیں کی۔")}</p></CardContent></Card>
}
