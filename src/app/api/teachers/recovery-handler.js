import {createHmac} from "node:crypto";

const project="jxrlraznobohpqjldfwq";
const reply=(body,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
const validEmail=email=>typeof email==="string"&&email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
const config=()=>{
 const secret=process.env.TPK_RECOVERY_RELAY_SECRET;
 const key=process.env.TPK_SUPABASE_PUBLISHABLE_KEY;
 const base=process.env.PHP_API_URL;
 if(!secret||secret.length<32||!key||!base){
  console.error("[TPK recovery config]",{signingKey:!!secret&&secret.length>=32,authKey:!!key,backendUrl:!!base});
  return null;
 }
 const url=new URL(base);
 if(url.protocol!=="https:"){
  console.error("[TPK recovery config] backend URL must use HTTPS");
  return null;
 }
 return {secret,key,relay:base.replace(/\/$/,"")+"/api/teachers/recovery-relay"};
};
async function relay(cfg,values){
 const body=JSON.stringify({...values,timestamp:Math.floor(Date.now()/1000)});
 const signature=createHmac("sha256",cfg.secret).update(body).digest("hex");
 const res=await fetch(cfg.relay,{method:"POST",headers:{"Content-Type":"application/json","X-TPK-Recovery-Signature":signature},body,cache:"no-store",signal:AbortSignal.timeout(12000)});
 if(!res.ok)throw Error("relay");
 return res.json();
}
async function provider(cfg,action,body){
 return fetch(`https://${project}.supabase.co/auth/v1/${action}`,{
  method:"POST",headers:{apikey:cfg.key,"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)
 });
}
export async function recovery(request,action){
 // Require same-origin JSON requests. Browsers cannot submit this content type
 // cross-origin without a successful CORS preflight.
 if(!request.headers.get("content-type")?.startsWith("application/json"))return reply({error:"Invalid request."},415);
 const origin=request.headers.get("origin");
 if(origin&&origin!==new URL(request.url).origin)return reply({error:"Invalid request."},403);
 let input;
 try{
  const raw=await request.text();
  if(raw.length>8192)return reply({error:"Invalid request."},413);
  input=JSON.parse(raw);
 }catch{return reply({error:"Invalid request."},400);}
 const email=String(input.email||"").trim().toLowerCase();
 if(!validEmail(email))return reply({error:"Enter a valid email."},422);
 let cfg;
 try{cfg=config();}catch{cfg=null;}
 if(!cfg)return reply({error:"Email recovery is temporarily unavailable.",configuration:{
  signingKey:(process.env.TPK_RECOVERY_RELAY_SECRET||"").length>=32,
  authKey:!!process.env.TPK_SUPABASE_PUBLISHABLE_KEY,
  backendUrl:!!process.env.PHP_API_URL,
  secureBackend:(()=>{try{return new URL(process.env.PHP_API_URL).protocol==="https:";}catch{return false;}})()
 }},503);
 try{
  const {eligible,version}=await relay(cfg,{action:"eligible",email});
  if(action==="send"){
   if(eligible){
    const result=await provider(cfg,"otp",{email,create_user:true});
    if(!result.ok)console.error("[TPK recovery] email provider status",result.status);
   }
   // Never disclose whether an address has a TPK account.
   return reply({enabled:true});
  }
  const password=input.password,code=String(input.code||"").trim();
  if(!eligible||typeof password!=="string"||password.trim().length<10||Buffer.byteLength(password)>72||!/^\d{6,10}$/.test(code))
   return reply({error:"Check the email, code and new password."},422);
  const verification=await provider(cfg,"verify",{email,type:"email",token:code});
  const identity=verification.ok?await verification.json():null;
  if(!identity?.user?.email_confirmed_at||identity.user.email?.toLowerCase()!==email)
   return reply({error:"The code is invalid or expired. Request a new one."},422);
  const result=await relay(cfg,{action:"reset",email,password,version});
  return reply(result);
 }catch{
  console.error("[TPK recovery] service unavailable");
  return reply({error:"Email recovery is temporarily unavailable. Please try again."},503);
 }
}
