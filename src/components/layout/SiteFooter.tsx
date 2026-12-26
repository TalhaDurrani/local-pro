"use client";
import Link from "next/link";
import { useAppContext } from "@/context/AppContext";
export default function SiteFooter(){
 const {language}=useAppContext();const ur=language==="ur";
 return <footer className="border-t border-border px-4 pt-4 pb-24 md:pb-6 text-sm text-muted-foreground"><nav aria-label={ur?"مدد اور رازداری":"Help and privacy"} className="max-w-5xl mx-auto flex flex-wrap justify-center gap-x-6 gap-y-2">
  <Link className="underline underline-offset-4" href="/how-it-works">{ur?"خدمت، ادائیگی اور مدد":"Service, payments and help"}</Link>
  <Link className="underline underline-offset-4" href="/privacy">{ur?"ڈیٹا اور رازداری":"Data and privacy"}</Link>
 </nav></footer>;
}
