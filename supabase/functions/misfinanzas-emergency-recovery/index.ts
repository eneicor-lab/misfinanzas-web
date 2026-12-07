Deno.serve(async request => {
 const origin=request.headers.get("origin");
 const allowed=origin==="https://appassets.androidplatform.net"?origin:"https://eneicor-lab.github.io";
 const headers={"Access-Control-Allow-Origin":allowed,"Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin","Cache-Control":"no-store"};
 const result=(status:number,body:object)=>Response.json(body,{status,headers});
 if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(request.method!=="POST")return result(405,{message:"Método no permitido"});
 const base=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const authorization=request.headers.get("authorization");
 const code=(await request.json().catch(()=>null))?.code;
 if(!base||!anon||!service)return result(503,{message:"Recuperación no disponible"});
 if(!authorization?.startsWith("Bearer ")||typeof code!=="string"||!/^[a-f0-9]{64}$/.test(code))return result(403,{message:"No se confirmó el código de recuperación"});
 try{
  const proof=await fetch(base+"/rest/v1/rpc/begin_emergency_recovery",{
   method:"POST",headers:{authorization,apikey:anon,"Content-Type":"application/json","Content-Profile":"mf_next"},
   body:JSON.stringify({p_code:code}),redirect:"error"
  });
  if(!proof.ok)return result(403,{message:"No se confirmó el código de recuperación"});
  const {owner,factors}=await proof.json();
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  if(!uuid.test(owner)||!Array.isArray(factors)||factors.some(id=>!uuid.test(id)))throw Error("Invalid recovery authorization");
  for(const factor of factors){
   const response=await fetch(base+"/auth/v1/admin/users/"+owner+"/factors/"+factor,{
    method:"DELETE",headers:{authorization:"Bearer "+service,apikey:service},redirect:"error"
   });
   if(!response.ok&&response.status!==404)throw Error("Factor reset failed");
  }
  return result(200,{ready:true});
 }catch{return result(502,{message:"Recuperación pendiente. Conserva esta sesión y reintenta."});}
});
