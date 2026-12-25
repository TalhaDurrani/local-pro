"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";

export type ServiceRequestStatus = "pending" | "accepted" | "declined" | "completed" | "cancelled";
export interface ServiceReport {
  request_id: string;
  service_date: string;
  work_description: string;
  cost_pkr: number;
  warranty_until: string | null;
  next_service_date: string | null;
  state: "submitted" | "revision_requested" | "confirmed";
  revision_note: string | null;
  updated_at: string;
  confirmed_at: string | null;
}
export interface ServiceRequest {
  id: string;
  seeker_id: string;
  provider_id: string;
  status: ServiceRequestStatus;
  seeker_lat: number | null;
  seeker_lng: number | null;
  created_at: string;
  started_at: string | null;
  updated_at: string;
  preferred_at: string | null;
  problem_description: string | null;
  service_address: string | null;
  seeker: { id: string; full_name: string; phone: string | null } | null;
  provider: { id: string; full_name: string; phone: string | null } | null;
  equipment: { id: string | null; name: string; category: string; brand_model: string | null } | null;
  report: ServiceReport | null;
  reviewed: boolean;
}
interface Options { userId: string | undefined; role: "user" | "provider" | "superadmin" | undefined; }

// Request data is returned by a participant-scoped RPC. Realtime carries only
// safe metadata; each change triggers a re-read of the authorized projection.
export function useServiceRequests({userId,role}: Options) {
  const [items,setItems] = useState<ServiceRequest[]>([]);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState("");
  const sequence=useRef(0);
  const refresh=useCallback(async()=>{
    if(!userId || !role || role==="superadmin") return;
    const current=++sequence.current;
    const {data,error}=await supabase.rpc("my_service_requests");
    if(current!==sequence.current) return;
    if(error) setError(error.message);
    else {setItems((data??[]) as ServiceRequest[]);setError("");}
    setLoading(false);
  },[userId,role]);
  useEffect(()=>{
    sequence.current++;
    setItems([]);setLoading(true);setError("");
    if(!userId || !role || role==="superadmin"){setLoading(false);return;}
    void refresh();
    const filter=role==="provider"?`provider_id=eq.${userId}`:`seeker_id=eq.${userId}`;
    const channel=supabase.channel(`request-projection-${role}-${userId}`)
      .on("postgres_changes",{event:"*",schema:"public",table:"service_requests",filter},()=>{void refresh();})
      .subscribe(status=>{if(status==="SUBSCRIBED")void refresh();});
    const interval=window.setInterval(()=>{if(document.visibilityState==="visible")void refresh();},30000);
    const focus=()=>{void refresh();};window.addEventListener("focus",focus);
    return()=>{sequence.current++;window.clearInterval(interval);window.removeEventListener("focus",focus);void supabase.removeChannel(channel);};
  },[userId,role,refresh]);
  return {items,loading,error,refresh};
}

export function requestStage(r:ServiceRequest): number {
  if(r.status==="completed")return 3;
  if(r.status==="accepted" && r.started_at)return 2;
  if(r.status==="accepted")return 1;
  return 0;
}
export function requestLabel(r:ServiceRequest): string {
  if(r.status==="completed")return "Completed";
  if(r.status==="declined")return "Declined";
  if(r.status==="cancelled")return "Cancelled";
  if(r.report?.state==="submitted")return "Awaiting confirmation";
  if(r.report?.state==="revision_requested")return "Correction requested";
  if(r.status==="accepted" && r.started_at)return "In progress";
  if(r.status==="accepted")return "Accepted";
  return "Requested";
}
