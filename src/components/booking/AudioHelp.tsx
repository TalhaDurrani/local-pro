"use client";
import {Volume2} from "lucide-react";
import {Button} from "@/components/ui/button";
import {toast} from "@/hooks/use-toast";
export default function AudioHelp({urdu,text,label}:{urdu:boolean;text:string;label?:string}){
 function speak(){
  if(!("speechSynthesis" in window)){toast({title:urdu?"آڈیو دستیاب نہیں":"Audio unavailable"});return;}
  const lang=urdu?"ur":"en";
  const voice=window.speechSynthesis.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith(lang));
  if(!voice){toast({title:urdu?"اس موبائل میں اردو آواز دستیاب نہیں":"No local voice available",description:urdu?"بڑے نشان اور آسان بٹن استعمال کریں۔":"Use the large icons and action buttons."});return;}
  window.speechSynthesis.cancel();const utterance=new SpeechSynthesisUtterance(text);utterance.voice=voice;utterance.lang=voice.lang;utterance.rate=.9;window.speechSynthesis.speak(utterance);
 }
 return <Button variant="outline" type="button" onClick={speak} aria-label={label||(urdu?"سنیں":"Listen")}><Volume2 className="h-5 w-5 me-1"/>{label||(urdu?"سنیں":"Listen")}</Button>
}
