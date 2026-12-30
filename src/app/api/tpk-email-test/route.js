import {authorizeEmailTest,sendEmailTest} from "../../../../backend/node-email-test.mjs";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request){
 const token=request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
 if(!token)return Response.json({error:"Sign in required."},{status:401});
 try{
  if(!await authorizeEmailTest(token))return Response.json({error:"Super Admin access required."},{status:403});
  await sendEmailTest();
  return Response.json({success:true},{headers:{"Cache-Control":"no-store"}});
 }catch{return Response.json({error:"The test email could not be sent."},{status:503});}
}
