import {publicRequestOrigin} from "@/lib/request-origin";
import {NextRequest,NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
import {postAuthPath} from "@/lib/auth-flow";

export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 const url=request.nextUrl;
 const origin=publicRequestOrigin(request);
 if(!origin)return NextResponse.json({error:"Invalid request host"},{status:400});
 const supabase=await createClient();
 const code=url.searchParams.get("code");
 const hash=url.searchParams.get("token_hash");
 const type=url.searchParams.get("type");
 const recovery=url.searchParams.get("flow")==="recovery" || type==="recovery";
 let result;
 // PKCE exchange uses the verifier cookie tied to the originating browser.
 // Explicit token_hash works with Supabase's approved email template flow.
 if(code) result=await supabase.auth.exchangeCodeForSession(code);
 else if(hash && (type==="signup" || type==="recovery"))
    result=await supabase.auth.verifyOtp({token_hash:hash,type});
 if(!result || result.error || !result.data.user || !result.data.session)
    return NextResponse.redirect(new URL("/auth?mode=login&auth_error=expired",origin));
 if(recovery){
   const response=NextResponse.redirect(new URL("/auth/reset-password",origin));
   response.cookies.set("prolocal_recovery",result.data.user.id,{httpOnly:true,sameSite:"lax",secure:origin.startsWith("https:"),path:"/",maxAge:900});
   response.headers.set("Cache-Control","no-store");
   return response;
 }
 const next=postAuthPath(url.searchParams.get("next"),url.searchParams.get("category"));
 const response=NextResponse.redirect(new URL(next,origin));
 response.headers.set("Cache-Control","no-store");
 return response;
}
