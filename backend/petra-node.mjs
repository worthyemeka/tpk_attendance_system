import {randomBytes,createHash} from "node:crypto";
import pg from "pg";
import {verifyNodeDatabase} from "./node-readiness.mjs";
import {nodeConnectionOptions,petraProjectRef} from "./node-connection.mjs";
import bcrypt from "bcryptjs";
import {importDirectory} from "./node-directory.mjs";
import {workspaceRead,workspaceUpdate} from "./node-workspace.mjs";
import {directoryRead,directoryReadPaths} from "./node-directory-reads.mjs";
import {transferRead,transferCreate,transferDecision} from "./node-transfers.mjs";
import {inviteAdmin,registerTeacher} from "./node-accounts.mjs";
import {publicSession,publicRegister,publicRequestStatus,publicPickupTicket,publicLookup,publicCheckin} from "./node-public-registration.mjs";
import {checkinRequests,approveCheckin} from "./node-checkins.mjs";
import {pickupLookup,assistedPickupLookup,completePickup} from "./node-pickup.mjs";
import {changeRosterState} from "./node-roster-state.mjs";

pg.types.setTypeParser(1082,value=>value);
const projectRef=petraProjectRef;
let pool;
function getPool(){
 if(pool)return pool;
 pool=new pg.Pool(nodeConnectionOptions());
 pool.on("error",()=>{});
 return pool;
}
export async function databaseReady(){return verifyNodeDatabase(getPool(),code=>console.error("[TPK database readiness]",code));}
const hash=s=>createHash("sha256").update(s).digest("hex");
const principal="select s.id,s.access_level,s.team_status,s.account_status,s.is_active,p.first_name,p.last_name,p.title,p.gender,p.profile_image_url,c.code,r.global_admin,r.is_minister";
const joins=" from tpk.staff_users s join tpk.teacher_profiles p on p.staff_user_id=s.id join tpk.campuses c on c.id=s.campus_id left join tpk.staff_workspace_roles r on r.staff_user_id=s.id ";
const eligible=row=>row?.is_active===1&&row.account_status==="VERIFIED"&&row.team_status!=="INACTIVE";
function teacher(row){
 const minister=!!row.is_minister,superAdmin=row.access_level==="TPK_SUPER_ADMIN";
 return {staffUserId:Number(row.id),campusCode:row.code,name:[row.first_name,row.last_name].join(" ").trim(),firstName:row.first_name,lastName:row.last_name,
 title:minister?"Min.":row.title||(row.gender==="FEMALE"?"Auntie":row.gender==="MALE"?"Uncle":""),
 accessLevel:row.access_level,teamStatus:row.team_status,profileImageUrl:row.profile_image_url,
 role:row.access_level==="EVENT_VOLUNTEER"?"Event Volunteer":"TPK Teacher",minister,globalAdmin:superAdmin&&!!row.global_admin,badge:minister?"minister":superAdmin?"admin":"teacher"};
}
async function body(req,limit=16384){
 const parts=[];let size=0;
 for await(const part of req){size+=part.length;if(size>limit)throw new SyntaxError();parts.push(part)}
 return JSON.parse(Buffer.concat(parts).toString());
}
async function registrationBody(req){
 if(!String(req.headers["content-type"]||"").startsWith("multipart/form-data"))return body(req);
 const parts=[];let size=0;
 for await(const part of req){size+=part.length;if(size>6*1024*1024)throw new SyntaxError();parts.push(part)}
 const form=await new Request("http://localhost/register",{method:"POST",headers:{"content-type":req.headers["content-type"]},body:Buffer.concat(parts)}).formData();
 return Object.fromEntries(form.entries());
}
async function authProvider(endpoint,payload){
 const key=process.env.TPK_SUPABASE_PUBLISHABLE_KEY;
 if(!key)return new Response(null,{status:503});
 return fetch("https://"+projectRef+".supabase.co/auth/v1/"+endpoint,{method:"POST",
  headers:{apikey:key,"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(10000)});
}
const dummy=bcrypt.hashSync(randomBytes(32).toString("hex"),10);
// This process is bound to loopback. A deployment with multiple instances
// also needs rate limiting at the shared gateway.
const attempts=new Map();
function limited(key,max,windowMs){
 const now=Date.now();
 if(attempts.size>10000)for(const [k,v] of attempts)if(v.until<=now)attempts.delete(k);
 if(attempts.size>10000&&!attempts.has(key))return true;
 let entry=attempts.get(key);
 if(!entry||entry.until<=now){entry={count:0,until:now+windowMs};attempts.set(key,entry)}
 return ++entry.count>max;
}
export async function handle(req,res){
 const pool=getPool();
 const send=(status,data)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(data))};
 const path=req.url.split("?")[0],post=req.method==="POST";
 if(path.startsWith("/api/v1/public/")&&path!=="/api/v1/public/campuses"){
 const query=new URL(req.url,"http://localhost").searchParams;
 let result;
 if(req.method==="GET"&&path==="/api/v1/public/service-session/current")result=await publicSession(pool,query.get("campusId"));
 else if(post&&path==="/api/v1/public/registrations")result=await publicRegister(pool,await body(req,1024*1024));
 else if(post&&path==="/api/v1/public/check-in/lookup")result=await publicLookup(pool,await body(req));
 else if(post&&path==="/api/v1/public/check-ins")result=await publicCheckin(pool,await body(req));
 else if(req.method==="GET"&&/^\/api\/v1\/public\/check-in-requests\/[a-f0-9]{64}$/.test(path))result=await publicRequestStatus(pool,path.split("/").at(-1));
 else if(req.method==="GET"&&/^\/api\/v1\/public\/pickup-tickets\/[a-f0-9]{64}$/.test(path))result=await publicPickupTicket(pool,path.split("/").at(-1));
 else return send(404,{success:false,error:{code:"ROUTE_NOT_FOUND",message:"Route unavailable."}});
 return result.error?send(result.status,{success:false,error:result.error}):send(result.status,{success:true,data:result.data});
 }
 if(req.method==="GET"&&path==="/api/v1/public/campuses"){
 const {rows}=await pool.query("select id::integer,code,case when code='PETRA-LEKKI' then 'TPK Lekki' else 'TPK Abuja' end as name from tpk.campuses where code in ('PETRA-LEKKI','PETRA-MABUSHI') order by id");
 return send(200,{success:true,data:rows});
 }
 if(req.method==="GET"&&path==="/api/teachers/register")return send(200,{endpoint:path,method:"POST",message:"Submit teacher registration details."});
 if(post&&path==="/api/teachers/register"){
 const input=await registrationBody(req);
 if(input.profilePhoto?.size)return send(422,{error:"Profile photo storage is not ready. Register without a photo and add it later."});
 const result=await registerTeacher(pool,input,authProvider);
 return result.error?send(result.status,{error:result.error}):send(result.status,result.data);
 }
 // Use Supabase email OTP verification before changing a local TPK password.
 // The Supabase identity does not grant TPK roles or campus access.
 if(post&&(path==="/api/teachers/email-code"||path==="/api/teachers/reset-password")){
 const input=await body(req);
 const email=String(input.email||"").trim().toLowerCase();
 if(limited("recovery:"+hash(email),10,15*60*1000))return send(429,{error:"Please wait before trying again."});
 const key=process.env.TPK_SUPABASE_PUBLISHABLE_KEY;
 if(!key)return send(503,{error:"Email recovery is unavailable."});
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(422,{error:"Enter a valid email."});
 const {rows}=await pool.query("select s.id from tpk.staff_users s join tpk.teacher_profiles p on p.staff_user_id=s.id where lower(trim(s.email))=$1 and s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' and s.access_level<>'EVENT_VOLUNTEER' limit 2",[email]);
 const provider=authProvider;
 if(path.endsWith("email-code")){
 const enabled=process.env.TPK_AUTH_MAIL_READY==="1";
 if(enabled&&rows.length===1){
  try{
   const response=await provider("otp",{email,create_user:true});
   if(!response.ok)console.error("[TPK recovery mail] provider status",response.status);
  }catch{
   console.error("[TPK recovery mail] provider connection failed");
  }
 }
 // The response must not reveal whether the address belongs to an account.
 return send(200,{enabled});
 }
 if(rows.length!==1||typeof input.password!=="string"||input.password.length<10||Buffer.byteLength(input.password)>72||!/^\d{6,10}$/.test(String(input.code||"")))return send(422,{error:"Check your email, code and password (10–72 bytes)."});
 const verified=await provider("verify",{email,type:"email",token:String(input.code)});
 const identity=verified.ok?await verified.json():null;
 if(!identity?.user?.email_confirmed_at||identity.user.email?.toLowerCase()!==email)return send(422,{error:"The code is invalid or expired."});
 const passwordHash=await bcrypt.hash(input.password,12);
 const client=await pool.connect();
 try{await client.query("begin");await client.query("update tpk.teacher_profiles set password_hash=$1 where staff_user_id=$2",[passwordHash,rows[0].id]);await client.query("update tpk.staff_sessions set revoked_at=now() where staff_user_id=$1 and revoked_at is null",[rows[0].id]);await client.query("commit");}
 catch(error){await client.query("rollback");throw error}finally{client.release()}
 return send(200,{changed:true});
 }
 if(post&&path==="/api/teachers/login"){
 const input=await body(req);
 const value=String(input?.identifier||input?.email||"").trim();
 if(limited("login:"+hash(value.toLowerCase()),20,15*60*1000))return send(429,{error:"Please wait before trying again."});
 if(!value||typeof input?.password!=="string"||!input.password)return send(422,{error:"Enter your email or WhatsApp number and password."});
 const email=value.includes("@");
 const phone=/^[+0-9 ().-]+$/.test(value)&&value.replace(/\D/g,"").match(/^(?:(?:00)?234)?0?([789]\d{9})$/);
 if(!email&&!phone)return send(422,{error:"Enter a valid Nigerian WhatsApp number or email."});
 const {rows}=await pool.query(principal+",p.password_hash"+joins+"where (c.code in ('PETRA-LEKKI','PETRA-MABUSHI') or s.access_level='EVENT_VOLUNTEER') and "+(email?"lower(trim(s.email))":"p.whatsapp_number_normalized")+"=$1 limit 2",[email?value.toLowerCase():"+234"+phone[1]]);
 const user=rows.length===1?rows[0]:null;
 if(!await bcrypt.compare(input.password,user?.password_hash||dummy)||!user)return send(401,{error:"Check your sign-in details or reset your password."});
 if(!eligible(user))return send(403,{error:"Please contact your campus Super Admin."});
 const token=randomBytes(32).toString("hex");
 const result=await pool.query("insert into tpk.staff_sessions(staff_user_id,token_hash,expires_at) select staff_user_id,$2,now()+interval '48 hours' from tpk.teacher_profiles where staff_user_id=$1 and password_hash=$3 returning expires_at",[user.id,hash(token),user.password_hash]);
 if(!result.rowCount)return send(401,{error:"Sign in again."});
 return send(200,{teacher:teacher(user),sessionToken:token,expiresAtMs:result.rows[0].expires_at.getTime(),serverTimeMs:Date.now()});
 }
 const token=req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
 if(!token)return send(401,{error:"Sign in required."});
 const workspacePath=path==="/api/v1/global/overview"||path==="/api/v1/global/admin-control"||/^\/api\/v1\/global\/admin-control\/\d+$/.test(path);
 const directoryReadPath=req.method==="GET"&&directoryReadPaths.has(path);
 const transferPath=path==="/api/v1/transfers"||path==="/api/v1/transfers/campuses"||/^\/api\/v1\/transfers\/\d+\/decision$/.test(path);
 const invitePath=post&&path==="/api/v1/admin-invites";
 const checkinPath=(req.method==="GET"&&path==="/api/v1/check-in-requests")||(post&&/^\/api\/v1\/check-in-requests\/\d+\/approve$/.test(path));
 const pickupPath=(req.method==="GET"&&path==="/api/v1/pickup-codes")||(post&&(path==="/api/v1/pickup-codes/assisted-lookup"||/^\/api\/v1\/pickup-codes\/\d+\/complete$/.test(path)));
 const rosterStatePath=req.method==="PATCH"&&path==="/api/v1/roster/month-state";
 if(workspacePath||directoryReadPath||transferPath||invitePath||checkinPath||pickupPath||rosterStatePath||(post&&["/api/v1/directory/import","/api/v1/directory/import/preview"].includes(path))){
 const {rows}=await pool.query("select s.id,s.campus_id,s.access_level,s.is_active,s.account_status,s.team_status,coalesce(r.global_admin,0) as global_admin from tpk.staff_sessions ss join tpk.staff_users s on s.id=ss.staff_user_id left join tpk.staff_workspace_roles r on r.staff_user_id=s.id where ss.token_hash=$1 and ss.revoked_at is null and ss.expires_at>now()",[hash(token)]);
 const actor=rows[0];
 if(!eligible(actor))return send(401,{success:false,error:{message:"Sign in again."}});
 const requested=req.headers["x-tpk-campus"];
 if(requested){
 if(actor.access_level!=="TPK_SUPER_ADMIN"||!actor.global_admin||!["PETRA-LEKKI","PETRA-MABUSHI"].includes(requested))return send(403,{success:false,error:{message:"Campus access unavailable."}});
 const campus=await pool.query("select id from tpk.campuses where code=$1",[requested]);
 if(!campus.rowCount)return send(404,{success:false,error:{message:"Campus unavailable."}});
 actor.campus_id=campus.rows[0].id;
 }
 if(rosterStatePath){
 const result=await changeRosterState(pool,actor,await body(req));
 return result.error?send(result.status,{success:false,error:{message:result.error}}):send(result.status,{success:true,data:result.data});
 }
 if(pickupPath){
 const result=req.method==="GET"?await pickupLookup(pool,actor,new URL(req.url,"http://localhost").searchParams.get("code"))
  :path.endsWith("/assisted-lookup")?await assistedPickupLookup(pool,actor,await body(req))
  :await completePickup(pool,actor,path.split("/").at(-2),await body(req));
 return result.error?send(result.status,{success:false,error:result.error}):send(result.status,{success:true,data:result.data});
 }
 if(checkinPath){
 const result=req.method==="GET"?await checkinRequests(pool,actor,new URL(req.url,"http://localhost").searchParams.get("serviceSessionId"))
  :await approveCheckin(pool,actor,path.split("/").at(-2));
 return result.error?send(result.status,{success:false,error:result.error}):send(result.status,{success:true,data:result.data});
 }
 if(invitePath){
 const result=await inviteAdmin(pool,actor,await body(req),authProvider,process.env.TPK_AUTH_MAIL_READY==="1"&&!!process.env.TPK_SUPABASE_PUBLISHABLE_KEY);
 return result.error?send(result.status,{success:false,error:{message:result.error}}):send(result.status,{success:true,data:result.data});
 }
 if(transferPath){
 let result;
 if(req.method==="GET"&&["/api/v1/transfers","/api/v1/transfers/campuses"].includes(path))result=await transferRead(pool,actor,path);
 else if(post&&path==="/api/v1/transfers")result=await transferCreate(pool,actor,await body(req));
 else if(post&&/^\/api\/v1\/transfers\/\d+\/decision$/.test(path))result=await transferDecision(pool,actor,path.split("/").at(-2),await body(req));
 else return send(405,{success:false,error:{message:"Method unavailable."}});
 return result.error?send(result.status,{success:false,error:result.error}):send(result.status,{success:true,data:result.data});
 }
 if(directoryReadPath){
 const result=await directoryRead(pool,actor,path);
 return result.error?send(result.status,{success:false,error:result.error}):send(result.status,{success:true,data:result.data});
 }
 if(workspacePath){
 const url=new URL(req.url,"http://localhost");
 let result;
 if(req.method==="GET"&&!/^\/api\/v1\/global\/admin-control\/\d+$/.test(path))result=await workspaceRead(pool,actor,path,url.searchParams);
 else if(req.method==="PATCH"&&/^\/api\/v1\/global\/admin-control\/\d+$/.test(path))result=await workspaceUpdate(pool,actor,path.split("/").at(-1),await body(req));
 else return send(405,{success:false,error:{message:"Method unavailable."}});
 return result.error?send(result.status,{success:false,error:result.error}):send(result.status,{success:true,data:result.data});
 }
 if(actor.access_level!=="TPK_SUPER_ADMIN")return send(403,{success:false,error:{message:"Super Admin access required."}});
 const input=await body(req,1024*1024);
 const result=await importDirectory(pool,actor,input.rows,path.endsWith("/preview"));
 if(result.error)return send(result.status,{success:false,error:{message:result.error}});
 return send(200,{success:true,data:result.data});
 }
 if(post&&path==="/api/teachers/logout"){
 await pool.query("update tpk.staff_sessions set revoked_at=now() where token_hash=$1",[hash(token)]);
 return send(200,{message:"Signed out."});
 }
 if(path==="/api/teachers/session"&&(post||req.method==="GET")){
 const expiry=" token_hash=$1 and revoked_at is null and expires_at>now()";
 if(post)await pool.query("update tpk.staff_sessions set expires_at=now()+interval '48 hours' where "+expiry+" and staff_user_id in (select id from tpk.staff_users where is_active=1 and account_status='VERIFIED' and team_status<>'INACTIVE')",[hash(token)]);
 const {rows}=await pool.query(principal+",ss.expires_at"+joins+"join tpk.staff_sessions ss on ss.staff_user_id=s.id where "+expiry,[hash(token)]);
 if(!eligible(rows[0]))return send(401,{error:"Sign in again."});
 return send(200,{teacher:teacher(rows[0]),expiresAtMs:rows[0].expires_at.getTime(),serverTimeMs:Date.now()});
 }
 send(404,{error:"Route unavailable."});
}
