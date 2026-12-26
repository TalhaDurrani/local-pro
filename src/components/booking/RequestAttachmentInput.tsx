"use client";
import {useEffect,useRef,useState} from "react";
import {Camera,Mic,StopCircle,X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {MAX_ATTACHMENT_BYTES,normalizedMime,toAttachment,type DraftAttachment} from "@/lib/request-drafts";
// Re-encode photos locally to avoid silently sharing embedded EXIF GPS/location
// metadata with a provider before acceptance. No external upload during preview.
async function safePhoto(file:Blob):Promise<Blob>{
 const type=normalizedMime(file.type);
 if(!["image/jpeg","image/png","image/webp"].includes(type)||!file.size||file.size>MAX_ATTACHMENT_BYTES)throw new Error("Invalid photo");
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();img.src=url;await img.decode();
  if(!img.naturalWidth||!img.naturalHeight)throw new Error("Invalid photo");
  const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Photo processing unavailable");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Photo processing failed")),"image/jpeg",0.85));
 }finally{URL.revokeObjectURL(url);}
}
export default function RequestAttachmentInput({urdu,value,onChange,consent,onConsent,onRecordingChange,disabled=false}:{urdu:boolean;value:DraftAttachment[];onChange:(v:DraftAttachment[])=>void;consent:boolean;onConsent:(v:boolean)=>void;onRecordingChange?:(v:boolean)=>void;disabled?:boolean}){
 const tr=(en:string,ur:string)=>urdu?ur:en;
 const photoRef=useRef<HTMLInputElement>(null), audioRef=useRef<HTMLInputElement>(null);
 const recorder=useRef<MediaRecorder|null>(null), stream=useRef<MediaStream|null>(null), timer=useRef<number|null>(null);
 const mounted=useRef(false);const valueRef=useRef(value);valueRef.current=value;
 const disabledRef=useRef(disabled);disabledRef.current=disabled;
 const [recording,setRecording]=useState(false),[starting,setStarting]=useState(false),[processing,setProcessing]=useState(false),[error,setError]=useState("");
 const processingRef=useRef(false);
 useEffect(()=>{onRecordingChange?.(recording||starting||processing);return()=>onRecordingChange?.(false);},[recording,starting,processing,onRecordingChange]);
 const [previews,setPreviews]=useState<Record<string,string>>({});
 const stopTracks=()=>{stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;if(timer.current!==null){window.clearTimeout(timer.current);timer.current=null;}};
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;if(recorder.current?.state==="recording")recorder.current.stop();stopTracks();}},[]);
 useEffect(()=>{const urls=Object.fromEntries(value.map(a=>[a.id,URL.createObjectURL(a.blob)]));setPreviews(urls);return()=>Object.values(urls).forEach(u=>URL.revokeObjectURL(u));},[value]);
 async function add(files:Blob[],kind:DraftAttachment["kind"]){
  if(disabledRef.current||processingRef.current||!files.length)return;
  setError("");processingRef.current=true;setProcessing(true);onRecordingChange?.(true);
  try{
   const base=kind==="audio"?valueRef.current.filter(a=>a.kind!=="audio"):valueRef.current;
   if((kind==="photo"&&base.filter(a=>a.kind==="photo").length+files.length>3)||(kind==="audio"&&files.length>1))throw new Error("Limit");
   const additions=await Promise.all(files.map(async f=>toAttachment(kind==="photo"?await safePhoto(f):f,kind)));
   if(!mounted.current||disabledRef.current)return;
   onChange([...base,...additions]);onConsent(false);
  }catch{if(mounted.current)setError(tr("Choose up to 3 valid JPG, PNG or WebP photos and one supported audio file, each 5 MB or less.","زیادہ سے زیادہ تین درست تصاویر اور ایک آڈیو منتخب کریں۔ ہر فائل پانچ ایم بی سے کم ہو۔"));}
  finally{processingRef.current=false;if(mounted.current)setProcessing(false);}
 }
 async function start(){
  setError("");if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==="undefined"){setError(tr("Recording not supported. You can choose an audio file instead.","ریکارڈنگ دستیاب نہیں، آڈیو فائل منتخب کریں۔"));return;}
  setStarting(true);onRecordingChange?.(true);
  try{const s=await navigator.mediaDevices.getUserMedia({audio:true});
   if(!mounted.current||disabledRef.current){s.getTracks().forEach(t=>t.stop());return;}
   stream.current=s;
   const candidates=["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus","audio/webm"];
   const mime=candidates.find(m=>MediaRecorder.isTypeSupported(m));
   const r=new MediaRecorder(s,mime?{mimeType:mime}:undefined);recorder.current=r;let chunks:Blob[]=[];let bytes=0,oversize=false;
   r.ondataavailable=e=>{if(e.data.size){bytes+=e.data.size;if(bytes>MAX_ATTACHMENT_BYTES){oversize=true;if(r.state==="recording")r.stop();}else chunks.push(e.data);}};
   r.onerror=()=>{stopTracks();if(mounted.current){setRecording(false);setError(tr("Recording failed. Choose an audio file instead.","ریکارڈنگ نہیں ہو سکی۔ آڈیو فائل منتخب کریں۔"));}};
   r.onstop=()=>{stopTracks();if(!mounted.current)return;setRecording(false);
    if(oversize)setError(tr("Recording too large. Try a shorter recording.","ریکارڈنگ بڑی ہے۔ چھوٹی ریکارڈنگ کریں۔"));
    else if(chunks.length&&!disabledRef.current)void add([new Blob(chunks,{type:r.mimeType||chunks[0].type})],"audio");
    chunks=[];
   };r.start(250);setRecording(true);timer.current=window.setTimeout(()=>{if(r.state==="recording")r.stop();},60000);
  }catch{stopTracks();if(mounted.current)setError(tr("Microphone unavailable or permission denied. Choose an audio file instead.","مائیک دستیاب نہیں یا اجازت نہیں ملی۔ آڈیو فائل منتخب کریں۔"));}
  finally{if(mounted.current)setStarting(false);}
 }
 const photos=value.filter(a=>a.kind==="photo").length;
 return <div className="space-y-3 rounded-xl border p-3">
  <p className="font-semibold">{tr("Show or tell the problem (optional)","مسئلہ تصویر یا آواز سے بتائیں (اختیاری)")}</p>
  <p className="text-sm text-muted-foreground">{tr("Add up to 3 photos and one voice note. Stay within 5 MB per file; recordings stop after one minute. Photo location metadata is removed locally.","تین تصاویر اور ایک آواز شامل کریں۔ ہر فائل پانچ ایم بی تک؛ ریکارڈنگ ایک منٹ بعد رک جائے گی۔ تصاویر سے لوکیشن کی معلومات ہٹا دی جائیں گی۔")}</p>
  <div className="flex flex-wrap gap-2">
   <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" aria-label={tr("Choose photos","تصاویر منتخب کریں")} onChange={e=>{void add(Array.from(e.currentTarget.files||[]),"photo");e.currentTarget.value="";}}/>
   <Button variant="outline" type="button" disabled={disabled||photos>=3||recording||starting||processing} onClick={()=>photoRef.current?.click()}><Camera className="me-1 h-4 w-4"/>{tr("Add photos","تصاویر شامل کریں")}</Button>
   <input ref={audioRef} type="file" accept="audio/webm,audio/ogg,audio/mp4,audio/mpeg,audio/wav,audio/aac,audio/x-m4a" className="hidden" aria-label={tr("Choose audio file","آڈیو فائل منتخب کریں")} onChange={e=>{void add(Array.from(e.currentTarget.files||[]),"audio");e.currentTarget.value="";}}/>
   <Button variant="outline" type="button" disabled={disabled||recording||starting||processing} onClick={()=>audioRef.current?.click()}>{tr("Choose audio","آڈیو منتخب کریں")}</Button>
   <Button variant={recording?"destructive":"outline"} type="button" disabled={disabled||starting||processing} onClick={()=>recording?recorder.current?.stop():void start()}>{recording?<StopCircle className="me-1 h-4 w-4"/>:<Mic className="me-1 h-4 w-4"/>}{recording?tr("Stop recording","ریکارڈنگ بند"):starting?tr("Opening microphone…","مائیک کھل رہا ہے"):tr("Record voice note","آواز ریکارڈ کریں")}</Button>
  </div>
  {processing&&<p role="status" className="text-sm">{tr("Preparing attachment…","فائل تیار ہو رہی ہے…")}</p>}
  {recording&&<p role="status" className="text-sm text-destructive">{tr("Recording in progress…","ریکارڈنگ جاری ہے…")}</p>}
  {value.map((a,i)=><div key={a.id} className="flex gap-2 items-center flex-wrap">
   {a.kind==="photo"?previews[a.id]&&<img src={previews[a.id]} alt={tr("Selected problem photo","مسئلے کی تصویر")} className="h-16 w-20 object-cover rounded-lg"/>:previews[a.id]&&<audio controls src={previews[a.id]} className="max-w-full" aria-label={tr("Preview voice note","آواز سنیں")}/>}
   <span className="text-xs">{a.kind==="photo"?tr("Photo","تصویر"):tr("Voice note","آواز")} · {(a.blob.size/1024).toFixed(0)} KB</span>
   <Button type="button" variant="ghost" size="icon" disabled={disabled||recording||starting||processing} aria-label={tr(`Remove attachment ${i+1}`,`فائل ${i+1} ہٹائیں`)} onClick={()=>{onChange(value.filter(v=>v.id!==a.id));onConsent(false);}}><X className="h-4 w-4"/></Button>
  </div>)}
  {value.length>0&&<label className="flex gap-2 items-start text-sm"><input type="checkbox" checked={consent} disabled={disabled} onChange={e=>onConsent(e.target.checked)}/><span>{tr("I agree to share these files privately with the selected provider before acceptance. Do not include faces, addresses, documents or other sensitive details.","میں یہ فائلیں منتخب کاریگر کو درخواست قبول کرنے سے پہلے دکھانے کی اجازت دیتا ہوں۔ چہرے، پتے، دستاویزات یا ذاتی معلومات شامل نہ کریں۔")}</span></label>}
  {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
 </div>
}
