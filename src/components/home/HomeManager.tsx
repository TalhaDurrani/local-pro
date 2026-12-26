"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, CheckCircle2, ClipboardList, Home, Loader2, Plus, RefreshCw, Wrench, Wallet } from "lucide-react";
import {useAppContext} from "@/context/AppContext";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EQUIPMENT_CATEGORIES, type Equipment, type EquipmentCategory, type EquipmentRequest, type ServiceRecord, formatPkr, localDate, reminderStatus } from "@/lib/home-manager";
import { toast } from "@/hooks/use-toast";
import FamilySharing from "@/components/home/FamilySharing";

const blankEquipment = { name: "", category: "AC" as EquipmentCategory, brand_model: "", purchase_date: "", warranty_until: "", next_service_date: "" };
const blankRecord = () => ({ service_date: localDate(), description: "", cost_pkr: "", warranty_until: "", next_service_date: "", request_id: "" });
const fieldClass = "flex flex-col gap-1.5";
const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
const errorMessage = (e: unknown) => typeof e === "object" && e && "message" in e ? String(e.message) : "Please try again.";

export default function HomeManager({ userId }: { userId: string }) {
  const {language}=useAppContext(); const ur=language==="ur"; const tr=(en:string,u:string)=>ur?u:en;
  const eqLabel=(c:string)=>ur?({"AC":"اے سی","Electrical":"بجلی","UPS / Solar":"یو پی ایس / سولر","Plumbing":"پلمبنگ","Appliance":"گھریلو آلات","Other":"دیگر"} as Record<string,string>)[c]||c:c;
  const [home, setHome] = useState<{ name: string } | null>(null);
  const [homeName, setHomeName] = useState(tr("My Home","میرا گھر"));
  const [equipment, setEquipment] = useState<Equipment[]>([]);
  const [records, setRecords] = useState<ServiceRecord[]>([]);
  const [links, setLinks] = useState<EquipmentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [equipmentOpen, setEquipmentOpen] = useState(false);
  const [editing, setEditing] = useState<Equipment | null>(null);
  const [assetForm, setAssetForm] = useState(blankEquipment);
  const [recordOpen, setRecordOpen] = useState(false);
  const [recordForm, setRecordForm] = useState(blankRecord);
  const [showArchived, setShowArchived] = useState(false);
  const [editingHome, setEditingHome] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [h, e, r, l] = await Promise.all([
        supabase.from("homes").select("name").eq("owner_id", userId).maybeSingle(),
        supabase.from("home_equipment").select("*").eq("owner_id", userId).order("created_at", { ascending: false }),
        supabase.from("home_service_records").select("id, equipment_id, request_id, service_date, description, cost_pkr, warranty_until").eq("owner_id", userId).order("service_date", { ascending: false }),
        supabase.from("home_equipment_requests").select("request_id, equipment_id, request:service_requests(id,status,created_at,provider_id)").eq("owner_id", userId),
      ]);
      for (const response of [h, e, r, l]) if (response.error) throw response.error;
      setHome(h.data ?? null);
      if (h.data) setHomeName(h.data.name);
      setEquipment((e.data ?? []) as Equipment[]);
      setRecords((r.data ?? []) as ServiceRecord[]);
      setLinks((l.data ?? []).map(row => ({
        ...row, request: Array.isArray(row.request) ? row.request[0] ?? null : row.request,
      })) as EquipmentRequest[]);
    } catch (e) { setError(errorMessage(e)); }
    finally { setLoading(false); }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = useMemo(() => equipment.filter(e => !e.archived), [equipment]);
  const selected = equipment.find(e => e.id === selectedId) ?? null;
  const attention = active.filter(e => ["overdue", "due-soon"].includes(reminderStatus(e.next_service_date)));
  const currentMonth = localDate().slice(0, 7);
  const monthSpend = records.filter(r => r.service_date.startsWith(currentMonth)).reduce((total, r) => total + Number(r.cost_pkr), 0);
  const totalSpend = records.reduce((total, r) => total + Number(r.cost_pkr), 0);
  const selectedRecords = records.filter(r => r.equipment_id === selectedId);
  const selectedLinks = links.filter(l => l.equipment_id === selectedId && l.request);
  const completedUnlogged = selectedLinks.filter(l => l.request?.status === "completed" && !records.some(r => r.request_id === l.request_id));

  async function saveHome(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const response = home
        ? await supabase.from("homes").update({ name: homeName.trim() }).eq("owner_id", userId)
        : await supabase.from("homes").insert({ owner_id: userId, name: homeName.trim() });
      if (response.error) throw response.error;
      setEditingHome(false);
      await load();
      toast({ title: "Home saved" });
    } catch (e) { toast({ title: "Unable to save home", description: errorMessage(e), variant: "destructive" }); }
    finally { setBusy(false); }
  }

  function openAsset(asset: Equipment | null = null) {
    setEditing(asset);
    setAssetForm(asset ? {
      name: asset.name, category: asset.category, brand_model: asset.brand_model || "",
      purchase_date: asset.purchase_date || "", warranty_until: asset.warranty_until || "",
      next_service_date: asset.next_service_date || "",
    } : { ...blankEquipment });
    setEquipmentOpen(true);
  }

  async function saveEquipment(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const payload = {
      name: assetForm.name.trim(), category: assetForm.category,
      brand_model: assetForm.brand_model.trim() || null,
      purchase_date: assetForm.purchase_date || null,
      warranty_until: assetForm.warranty_until || null,
      next_service_date: assetForm.next_service_date || null,
    };
    try {
      const response = editing
        ? await supabase.from("home_equipment").update(payload).eq("id", editing.id).eq("owner_id", userId)
        : await supabase.from("home_equipment").insert({ ...payload, owner_id: userId });
      if (response.error) throw response.error;
      setEquipmentOpen(false);
      await load();
      toast({ title: "Equipment saved" });
    } catch (e) { toast({ title: "Unable to save equipment", description: errorMessage(e), variant: "destructive" }); }
    finally { setBusy(false); }
  }

  async function archive(asset: Equipment) {
    setBusy(true);
    try {
      const { error } = await supabase.from("home_equipment").update({ archived: !asset.archived }).eq("id", asset.id).eq("owner_id", userId);
      if (error) throw error;
      await load();
      toast({ title: asset.archived ? "Equipment restored" : "Equipment archived", description: "Service history is preserved." });
    } catch (e) { toast({ title: "Unable to update equipment", description: errorMessage(e), variant: "destructive" }); }
    finally { setBusy(false); }
  }

  function openRecord(asset: Equipment, requestId = "") {
    setSelectedId(asset.id);
    setRecordForm({ ...blankRecord(), request_id: requestId, next_service_date: asset.next_service_date || "" });
    setRecordOpen(true);
  }

  async function saveRecord(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      const cost = Number(recordForm.cost_pkr);
      if (!recordForm.cost_pkr.trim() || !Number.isFinite(cost) || cost < 0) throw new Error("Enter a valid cost, or 0 if free.");
      const { error } = await supabase.rpc("record_home_service", {
        p_equipment_id: selected.id,
        p_request_id: recordForm.request_id || null,
        p_service_date: recordForm.service_date,
        p_description: recordForm.description.trim(),
        p_cost_pkr: cost,
        p_warranty_until: recordForm.warranty_until || null,
        p_next_service_date: recordForm.next_service_date || null,
      });
      if (error) throw error;
      setRecordOpen(false);
      await load();
      toast({ title: "Service record saved", description: "Maintenance history and next due date updated." });
    } catch (e) { toast({ title: "Unable to save service record", description: errorMessage(e), variant: "destructive" }); }
    finally { setBusy(false); }
  }

  if (loading && !home && !error) return <main className="grid place-items-center min-h-[60vh]"><Loader2 className="animate-spin" aria-label="Loading home" /></main>;
  return <main className="max-w-6xl mx-auto px-4 py-8 md:px-8 md:py-12 space-y-8">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="ghost" asChild><Link href="/dashboard"><ArrowLeft className="h-4 w-4 me-2" />{tr(" Dashboard"," ڈیش بورڈ")}</Link></Button>
      <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="h-4 w-4 me-2" />{tr(" Refresh"," تازہ کریں")}</Button>
    </div>
    <header className="rounded-3xl border bg-card p-6 md:p-8 space-y-3">
      <div className="flex items-center gap-2 text-accent font-bold text-sm"><Home className="h-5 w-5" />{tr(" DIGITAL HOME MANAGER"," گھر کی دیکھ بھال")}</div>
      <h1 className="font-headline text-3xl md:text-5xl font-bold">{home?.name || tr("My Home","میرا گھر")}</h1>
      <p className="max-w-2xl text-muted-foreground">{tr("Keep your appliances, repair history, costs and upcoming maintenance in one private place.","اپنے آلات، مرمت، اخراجات اور اگلی سروس کا نجی ریکارڈ رکھیں۔")}</p>
      {home && <Button variant="outline" size="sm" onClick={() => setEditingHome(!editingHome)}>{tr("Rename home","گھر کا نام بدلیں")}</Button>}
    </header>
    {error && <Card className="border-destructive"><CardContent className="p-4 space-y-2" role="alert"><p>Home Manager could not load: {error}</p><Button onClick={load} variant="outline">{tr("Try again","دوبارہ کوشش کریں")}</Button></CardContent></Card>}

    {(!home && !error) || editingHome ? <Card><CardHeader><CardTitle>{home ? tr("Rename your home","گھر کا نام بدلیں") : tr("Create your home","میرا گھر بنائیں")}</CardTitle></CardHeader><CardContent>
      <form className="flex flex-col sm:flex-row gap-3 sm:items-end" onSubmit={saveHome}>
        <div className={fieldClass + " flex-1"}><Label htmlFor="home-name">{tr("Home name","گھر کا نام")}</Label><Input id="home-name" required maxLength={80} value={homeName} onChange={e => setHomeName(e.target.value)} placeholder="e.g. Family Home" /></div>
        <Button type="submit" disabled={busy || !homeName.trim()}>{busy ? tr("Saving...","محفوظ ہو رہا ہے") : tr("Save home","گھر محفوظ کریں")}</Button>
      </form>
      <p className="text-xs text-muted-foreground mt-3">{tr("No extra address is required. Your records remain private unless you explicitly authorize limited family sharing.","اضافی پتہ درکار نہیں۔ آپ کے ریکارڈ نجی ہیں، سوائے محدود رسائی کی آپ کی اجازت کے۔")}</p>
    </CardContent></Card> : null}

    <FamilySharing hasHome={!!home} userId={userId} />

    {home && !error && <>
      <section className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        {[{ icon: Wrench, label: tr("Equipment","آلات"), value: active.length }, { icon: CalendarClock, label: tr("Due within 14 days / overdue","۱۴ دن کے اندر سروس"), value: attention.length }, { icon: Wallet, label: tr("This month’s expenses","اس ماہ کے اخراجات"), value: formatPkr(monthSpend) }].map(s =>
          <Card key={s.label} className="last:col-span-2 sm:last:col-span-1"><CardContent className="p-4 md:p-5 space-y-2"><s.icon className="h-5 w-5 text-accent" /><p className="text-sm text-muted-foreground">{s.label}</p><p className="text-2xl font-bold">{s.value}</p></CardContent></Card>
        )}
      </section>
      <section className="space-y-3"><h2 className="text-xl font-bold flex items-center gap-2"><CalendarClock className="h-5 w-5" />{tr(" Maintenance reminders"," سروس یاد دہانی")}</h2>
        {attention.length ? <div className="grid sm:grid-cols-2 gap-3">{attention.map(a => <Card key={a.id}><CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-semibold">{a.name}</p><p className="text-sm text-muted-foreground">{tr("Due","مقررہ")} {a.next_service_date}</p></div><Badge variant={reminderStatus(a.next_service_date) === "overdue" ? "destructive" : "secondary"}>{reminderStatus(a.next_service_date) === "overdue" ? tr("Overdue","تاخیر") : tr("Due soon","جلد سروس")}</Badge>
          <Button size="sm" asChild><Link href={`/dashboard?equipment=${a.id}#services`}>{tr("Book service","خدمت بک کریں")}</Link></Button>
        </CardContent></Card>)}</div> : <Card><CardContent className="p-5 flex items-center gap-3"><CheckCircle2 className="text-accent h-5 w-5 shrink-0" /><p className="text-muted-foreground text-sm">{tr("No upcoming or overdue service reminders. Set a next service date on any item.","کوئی آنے والی یا تاخیر والی سروس نہیں۔ آلے کی اگلی سروس کی تاریخ مقرر کریں۔")}</p></CardContent></Card>}
        <p className="text-xs text-muted-foreground">{tr("Reminders appear here when you open the app. Email and phone alerts are not enabled in this version.","یاد دہانی ایپ کھولنے پر یہاں دکھائی دے گی۔ ای میل اور فون الرٹس ابھی دستیاب نہیں۔")}</p>
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-xl font-bold">{tr("My equipment","میرے آلات")}</h2><Button onClick={() => openAsset()}><Plus className="h-4 w-4 me-2" />{tr(" Add equipment"," آلہ شامل کریں")}</Button></div>
        <Button variant="ghost" size="sm" onClick={() => setShowArchived(!showArchived)}>{showArchived ? tr("Hide archived equipment","محفوظ آلات چھپائیں") : tr("Show archived equipment","محفوظ آلات دکھائیں")}</Button>
        {equipment.filter(a => showArchived || !a.archived).length === 0 && <Card><CardContent className="p-8 text-center text-muted-foreground">{tr("Add your first AC, UPS, appliance or water motor to get started.","اپنا پہلا اے سی، یو پی ایس، گھریلو آلہ یا واٹر موٹر شامل کریں۔")}</CardContent></Card>}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {equipment.filter(a => showArchived || !a.archived).map(a => <Card key={a.id} className={a.id === selectedId ? "border-accent" : ""}><CardContent className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-2"><Wrench className="text-accent h-5 w-5" /><Badge variant="outline">{a.archived ? tr("Archived","محفوظ شدہ") : eqLabel(a.category)}</Badge></div>
            <div><h3 className="font-bold text-lg break-words">{a.name}</h3><p className="text-sm text-muted-foreground">{a.brand_model || tr("Model not set","ماڈل درج نہیں")}</p></div>
            <dl className="text-sm space-y-1"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tr("Next service","اگلی سروس")}</dt><dd>{a.next_service_date || tr("Not set","درج نہیں")}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{tr("Warranty until","وارنٹی تک")}</dt><dd>{a.warranty_until || tr("Not set","درج نہیں")}</dd></div></dl>
            <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => setSelectedId(a.id)}>{tr("View history","ریکارڈ دیکھیں")}</Button><Button variant="ghost" size="sm" onClick={() => openAsset(a)}>{tr("Edit","بدلیں")}</Button>
              {!a.archived && <Button asChild size="sm"><Link href={`/dashboard?equipment=${a.id}#services`}>{tr("Book service","خدمت بک کریں")}</Link></Button>}
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => archive(a)}>{a.archived ? tr("Restore","بحال کریں") : tr("Archive","محفوظ کریں")}</Button>
            </div></CardContent></Card>)}
        </div>
      </section>

      <section className="space-y-3"><div className="flex flex-wrap justify-between items-center gap-2"><h2 className="text-xl font-bold flex items-center gap-2"><ClipboardList className="h-5 w-5" /> {tr("Service history","سروس ریکارڈ")}{selected ? ` · ${selected.name}` : ""}</h2>
        {selected && <div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => setSelectedId(null)}>{tr("All history","تمام ریکارڈ")}</Button>{!selected.archived && <Button size="sm" onClick={() => openRecord(selected)}>{tr("Log service","سروس درج کریں")}</Button>}</div>}
      </div>
      {selected && selectedLinks.length > 0 && <Card><CardHeader><CardTitle className="text-base">{tr("Linked ProLocal bookings","متعلقہ پرو لوکل بکنگ")}</CardTitle></CardHeader><CardContent className="space-y-2">{selectedLinks.map(l => <div key={l.request_id} className="flex items-center justify-between gap-3 py-2 border-b last:border-b-0">
        <span className="text-sm">{l.request?.created_at.slice(0,10)} · <Badge variant="secondary">{l.request?.status}</Badge></span>
        {completedUnlogged.some(c => c.request_id === l.request_id) && !selected.archived && <Button size="sm" onClick={() => openRecord(selected,l.request_id)}>{tr("Record completed job","مکمل کام درج کریں")}</Button>}
      </div>)}</CardContent></Card>}
      {selected&&selectedRecords.length>=3&&<Card className="border-amber-300"><CardContent className="p-4"><p className="font-semibold">{tr("Repeated service recorded","بار بار سروس کا ریکارڈ")}</p><p className="text-sm text-muted-foreground">{selectedRecords.length} {tr("service records","سروس ریکارڈ")} · {formatPkr(selectedRecords.reduce((n,r)=>n+Number(r.cost_pkr),0))}. {tr("Ask a professional whether continued repair is worthwhile.","ماہر سے پوچھیں کہ مزید مرمت فائدہ مند ہے یا نہیں۔")}</p></CardContent></Card>}
      <Card><CardContent className="p-5 space-y-4"><div className="flex items-center justify-between gap-2"><span className="text-muted-foreground text-sm">{tr("Recorded lifetime expenses","کل درج شدہ اخراجات")}</span><strong>{formatPkr(selected ? selectedRecords.reduce((sum,r) => sum+Number(r.cost_pkr),0) : totalSpend)}</strong></div>
        {(selected ? selectedRecords : records).length === 0 ? <p className="text-sm text-muted-foreground">{tr("No service records yet. Select an item and log its first service.","ابھی سروس ریکارڈ نہیں۔ آلہ منتخب کرکے سروس درج کریں۔")}</p> : (selected ? selectedRecords : records).map(r => <div key={r.id} className="border-t pt-3 space-y-1">
          <div className="flex justify-between gap-3"><p className="font-semibold">{equipment.find(a => a.id === r.equipment_id)?.name || tr("Equipment","آلہ")}</p><strong className="shrink-0">{formatPkr(Number(r.cost_pkr))}</strong></div>
          <p className="text-xs text-muted-foreground">{r.service_date}{r.request_id ? tr(" · Linked ProLocal booking"," · پرو لوکل بکنگ") : tr(" · Manual record"," · دیگر ریکارڈ")}</p><p className="text-sm whitespace-pre-wrap break-words">{r.description}</p>
          {r.warranty_until && <div className="flex flex-wrap gap-2 items-center"><p className="text-xs text-muted-foreground">{tr("Service warranty until","سروس وارنٹی")} {r.warranty_until}</p>{r.warranty_until>=localDate()&&<Badge variant="secondary">{tr("Within warranty period","وارنٹی کا وقت باقی")}</Badge>}</div>}
          {r.request_id && links.find(l=>l.request_id===r.request_id)?.request?.provider_id && !equipment.find(e=>e.id===r.equipment_id)?.archived && <Button size="sm" variant="outline" asChild><Link href={`/dashboard?equipment=${r.equipment_id}&provider=${links.find(l=>l.request_id===r.request_id)?.request?.provider_id}${r.warranty_until&&r.warranty_until>=localDate()?"&warranty=1":""}#services`}>{r.warranty_until&&r.warranty_until>=localDate()?tr("Ask about warranty","وارنٹی کے بارے میں پوچھیں"):tr("Rebook provider","کاریگر دوبارہ بک کریں")}</Link></Button>}
        </div>)}</CardContent></Card>
      </section>
    </>}

    <Dialog open={equipmentOpen} onOpenChange={setEquipmentOpen}><DialogContent className="max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{editing ? tr("Edit equipment","آلہ بدلیں") : tr("Add equipment","آلہ شامل کریں")}</DialogTitle><DialogDescription>{tr("Use the name you recognize, e.g. Bedroom AC.","آلے کا پہچانا جانے والا نام لکھیں، مثلاً بیڈ روم اے سی۔")}</DialogDescription></DialogHeader>
      <form className="space-y-3" onSubmit={saveEquipment}>
        <div className={fieldClass}><Label htmlFor="asset-name">{tr("Equipment name","آلے کا نام")}</Label><Input id="asset-name" required maxLength={100} value={assetForm.name} onChange={e => setAssetForm({...assetForm,name:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="asset-category">{tr("Category","قسم")}</Label><select className={selectClass} id="asset-category" value={assetForm.category} onChange={e => setAssetForm({...assetForm,category:e.target.value as EquipmentCategory})}>{EQUIPMENT_CATEGORIES.map(c => <option key={c} value={c}>{eqLabel(c)}</option>)}</select></div>
        <div className={fieldClass}><Label htmlFor="model">{tr("Brand / model (optional)","برانڈ / ماڈل (اختیاری)")}</Label><Input id="model" maxLength={150} value={assetForm.brand_model} onChange={e => setAssetForm({...assetForm,brand_model:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="purchase">{tr("Purchase date","خریداری کی تاریخ")}</Label><Input type="date" id="purchase" value={assetForm.purchase_date} onChange={e => setAssetForm({...assetForm,purchase_date:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="equipment-warranty">{tr("Equipment warranty until","آلے کی وارنٹی تک")}</Label><Input type="date" id="equipment-warranty" value={assetForm.warranty_until} onChange={e => setAssetForm({...assetForm,warranty_until:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="asset-due">{tr("Next service date","اگلی سروس کی تاریخ")}</Label><Input type="date" id="asset-due" value={assetForm.next_service_date} onChange={e => setAssetForm({...assetForm,next_service_date:e.target.value})} /></div>
        <Button type="submit" className="w-full" disabled={busy || !assetForm.name.trim()}>{busy ? tr("Saving...","محفوظ ہو رہا ہے") : tr("Save equipment","آلہ محفوظ کریں")}</Button>
      </form></DialogContent></Dialog>

    <Dialog open={recordOpen} onOpenChange={setRecordOpen}><DialogContent className="max-h-[90vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{tr("Log service","سروس درج کریں")} · {selected?.name}</DialogTitle><DialogDescription>{tr("Confirm what was done and the amount actually paid.","کام کی تفصیل اور ادا کی گئی رقم درج کریں۔")}</DialogDescription></DialogHeader>
      <form className="space-y-3" onSubmit={saveRecord}>
        <div className={fieldClass}><Label htmlFor="record-request">{tr("ProLocal booking (optional)","پرو لوکل بکنگ (اختیاری)")}</Label><select id="record-request" className={selectClass} value={recordForm.request_id} onChange={e => setRecordForm({...recordForm,request_id:e.target.value})}><option value="">{tr("Manual / external service","دیگر سروس")}</option>{completedUnlogged.map(l => <option key={l.request_id} value={l.request_id}>{l.request?.created_at.slice(0,10)} · {l.request_id.slice(0,8)}</option>)}</select></div>
        <div className={fieldClass}><Label htmlFor="service-date">{tr("Service date","سروس کی تاریخ")}</Label><Input type="date" id="service-date" required max={localDate()} value={recordForm.service_date} onChange={e => setRecordForm({...recordForm,service_date:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="service-description">{tr("Work completed / parts replaced","مکمل کام / تبدیل پرزے")}</Label><Textarea id="service-description" required maxLength={1000} value={recordForm.description} onChange={e => setRecordForm({...recordForm,description:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="cost">{tr("Amount paid (PKR)","ادا رقم (روپے)")}</Label><Input type="number" id="cost" required min="0" max="9999999999.99" step="0.01" value={recordForm.cost_pkr} onChange={e => setRecordForm({...recordForm,cost_pkr:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="service-warranty">{tr("Service warranty until (optional)","سروس وارنٹی (اختیاری)")}</Label><Input type="date" id="service-warranty" value={recordForm.warranty_until} onChange={e => setRecordForm({...recordForm,warranty_until:e.target.value})} /></div>
        <div className={fieldClass}><Label htmlFor="next-due">{tr("Next recommended service (optional)","اگلی سروس (اختیاری)")}</Label><Input type="date" id="next-due" min={recordForm.service_date} value={recordForm.next_service_date} onChange={e => setRecordForm({...recordForm,next_service_date:e.target.value})} /></div>
        <Button type="submit" className="w-full" disabled={busy || !recordForm.description.trim()}>{busy ? tr("Saving...","محفوظ ہو رہا ہے") : tr("Save service record","سروس ریکارڈ محفوظ کریں")}</Button>
      </form>
    </DialogContent></Dialog>
  </main>;
}
