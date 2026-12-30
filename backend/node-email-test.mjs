import {createHash} from "node:crypto";
import pg from "pg";
import {nodeConnectionOptions} from "./node-connection.mjs";
import {sendResend} from "./node-notifications.mjs";

let pool;
export async function authorizeEmailTest(token,env=process.env,transport=fetch){
 if(!/^[a-f0-9]{64}$/i.test(token||""))return false;
 if(env.TPK_BACKEND_MODE==="node"){
  pool??=new pg.Pool(nodeConnectionOptions());
  const hash=createHash("sha256").update(token).digest("hex");
  const result=await pool.query(`select 1 from tpk.staff_sessions ss join tpk.staff_users s on s.id=ss.staff_user_id
   where ss.token_hash=$1 and ss.revoked_at is null and ss.expires_at>now() and s.is_active=1
   and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' and s.access_level='TPK_SUPER_ADMIN'`,[hash]);
  return result.rowCount===1;
 }
 // During the migration, validate the existing session with its current backend.
 let base;try{base=new URL(env.PHP_API_URL)}catch{return false}
 if(base.protocol!=="https:"||base.username||base.password)return false;
 const response=await transport(new URL("/api/teachers/session",base),{
  headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(10000)});
 if(!response.ok)return false;
 const session=await response.json();
 return session.teacher?.accessLevel==="TPK_SUPER_ADMIN";
}
export async function sendEmailTest(env=process.env,now=new Date(),transport=fetch){
 if(!env.RESEND_API_KEY)throw Error("Email is not configured");
 return sendResend({deliveryId:"test-"+now.toISOString().slice(0,10),name:"TPK team",
  email:"delivered@resend.dev",subject:"TPK email connection test",
  lines:["This is a test of the TribePetra Kids email connection."],path:"/account/settings"},
  {origin:"https://tribepetra-kids.vercel.app",from:"tpk@mail.faithconf.org",key:env.RESEND_API_KEY},transport);
}
