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
 }catch{
  return Response.json({ready:false},{status:503,headers:{"Cache-Control":"no-store"}});
 }
}
