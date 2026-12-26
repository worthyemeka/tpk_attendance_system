import {createServer} from "node:http";
import {randomBytes,createHash} from "node:crypto";
import pg from "pg";
import bcrypt from "bcryptjs";

const url=new URL(process.env.TPK_POSTGRES_URL);
url.search="";
const pool=new pg.Pool({connectionString:url.href,ssl:{rejectUnauthorized:true},max:5,connectionTimeoutMillis:5000});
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
async function body(req){
 const parts=[];let size=0;
 for await(const part of req){size+=part.length;if(size>16384)throw new SyntaxError();parts.push(part)}
 return JSON.parse(Buffer.concat(parts).toString());
}
const dummy=bcrypt.hashSync(randomBytes(32).toString("hex"),10);
async function handle(req,res){
 const send=(status,data)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"});res.end(JSON.stringify(data))};
 const path=req.url.split("?")[0],post=req.method==="POST";
 if(req.method==="GET"&&path==="/api/v1/public/campuses"){
 const {rows}=await pool.query("select id::integer,code,case when code='PETRA-LEKKI' then 'TPK Lekki' else 'TPK Abuja' end as name from tpk.campuses where code in ('PETRA-LEKKI','PETRA-MABUSHI') order by id");
 return send(200,{success:true,data:rows});
 }
 if(post&&path==="/api/teachers/login"){
 const input=await body(req);
 const value=String(input?.identifier||input?.email||"").trim();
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
createServer((req,res)=>{handle(req,res).catch(e=>{res.writeHead(e instanceof SyntaxError?400:503,{"Content-Type":"application/json"});res.end(JSON.stringify({error:"Could not process this request."}))})}).listen(8100,"127.0.0.1");

