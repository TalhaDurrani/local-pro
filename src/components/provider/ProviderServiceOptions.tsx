"use client";

import {useEffect,useState} from "react";
import {Check,MapPin,Wrench} from "lucide-react";
import {supabase} from "@/lib/supabase";
import {SERVICE_CATEGORIES,categoryLabel} from "@/lib/service-categories";
import {useAppContext} from "@/context/AppContext";
import {Button} from "@/components/ui/button";
import {Card,CardContent} from "@/components/ui/card";
import {toast} from "@/hooks/use-toast";
import AudioHelp from "@/components/booking/AudioHelp";

type ServiceOptions = {
 category:string;
 secondary_skills?:string[];
 service_radius_km?:number;
};
export default function ProviderServiceOptions({details,onSaved}:{details:ServiceOptions;onSaved:()=>Promise<void>}){
 const {language}=useAppContext();
 const ur=language==="ur";const tr=(en:string,u:string)=>ur?u:en;
 const [primary,setPrimary]=useState(details.category);
 const [secondary,setSecondary]=useState<string[]>(details.secondary_skills||[]);
 const [radius,setRadius]=useState(details.service_radius_km??50);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const storedSkills=(details.secondary_skills||[]).join("|");
 useEffect(()=>{
  setPrimary(details.category);
  setSecondary(storedSkills?storedSkills.split("|"):[]);
  setRadius(details.service_radius_km??50);
 },[details.category,storedSkills,details.service_radius_km]);
 const validPrimary=SERVICE_CATEGORIES.some(c=>c.value===primary);
 const dirty=primary!==details.category||radius!==(details.service_radius_km??50)||[...secondary].sort().join("|")!==(details.secondary_skills||[]).slice().sort().join("|");
 function changePrimary(next:string){
  setSecondary(previous=>{
   const values=previous.filter(s=>s!==next);
   // Preserve the former primary skill when promoting an existing secondary.
   if(SERVICE_CATEGORIES.some(c=>c.value===primary)&&primary!==next&&!values.includes(primary))values.push(primary);
   return values;
  });
  setPrimary(next);
 }
 async function save(){
  setSaving(true);setError("");
  try{
   const result=await supabase.rpc("set_provider_service_options",{p_primary:primary,p_secondary:secondary.filter(s=>s!==primary),p_radius_km:radius});
   if(result.error)throw result.error;
   await onSaved();toast({title:tr("Service skills and travel area saved","ہنر اور کام کا علاقہ محفوظ ہو گیا")});
  }catch(e:unknown){
   const msg=typeof e==="object"&&e&&"message" in e?String(e.message):"";
   setError(tr("Could not save. Check your choices or try again.","محفوظ نہیں ہو سکا، انتخاب دیکھ کر دوبارہ کوشش کریں۔")+(ur?"":" "+msg));
  }finally{setSaving(false);}
 }
 return <Card id="service-options"><CardContent className="p-4 space-y-4">
  <div className="flex justify-between gap-3 flex-wrap items-center">
   <div><p className="text-xs uppercase font-semibold text-primary flex gap-2 items-center"><Wrench className="h-5 w-5"/>{tr("Your services","آپ کی خدمات")}</p><h2 className="font-bold text-lg">{tr("Skills and travel area","ہنر اور کام کا علاقہ")}</h2></div>
   <AudioHelp urdu={ur} text={tr("Choose one main skill and any other skills you can do. Set the distance you are prepared to travel, then save.", "ایک بنیادی ہنر منتخب کریں، پھر دوسرے ہنر جن میں آپ کام کر سکتے ہیں۔ سفر کا فاصلہ مقرر کریں اور محفوظ کریں۔")}/>
  </div>
  <div><label htmlFor="provider-main-skill" className="text-sm font-semibold block mb-1">{tr("Main skill","بنیادی ہنر")}</label>
   <select id="provider-main-skill" className="h-12 w-full rounded-xl border bg-background px-3 text-sm" value={validPrimary?primary:""} onChange={e=>changePrimary(e.target.value)} disabled={saving}>
    {!validPrimary&&<option value="" disabled>{tr("Choose a supported skill","بنیادی ہنر منتخب کریں")}</option>}
    {SERVICE_CATEGORIES.map(c=><option value={c.value} key={c.value}>{ur?c.ur:c.value}</option>)}
   </select>
   {!validPrimary&&<p className="text-xs text-muted-foreground mt-1">{tr("Your old category is unchanged until you choose a new one.","نیا ہنر منتخب کرنے تک پرانی قسم محفوظ رہے گی۔")}</p>}
  </div>
  <fieldset><legend className="text-sm font-semibold mb-2">{tr("Additional skills","دوسرے ہنر")}</legend>
   <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
    {SERVICE_CATEGORIES.filter(c=>c.value!==primary).map(c=>{
     const selected=secondary.includes(c.value);
     return <Button key={c.value} type="button" variant={selected?"default":"outline"} aria-pressed={selected} disabled={saving} className="min-h-12 h-auto py-2 whitespace-normal text-start justify-start gap-2"
      onClick={()=>setSecondary(values=>selected?values.filter(v=>v!==c.value):[...values,c.value])}>
      <span className="w-5 shrink-0">{selected&&<Check className="w-5 h-5"/>}</span>{categoryLabel(c.value,ur)}
     </Button>
    })}
   </div>
  </fieldset>
  <div>
   <label htmlFor="provider-radius" className="text-sm font-semibold flex justify-between gap-2 items-center"><span className="flex gap-2 items-center"><MapPin className="text-primary h-5 w-5"/>{tr("Maximum travel radius","زیادہ سے زیادہ سفری فاصلہ")}</span><span className="font-bold" aria-live="polite">{radius} {tr("km","کلومیٹر")}</span></label>
   <input id="provider-radius" aria-valuetext={radius+" "+tr("kilometers","کلومیٹر")} className="w-full h-12 accent-primary" type="range" min={5} max={50} step={1} value={radius} onChange={e=>setRadius(Number(e.target.value))} disabled={saving}/>
   <div className="flex gap-2 flex-wrap">{[5,10,15,25,50].map(k=><Button size="sm" key={k} type="button" variant={radius===k?"default":"outline"} aria-pressed={radius===k} onClick={()=>setRadius(k)} disabled={saving}>{k} {tr("km","کلومیٹر")}</Button>)}</div>
   <p className="text-xs text-muted-foreground mt-2">{tr("Nearby GPS search uses your approximate service center and radius (up to 50 km). City matching still works without GPS. Skills are self-declared.","قریبی لوکیشن کی تلاش آپ کے اندازاً مرکزی علاقے اور فاصلے (۵۰ کلومیٹر تک) پر مبنی ہے۔ لوکیشن کے بغیر شہر سے تلاش ممکن ہے۔ ہنر آپ خود درج کرتے ہیں۔")}</p>
  </div>
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  <Button className="w-full h-12" disabled={saving||!dirty||!validPrimary} onClick={()=>void save()}>{saving?tr("Saving…","محفوظ ہو رہا ہے…"):tr("Save skills and travel area","ہنر اور علاقہ محفوظ کریں")}</Button>
 </CardContent></Card>;
}
