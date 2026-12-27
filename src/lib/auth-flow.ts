// Canonical profile contact; Supabase Auth expects the E.164 equivalent.
export function normalizePakistanMobile(value:string): string | null {
 if(!/^[+\d ()-]+$/.test(value)) return null;
 const d=value.replace(/\D/g,"");
 const n=/^923\d{9}$/.test(d)?`0${d.slice(2)}`:d;
 return /^03\d{9}$/.test(n)?n:null;
}
export function pakistanMobileE164(value:string): string | null {
 const n=normalizePakistanMobile(value);
 return n?`+92${n.slice(1)}`:null;
}
export const allowedServiceCategories = ["Electrician","Plumber","AC Technician","Carpenter","Painter","Cleaner","Mechanic","Appliance Technician","UPS / Solar Technician","Mason","Welder","Gardener","Pest Control","Home Maintenance","Other"] as const;
export function validCategory(v:string|null):string|null{
 return v && allowedServiceCategories.some(c=>c===v)?v:null;
}
// Build destinations from allowed paths and controlled category values, never
// interpolate an arbitrary caller-provided URL or preserve sensitive details.
export function postAuthPath(next:string|null,category:string|null): string {
 const path=next && ["/dashboard","/home","/admin","/onboarding"].includes(next)?next:"/dashboard";
 const service=validCategory(category);
 return path==="/dashboard" && service?`${path}?category=${encodeURIComponent(service)}#services`:path;
}
export function authCallbackUrl(origin:string,flow:"signup"|"recovery",next:string|null=null,category:string|null=null){
 const u=new URL("/auth/callback",origin);
 u.searchParams.set("flow",flow);
 if(flow==="signup"){
  const path=postAuthPath(next,category);
  u.searchParams.set("next",path.split(/[?#]/)[0]);
  const valid=validCategory(category);
  if(valid)u.searchParams.set("category",valid);
 }
 return u.toString();
}

export function normalizeSignupEmail(value:string):string|null {
 const v=value.trim();
 return v.length>=3&&v.length<=254&&/^[!-~]+$/.test(v)&&/^[^@]+@[^@]+\.[^@]+$/.test(v)?v.toLowerCase():null;
}
