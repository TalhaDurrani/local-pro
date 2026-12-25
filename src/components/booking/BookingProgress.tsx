"use client";
import { requestStage, type ServiceRequest } from "@/hooks/useServiceRequests";
import {useAppContext} from "@/context/AppContext";
export default function BookingProgress({request}:{request:ServiceRequest}) {
 const {language}=useAppContext();const stages=language==="ur"?["درخواست","قبول","کام جاری","مکمل"]:["Requested","Accepted","In progress","Completed"];
 if(request.status==="declined"||request.status==="cancelled")return null;
 const current=requestStage(request);
 return <div className="grid grid-cols-4 gap-1.5" aria-label={`Booking progress: ${stages[current]}`}>{stages.map((label,index)=><div key={label} className="space-y-1"><div className={`h-1.5 rounded-full ${index<=current?"bg-primary":"bg-muted"}`}/><p className={`text-[10px] font-medium ${index<=current?"text-primary":"text-muted-foreground"}`}>{label}</p></div>)}</div>
}
