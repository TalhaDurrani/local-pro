import {isSameOriginMutation} from "@/lib/request-origin";
import {NextRequest,NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";
import {createAdminClient} from "@/lib/supabase/admin";
import {pakistanMobileE164} from "@/lib/auth-flow";

export async function POST(request:NextRequest){
 if(!isSameOriginMutation(request))return NextResponse.json({error:"Invalid request origin"},{status:403});
 const supabase=await createClient();
 const{data:{user},error}=await supabase.auth.getUser();
 if(error||!user)return NextResponse.json({error:"Not authenticated"},{status:401});
 const body=await request.json().catch(()=>null);
 if(typeof body?.token!=="string"||!/^\d{6}$/.test(body.token))return NextResponse.json({error:"Invalid code"},{status:400});
 const {data:profile}=await supabase.from("profiles").select("phone,is_banned").eq("id",user.id).maybeSingle();
 const phone=profile?.phone?pakistanMobileE164(profile.phone):null;
 if(!phone||profile?.is_banned)return NextResponse.json({error:"No eligible saved phone"},{status:403});
 let admin;
 try{admin=createAdminClient();}catch{return NextResponse.json({error:"Phone verification is not configured"},{status:503});}
 // Only a genuine successful OTP result from Auth can reach receipt registration.
 // The token and number are never logged or supplied to a client-writable table.
 const verification=await supabase.auth.verifyOtp({phone,token:body.token,type:"phone_change"});
 if(verification.error||verification.data.user?.id!==user.id)return NextResponse.json({error:"Code not accepted or expired"},{status:400});
 const receipt=await admin.rpc("record_service_phone_verification",{p_actor:user.id,p_phone:phone} as never);
 if(receipt.error)return NextResponse.json({error:"Phone confirmation could not be recorded"},{status:409});
 return NextResponse.json({ok:true});
}
