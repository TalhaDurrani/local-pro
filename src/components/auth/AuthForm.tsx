"use client";

import { useState, useMemo, useEffect } from "react";
import {SERVICE_CATEGORIES} from "@/lib/service-categories";
import { useAppContext } from "@/context/AppContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Phone,
  ArrowRight,
  Loader2,
  Lock,
  User,
  Briefcase,
  Mail,
  Eye,
  EyeOff,
  MapPin,
  Search,
  CheckCircle2,
  AlertCircle,
  Pencil,
  RefreshCw,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import { supabase } from "@/lib/supabase";
import { toast } from "@/hooks/use-toast";
import useLocation from "@/hooks/useLocation";
import { PAKISTAN_DATA } from "@/lib/pakistan-data";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {authCallbackUrl,normalizePakistanMobile,normalizeSignupEmail,postAuthPath,validCategory} from "@/lib/auth-flow";

import WhatsAppSignupVerification, {type SignupProof} from "./WhatsAppSignupVerification";

export default function AuthForm() {
  const searchParams = useSearchParams();
  const initialMode = searchParams.get("mode") === "signup" ? false : true;
  const [isLogin, setIsLogin] = useState(initialMode);
  const [forgot,setForgot]=useState(searchParams.get("mode")==="forgot");
  const [confirmationPending,setConfirmationPending]=useState(false);

  useEffect(() => {
    const mode = searchParams.get("mode");
    setForgot(mode==="forgot");
    if(mode==="signup"){setRole(searchParams.get("role")==="provider"?"provider":"seeker");setCategory(validCategory(searchParams.get("category"))||"");}
    if (mode === "signup") {
      setIsLogin(false);
    } else if (mode === "login" || mode === "forgot") {
      setIsLogin(true);
    }
  }, [searchParams]);
  const { t,language } = useAppContext();
  const tr=(en:string,ur:string)=>language==="ur"?ur:en;
  const placeNames:Record<string,string>={"Punjab":"پنجاب","Sindh":"سندھ","Khyber Pakhtunkhwa":"خیبر پختونخوا","Balochistan":"بلوچستان","Islamabad Capital Territory":"اسلام آباد","Azad Kashmir":"آزاد کشمیر","Gilgit-Baltistan":"گلگت بلتستان","Lahore":"لاہور","Sheikhupura":"شیخوپورہ","Faisalabad":"فیصل آباد","Rawalpindi":"راولپنڈی","Gujranwala":"گوجرانوالہ","Multan":"ملتان","Sialkot":"سیالکوٹ","Karachi":"کراچی","Hyderabad":"حیدرآباد","Peshawar":"پشاور","Quetta":"کوئٹہ","Islamabad":"اسلام آباد","Sargodha":"سرگودھا","Gujrat":"گجرات","Jhang":"جھنگ","Kasur":"قصور","Sahiwal":"ساہیوال","Okara":"اوکاڑہ","Bahawalpur":"بہاولپور","Muridke":"مریدکے","Sukkur":"سکھر","Muzaffarabad":"مظفرآباد","Gilgit":"گلگت"};
  const displayPlace=(v:string)=>language==="ur"?(placeNames[v]||v):v;
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<"seeker" | "provider">(searchParams.get("role")==="provider"?"provider":"seeker");
  const [category, setCategory] = useState(validCategory(searchParams.get("category"))||"");
  const [loading, setLoading] = useState(false);
  const [signupGate,setSignupGate]=useState<{required:boolean;available:boolean}|null>(null);
  const [gateRetry,setGateRetry]=useState(0);
  const [signupProof,setSignupProof]=useState<SignupProof|null>(null);
  const [proofVersion,setProofVersion]=useState(0);
  const signupPhone=normalizePakistanMobile(phone),signupEmail=normalizeSignupEmail(email);
  const signupRole=role==="provider"?"provider":"user";
  const signupBinding=signupPhone&&signupEmail?JSON.stringify([signupPhone,signupEmail,signupRole]):null;
  const proofMatches=!!signupBinding&&signupProof?.binding===signupBinding;
  useEffect(()=>{
    setSignupProof(null);
  },[signupBinding,isLogin,forgot]);
  useEffect(()=>{
    if(isLogin||forgot){setSignupGate(null);return;}
    let active=true;setSignupGate(null);
    void fetch("/api/auth/whatsapp",{cache:"no-store"}).then(async response=>{
      const data=response.ok?await response.json():null;
      if(active)setSignupGate(typeof data?.required==="boolean"?{required:data.required,available:data.available===true}:{required:true,available:false});
    }).catch(()=>{if(active)setSignupGate({required:true,available:false});});
    return()=>{active=false;};
  },[isLogin,forgot,gateRetry]);

  // Location State
  const [province, setProvince] = useState("");
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [nearestLandmark, setNearestLandmark] = useState("");
  const [locationAutoFetched, setLocationAutoFetched] = useState(false);
  const [editingLocation, setEditingLocation] = useState(false);

  // Search Filters for Dropdowns
  const [citySearch, setCitySearch] = useState("");

  const { fetchLocation, loading: locating } = useLocation();
  const router = useRouter();

  const handleLocate = async () => {
    try {
      const result = await fetchLocation();
      let nextProvince = "";
      let nextCity = "";

      const prov=result.province?.trim().toLowerCase();
      const matchedProvince = prov ? PAKISTAN_DATA.find(p => prov.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(prov)) : undefined;

      if (matchedProvince) {
        nextProvince = matchedProvince.name;
        const cityName=result.city?.trim().toLowerCase();
        const matchedCity = cityName?matchedProvince.cities.find(c => cityName.includes(c.toLowerCase()) || c.toLowerCase().includes(cityName)):undefined;
        nextCity = matchedCity || "";
      } else {
        nextProvince = "";
        nextCity = "";
      }

      const nextDistrict = result.area || "";
      const nextLandmark = result.displayAddress || "";

      setProvince(nextProvince);
      setCity(nextCity);
      setDistrict(nextDistrict);
      setNearestLandmark(nextLandmark);

      const allFilled =
        nextProvince.trim() &&
        nextCity.trim() &&
        nextDistrict.trim() &&
        nextLandmark.trim();

      if (allFilled) {
        setLocationAutoFetched(true);
        setEditingLocation(false);
        toast({
          title: tr("Location detected","مقام کا پتہ لگ گیا"),
          description: `${nextDistrict}, ${nextCity}`,
        });
      } else {
        setLocationAutoFetched(false);
        setEditingLocation(true);
        toast({
          title: tr("Almost there","تقریباً مکمل"),
          description: tr("We got part of your location. Please fill the missing fields.","مقام کی نامکمل معلومات درج کریں۔"),
        });
      }
    } catch (err: any) {
      setLocationAutoFetched(false);
      setEditingLocation(true);
      toast({
        title: tr("Location Error","مقام معلوم نہیں ہو سکا"),
        description: tr("Unable to detect location. Please enter manually.","مقام معلوم نہیں ہوا۔ براہ کرم خود درج کریں۔"),
        variant: "destructive",
      });
    }
  };

  const filteredCities = useMemo(() => {
    const provinceData = PAKISTAN_DATA.find(p => p.name === province);
    if (!provinceData) return [];
    return provinceData.cities.filter(c => 
      c.toLowerCase().includes(citySearch.toLowerCase()) || (placeNames[c]||"").includes(citySearch)
    );
  }, [province, citySearch,language]);

  const locationComplete = useMemo(
    () =>
      province.trim().length > 0 &&
      city.trim().length > 0 &&
      district.trim().length > 0 &&
      nearestLandmark.trim().length > 0,
    [province, city, district, nearestLandmark],
  );

  useEffect(() => {
    if (!locationComplete && locationAutoFetched) {
      setLocationAutoFetched(false);
    }
  }, [locationComplete, locationAutoFetched]);

  const missingSignupFields = useMemo(() => {
    if (isLogin) return [] as string[];
    const missing: string[] = [];
    if (!fullName.trim()) missing.push(tr("full name","پورا نام"));
    if (!normalizePakistanMobile(phone)) missing.push(tr("valid mobile number","درست موبائل نمبر"));
    if (!email.trim()) missing.push(tr("email","ای میل"));
    if (password.length < 8) missing.push(tr("password (min 8 characters)","پاس ورڈ (کم از کم 8 حروف)"));
    if (!locationComplete) missing.push(tr("location","مقام"));
    if (role === "provider" && !validCategory(category)) missing.push(tr("service category","سروس زمرہ"));
    return missing;
  }, [isLogin, fullName, phone, email, password, locationComplete, role, category, language]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    if(forgot){
      setLoading(true);
      try{
        const {error}=await supabase.auth.resetPasswordForEmail(email.trim(),{redirectTo:authCallbackUrl(window.location.origin,"recovery")});
        if(error)throw error;
        toast({title:tr("Check your email","اپنی ای میل دیکھیں"),description:tr("If this email is registered, follow its recovery link in this browser.","اگر یہ ای میل رجسٹرڈ ہے تو اسی براؤزر میں بحالی کا لنک کھولیں۔")});
      }catch{toast({title:tr("Unable to send recovery email","بحالی کی ای میل نہیں بھیجی جا سکی"),description:tr("Please wait and try again.","کچھ دیر بعد دوبارہ کوشش کریں۔"),variant:"destructive"});}
      finally{setLoading(false);}
      return;
    }

    if (isLogin) {
      if (!email.trim() || !password) {
        toast({
          title: tr("Missing credentials","لاگ اِن معلومات نامکمل"),
          description:tr("Please enter your email and password.","ای میل اور پاس ورڈ درج کریں۔"),
          variant: "destructive",
        });
        return;
      }
    } else {
      if (missingSignupFields.length > 0) {
        toast({
          title: tr("Almost there","تقریباً مکمل"),
          description: `${tr("Please fill","براہ کرم درج کریں")}: ${missingSignupFields.join(", ")}.`,
          variant: "destructive",
        });
        if (!locationComplete) setEditingLocation(true);
        return;
      }
      if (password !== confirmPassword) {
        toast({
          title:tr("Passwords do not match","پاس ورڈ ایک جیسے نہیں"),
          description:tr("Please re-enter the same password in both fields.","دونوں خانوں میں ایک ہی پاس ورڈ درج کریں۔"),
          variant: "destructive",
        });
        return;
      }
    }

    if(!isLogin && (!signupGate || (signupGate.required && (!signupGate.available || !proofMatches)))){
      toast({title:tr("Complete WhatsApp verification first","پہلے واٹس ایپ تصدیق مکمل کریں"),variant:"destructive"});
      return;
    }
    setLoading(true);
    
    const cleanPhone = normalizePakistanMobile(phone);
    const dbRole = role === 'seeker' ? 'user' : 'provider';

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password: password,
        });

        if (error) throw error;

        const next=postAuthPath(searchParams.get("next"),searchParams.get("category"));
        toast({ title: t.welcomeBackTitle });
        router.refresh();
        router.replace(next);
      } else {
        if (!cleanPhone) throw new Error(t.validPhoneNumber);
        if(signupGate?.required){
          // Confirmation can expire while the remaining fields are filled.
          const reply=await fetch("/api/auth/whatsapp",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"status",capability:signupProof?.capability})});
          const result=reply.ok?await reply.json():null;
          if(result?.status!=="verified"){
            setSignupProof(null);setProofVersion(v=>v+1);
            throw new Error("WhatsApp verification expired or unavailable. Please verify again.");
          }
        }

        const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password: password,
          options: {
            emailRedirectTo:authCallbackUrl(window.location.origin,"signup",searchParams.get("next"),searchParams.get("category")),
            data: {
              full_name: fullName.trim(),
              phone: cleanPhone,
              role: dbRole,
              city: city.trim(),
              province: province.trim(),
              district: district.trim(),
              nearest_landmark: nearestLandmark.trim(),
              category: role === 'provider' ? category.trim() : null,
              ...(signupGate?.required&&signupProof?{whatsapp_signup_capability:signupProof.capability}:{}),
            },
          },
        });

        if (signUpError) throw signUpError;

        if (signUpData.user) {
          setSignupProof(null);setProofVersion(v=>v+1);
          if (signUpData.session) {
            toast({ title: t.accountCreatedSuccessfully });
            router.refresh();
            router.replace(postAuthPath(searchParams.get("next"),searchParams.get("category")));
          } else {
            setConfirmationPending(true);
            toast({
              title:tr("Check your email","اپنی ای میل دیکھیں"),
              description:tr("A confirmation link was requested. Confirm to finish signing up.","اکاؤنٹ مکمل کرنے کے لیے ای میل کا تصدیقی لنک کھولیں۔"),
            });
          }
        }
      }
    } catch (error: any) {
      toast({
        title: t.authenticationFailed,
        description: language==="ur"?tr("Try again or check your details.","اپنی معلومات چیک کریں یا دوبارہ کوشش کریں۔"):error.message,
        variant: "destructive"
      });
    } finally {
      setLoading(false);
    }
  };

  async function resendConfirmation(){
    if(!email.trim())return;
    setLoading(true);
    try{
      const {error}=await supabase.auth.resend({type:"signup",email:email.trim(),options:{emailRedirectTo:authCallbackUrl(window.location.origin,"signup",searchParams.get("next"),searchParams.get("category"))}});
      if(error)throw error;
      toast({title:tr("Check your email","اپنی ای میل دیکھیں")});
    }catch{toast({title:tr("Could not resend. Try later.","دوبارہ نہیں بھیج سکے۔ بعد میں کوشش کریں۔"),variant:"destructive"});}
    finally{setLoading(false);}
  }
  return (
    <Card className="w-full max-w-xl glass border-border shadow-xl">
      <CardHeader className="items-center text-center space-y-3">
        <Image
          src="/fixcub-logo.png"
          alt="FixCub logo"
          width={2170}
          height={725}
          priority
          className="h-16 w-auto max-w-[220px] object-contain dark:bg-white dark:rounded-lg"
        />
        <CardTitle className="text-2xl text-foreground font-headline">
          {forgot?tr("Reset your password","پاس ورڈ بحال کریں"):isLogin ? t.welcomeBackTitle : t.joinProLocal}
        </CardTitle>
      </CardHeader>
      <form onSubmit={handleAuth}>
        <CardContent className="space-y-4">
          
          {searchParams.get("auth_error")&&<p role="alert" className="text-sm text-destructive">{tr("The email link is invalid or expired. Request a new one.","ای میل کا لنک نامعتبر یا ختم ہو گیا ہے۔ نیا لنک لیں۔")}</p>}
          {searchParams.get("reset")==="1"&&<p role="status" className="text-sm text-primary">{tr("Password updated. Log in again.","پاس ورڈ تبدیل ہو گیا ہے۔ دوبارہ لاگ اِن کریں۔")}</p>}
          {forgot&&<p className="text-sm text-muted-foreground">{tr("Enter the account email to request a real recovery link.","بحالی کا لنک منگوانے کے لیے اکاؤنٹ کی ای میل درج کریں۔")}</p>}
          {validCategory(searchParams.get("category"))&&<p className="text-sm text-muted-foreground">{tr("Selected service","منتخب خدمت")}: {SERVICE_CATEGORIES.find(c=>c.value===searchParams.get("category"))?.[language==="ur"?"ur":"value"]}</p>}
          {!isLogin && (
            <div className="space-y-4 animate-in fade-in slide-in-from-top-2">
              <div className="space-y-3">
                <Label className="text-foreground/70">{t.iWantTo}</Label>
                <RadioGroup 
                  value={role} 
                  onValueChange={(v) => setRole(v as any)}
                  className="flex gap-4"
                >
                  <div className="flex items-center space-x-2 bg-muted p-3 rounded-lg border border-border flex-1 cursor-pointer">
                    <RadioGroupItem value="seeker" id="seeker" />
                    <Label htmlFor="seeker" className="text-foreground cursor-pointer">{t.hireServices}</Label>
                  </div>
                  <div className="flex items-center space-x-2 bg-muted p-3 rounded-lg border border-border flex-1 cursor-pointer">
                    <RadioGroupItem value="provider" id="provider" />
                    <Label htmlFor="provider" className="text-foreground cursor-pointer">{t.offerServices}</Label>
                  </div>
                </RadioGroup>
              </div>

              {locationComplete && !editingLocation ? (
                <div className="space-y-3 mt-4 rounded-xl p-4 bg-emerald-500/5 border border-emerald-500/30 animate-in fade-in slide-in-from-top-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 h-8 w-8 rounded-full bg-emerald-500/15 flex items-center justify-center shrink-0">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-foreground flex items-center gap-2">
                          <MapPin className="h-3.5 w-3.5 text-emerald-600" />
                          {locationAutoFetched ? tr("Location detected","مقام معلوم ہو گیا") : tr("Location set","مقام درج ہے")}
                        </div>
                        <p className="text-xs text-foreground/70 truncate" title={nearestLandmark}>
                          {nearestLandmark}
                        </p>
                        <p className="text-xs text-foreground/60 mt-0.5">
                          {[district, city, province].filter(Boolean).join(", ")}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingLocation(true)}
                        className="h-7 px-2 text-xs text-foreground/70 hover:text-foreground"
                      >
                        <Pencil className="h-3 w-3 mr-1" />
                        {tr("Edit","تبدیل کریں")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleLocate}
                        disabled={locating}
                        className="h-7 px-2 text-xs text-accent hover:text-accent"
                      >
                        {locating ? (
                          <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        ) : (
                          <RefreshCw className="h-3 w-3 mr-1" />
                        )}
                        {tr("Redetect","دوبارہ تلاش")}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
              <div
                className={cn(
                  "space-y-4 border-t border-border pt-4 rounded-xl p-4 transition-colors animate-in fade-in slide-in-from-top-2",
                  locationComplete
                    ? "bg-emerald-500/5 border border-emerald-500/30"
                    : "bg-yellow-500/5 border border-yellow-500/30",
                )}
              >
                <div className="flex items-center justify-between">
                  <Label className="text-foreground font-bold flex items-center gap-2">
                    <MapPin className="h-4 w-4" />
                    {t.locationSetup}
                    <span className="text-destructive" aria-hidden>
                      *
                    </span>
                  </Label>
                  <div className="flex items-center gap-1">
                    {locationComplete && editingLocation && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingLocation(false)}
                        className="h-8 text-xs text-foreground/70"
                      >
                        {tr("Done","مکمل")}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleLocate}
                      disabled={locating}
                      className="h-8 text-xs border-accent/50 text-accent hover:bg-accent/10"
                    >
                      {locating ? (
                        <Loader2 className="h-3 w-3 animate-spin mr-1" />
                      ) : (
                        <MapPin className="h-3 w-3 mr-1" />
                      )}
                      {t.onboardingLocation}
                    </Button>
                  </div>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  {locationComplete ? (
                    <span className="flex items-center gap-1.5 text-emerald-600">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {tr("All location fields completed.","مقام کے تمام خانے مکمل ہیں۔")}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-destructive">
                      <AlertCircle className="h-3.5 w-3.5" />
                      {tr("All four fields below are required.","نیچے تمام چار خانے ضروری ہیں۔")}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs text-foreground/60">
                      {tr("Province","صوبہ")} <span className="text-destructive">*</span>
                    </Label>
                    <Select
                      value={province}
                      onValueChange={(v) => {
                        setProvince(v);
                        setCity("");
                        setCitySearch("");
                      }}
                    >
                      <SelectTrigger
                        className={cn(
                          "bg-muted h-10",
                          !province && !isLogin ? "border-destructive/60" : "border-border",
                        )}
                      >
                        <SelectValue placeholder={tr("Select Province","صوبہ منتخب کریں")} />
                      </SelectTrigger>
                      <SelectContent>
                        {PAKISTAN_DATA.map((p) => (
                          <SelectItem key={p.name} value={p.name}>
                            {displayPlace(p.name)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-xs text-foreground/60">
                      {tr("City","شہر")} <span className="text-destructive">*</span>
                    </Label>
                    <Select value={city} onValueChange={setCity} disabled={!province}>
                      <SelectTrigger
                        className={cn(
                          "bg-muted h-10",
                          !city && !isLogin ? "border-destructive/60" : "border-border",
                        )}
                      >
                        <SelectValue placeholder={province ? tr("Select City","شہر منتخب کریں") : tr("Select Province First","پہلے صوبہ منتخب کریں")} />
                      </SelectTrigger>
                      <SelectContent>
                        <div className="px-2 pb-2 pt-1">
                          <div className="relative">
                            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input
                              placeholder={tr("Search city...","شہر تلاش کریں...")}
                              value={citySearch}
                              onChange={(e) => setCitySearch(e.target.value)}
                              className="pl-8 h-9 bg-background"
                            />
                          </div>
                        </div>
                        <div className="max-h-[200px] overflow-y-auto">
                          {filteredCities.length > 0 ? (
                            filteredCities.map((c) => (
                              <SelectItem key={c} value={c}>
                                {displayPlace(c)}
                              </SelectItem>
                            ))
                          ) : (
                            <div className="py-2 text-center text-sm text-muted-foreground">{tr("No city found.","شہر نہیں ملا۔")}</div>
                          )}
                        </div>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs text-foreground/60">
                      {tr("District / Area","ضلع / علاقہ")} <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      placeholder={tr("e.g. Gulberg, Sector F-6","مثلاً گلبرگ، سیکٹر ایف-6")}
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className={cn(
                        "bg-muted h-10",
                        !district.trim() && !isLogin ? "border-destructive/60" : "border-border",
                      )}
                      required={!isLogin}
                      aria-invalid={!isLogin && !district.trim()}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs text-foreground/60">
                      {tr("Nearest Landmark","قریبی نشانی")} <span className="text-destructive">*</span>
                    </Label>
                    <Input
                      placeholder={tr("e.g. Near Metro Station","مثلاً میٹرو اسٹیشن کے قریب")}
                      value={nearestLandmark}
                      onChange={(e) => setNearestLandmark(e.target.value)}
                      className={cn(
                        "bg-muted h-10",
                        !nearestLandmark.trim() && !isLogin ? "border-destructive/60" : "border-border",
                      )}
                      required={!isLogin}
                      aria-invalid={!isLogin && !nearestLandmark.trim()}
                    />
                  </div>
                </div>
              </div>
              )}

              <div className="border-t border-border pt-4">
                <Label htmlFor="auth-name" className="text-foreground/70">{t.fullName}</Label>
                <div className="relative mt-2">
                  <User className="absolute left-3 top-3 h-4 w-4 text-foreground/50" />
                  <Input
                    id="auth-name" autoComplete="name" placeholder={t.fullNamePlaceholder}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="pl-10 bg-muted text-foreground border-border"
                    required={!isLogin}
                  />
                </div>
              </div>
            </div>
          )}

          <div className={`grid grid-cols-1 ${!isLogin ? 'md:grid-cols-2' : ''} gap-4`}>
            <div className="space-y-2">
              <Label htmlFor="auth-email" className="text-foreground/70">{t.emailAddress}</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 h-4 w-4 text-foreground/50" />
                <Input
                  type="email" id="auth-email" autoComplete="email"
                  placeholder={t.emailPlaceholder}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-10 bg-muted text-foreground border-border"
                  required
                />
              </div>
            </div>

            {!isLogin && (
              <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                <Label htmlFor="auth-phone" className="text-foreground/70">{t.phoneNumber}</Label>
                <div className="relative">
                  <Phone className="absolute left-3 top-3 h-4 w-4 text-foreground/50" />
                  <Input
                    type="tel" dir="ltr" id="auth-phone" autoComplete="tel"
                    placeholder={t.phonePlaceholder}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="pl-10 bg-muted text-foreground border-border"
                    required={!isLogin}
                  />
                </div>
              </div>
            )}
          </div>

          {!isLogin&&!forgot&&!confirmationPending&&(
            signupGate===null?<p role="status" className="text-sm text-muted-foreground">{tr("Checking signup requirements…","اکاؤنٹ بنانے کی شرائط چیک ہو رہی ہیں…")}</p>:
            signupGate.required?(signupGate.available?<WhatsAppSignupVerification key={(signupBinding||"invalid")+":"+proofVersion} phone={signupPhone} email={signupEmail} role={signupRole} binding={signupBinding} urdu={language==="ur"} onProof={setSignupProof}/>:
            <div className="rounded-xl border border-border p-3 space-y-2"><p role="alert" className="text-sm">{tr("WhatsApp verification is temporarily unavailable. No new account can be created yet. Existing users can still log in.","واٹس ایپ تصدیق عارضی طور پر دستیاب نہیں۔ ابھی نیا اکاؤنٹ نہیں بن سکتا۔ موجودہ صارفین لاگ اِن کر سکتے ہیں۔")}</p><Button type="button" variant="outline" onClick={()=>setGateRetry(v=>v+1)}>{tr("Retry","دوبارہ کوشش کریں")}</Button></div>):null
          )}

          {!forgot&&<div className={`grid grid-cols-1 ${!isLogin ? 'md:grid-cols-2' : ''} gap-4`}>
            <div className="space-y-2">
              <Label htmlFor="auth-password" className="text-foreground/70">{t.password}</Label>
              <div className="relative">
                <Lock className="absolute left-3 top-3 h-4 w-4 text-foreground/50" />
                <Input
                  id="auth-password" type={showPassword ? "text" : "password"}
                  placeholder={t.passwordPlaceholder}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pl-10 pr-10 bg-muted text-foreground border-border"
                  required
                  minLength={isLogin?undefined:8}
                  autoComplete={isLogin?"current-password":"new-password"}
                />
                <button
                  type="button"
                  aria-label={tr("Toggle password visibility","پاس ورڈ دکھائیں یا چھپائیں")}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-foreground/50 hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {!isLogin && (
              <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
                <Label htmlFor="auth-confirm-password" className="text-foreground/70">{tr("Confirm Password","پاس ورڈ کی تصدیق")}</Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-3 h-4 w-4 text-foreground/50" />
                  <Input
                    id="auth-confirm-password" type={showConfirmPassword ? "text" : "password"}
                    placeholder={password ? "••••••••" : t.passwordPlaceholder}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="pl-10 pr-10 bg-muted text-foreground border-border"
                    required={!isLogin}
                    minLength={8}
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    aria-label={tr("Toggle confirm password visibility","تصدیقی پاس ورڈ دکھائیں یا چھپائیں")}
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    className="absolute right-3 top-3 text-foreground/50 hover:text-foreground"
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
            )}
          </div>}

          {!isLogin && role === 'provider' && (
            <div className="space-y-2 animate-in fade-in slide-in-from-top-2">
              <Label className="text-foreground/70">{t.serviceCategory}</Label>
              <div className="relative">
                <Briefcase className="absolute left-3 top-3 h-4 w-4 text-foreground/50" />
                <select aria-label={t.serviceCategory} value={category} onChange={e=>setCategory(e.target.value)} required className="h-11 w-full rounded-md border border-border bg-background pl-10">
                  <option value="">{t.serviceCategory}</option>{SERVICE_CATEGORIES.map(c=><option value={c.value} key={c.value}>{language==="ur"?c.ur:c.value}</option>)}
                </select>
              </div>
            </div>
          )}

          {isLogin&&!forgot&&<Button type="button" variant="link" className="w-full" onClick={()=>{setForgot(true);setPassword("");}}>{tr("Forgot password?","پاس ورڈ بھول گئے؟")}</Button>}
          {(confirmationPending||isLogin&&!forgot)&&<Button type="button" variant="outline" disabled={loading||!email.trim()} onClick={resendConfirmation}>{tr("Resend confirmation email","تصدیقی ای میل دوبارہ بھیجیں")}</Button>}
          <div className="pt-2 text-center">
            <button 
              type="button" 
              onClick={() => {
                if(forgot){setForgot(false);setIsLogin(true);}else{setIsLogin(!isLogin);}
                setLoading(false);
              }}
              className="text-sm text-foreground/70 hover:text-foreground underline underline-offset-4"
            >
              {forgot?tr("Back to login","لاگ اِن پر واپس جائیں"):isLogin ? t.needAccount : t.alreadyHaveAccount}
            </button>
          </div>
        </CardContent>
        <CardFooter className="flex flex-col items-stretch gap-2">
          {!isLogin && missingSignupFields.length > 0 && (
            <p className="text-xs text-muted-foreground text-center">
              {tr("Still needs","مزید درکار")}: <span className="text-destructive font-medium">{missingSignupFields.join(", ")}</span>
            </p>
          )}
          <Button
            type="submit"
            className="w-full bg-accent text-accent-foreground hover:bg-accent/90 font-bold"
            disabled={loading||(!isLogin&&(!signupGate||(signupGate.required&&(!signupGate.available||!proofMatches))))}
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              forgot?tr("Send recovery email","بحالی کی ای میل بھیجیں"):isLogin ? t.logIn : t.createAccount
            )}
            {!loading && <ArrowRight className="ml-2 h-4 w-4" />}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}
