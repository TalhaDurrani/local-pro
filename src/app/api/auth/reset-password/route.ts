import {isSameOriginMutation} from "@/lib/request-origin";
import {NextRequest,NextResponse} from "next/server";
import {createClient} from "@/lib/supabase/server";

export async function POST(request:NextRequest){
 // Mutation requires same-origin request and a short-lived server-set recovery marker.
 if(!isSameOriginMutation(request))
   return NextResponse.json({error:"Invalid request origin"},{status:403});
 const supabase=await createClient();
 const {data:{user},error}=await supabase.auth.getUser();
 if(error || !user || request.cookies.get("prolocal_recovery")?.value!==user.id)
   return NextResponse.json({error:"Recovery link expired. Request a new link."},{status:401});
 const body=await request.json().catch(()=>null);
 if(typeof body?.password!=="string"||body.password.length<8||body.password.length>128)
   return NextResponse.json({error:"Password must contain 8 to 128 characters."},{status:400});
 const {error:updateError}=await supabase.auth.updateUser({password:body.password});
 if(updateError) return NextResponse.json({error:"Could not update password. Choose a new password and try again."},{status:400});
 await supabase.auth.signOut({scope:"global"});
 const response=NextResponse.json({ok:true});
 response.cookies.delete("prolocal_recovery");
 response.headers.set("Cache-Control","no-store");
 return response;
}
