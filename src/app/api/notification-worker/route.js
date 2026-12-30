import {timingSafeEqual} from "node:crypto";
import pg from "pg";
import {nodeConnectionOptions} from "../../../../backend/node-connection.mjs";
import {mailConfiguration,processNotifications} from "../../../../backend/node-notifications.mjs";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=60;
let pool;
export async function GET(request){
 const secret=process.env.TPK_NOTIFICATION_CRON_SECRET;
 const actual=request.headers.get("authorization")||"";
 const expected="Bearer "+(secret||"");
 if(!secret||secret.length<32||Buffer.byteLength(actual)!==Buffer.byteLength(expected)||
  !timingSafeEqual(Buffer.from(actual),Buffer.from(expected)))return new Response(null,{status:401});
 const config=mailConfiguration();
 if(!config)return Response.json({ready:false},{status:503});
 try{
  pool??=new pg.Pool(nodeConnectionOptions());
  const result=await processNotifications(pool,config);
  return Response.json(result,{headers:{"Cache-Control":"no-store"}});
 }catch{
  console.error("[TPK notification worker] processing failed");
  return Response.json({error:"Notification processing failed."},{status:503});
 }
}
