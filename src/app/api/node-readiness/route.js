import {databaseReady} from "../../../../backend/petra-node.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function GET(){
 if(!["shadow","node"].includes(process.env.TPK_BACKEND_MODE)){
  return new Response(null,{status:404});
 }
 try{
  const ready=await databaseReady();
  return Response.json({ready},{status:ready?200:503,headers:{"Cache-Control":"no-store"}});
 }catch(error){
  // Log only a driver error code, never connection strings or credentials.
  const code=typeof error?.code==="string" && /^[A-Z0-9_]{1,48}$/.test(error.code) ? error.code : "CONNECTION_FAILED";
  console.error("[TPK database readiness]",code);
  return Response.json({ready:false},{status:503,headers:{"Cache-Control":"no-store"}});
 }
}
