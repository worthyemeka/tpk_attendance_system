import bcrypt from "bcryptjs";
const fail=(status,message)=>({status,error:message});
const ok=(data,status=200)=>({status,data});
const emailValid=s=>s.length<=150&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const clean=v=>String(v??"").trim();
const phone=v=>{
 const digits=clean(v).replace(/\D/g,"").replace(/^00/,"");
 const n=digits.match(/^(?:(?:234)?0?)?([789]\d{9})$/);
 return n?"+234"+n[1]:null;
};
const audit=async(db,campus,actor,action,type,id,meta)=>db.query(
 "insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,$3,$4,$5,$6)",
 [campus,actor,action,type,id,JSON.stringify(meta)]);
export async function inviteAdmin(pool,actor,input,provider,mailReady){
 if(actor.access_level!=="TPK_SUPER_ADMIN")return fail(403,"Super Admin access required.");
 const global=input.global===true;
 if(global&&!actor.global_admin)return fail(403,"Only a Global Admin can invite another Global Admin.");
 const email=clean(input.email).toLowerCase();
 if(!emailValid(email))return fail(422,"Check the email address.");
 if(!mailReady)return fail(503,"Email delivery is unavailable.");
 const db=await pool.connect();
 const stop=async(s,m)=>{await db.query("rollback");return fail(s,m)};
 try{
  await db.query("begin");
  if((await db.query("select id from tpk.staff_users where lower(trim(email))=$1",[email])).rowCount)return await stop(409,"Use team access controls for an existing account.");
  // Serialise invitations for the same email, including when no row exists.
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[email]);
  const prior=await db.query("select 1 from tpk.admin_invites where email=$1 and expires_at>now() for update",[email]);
  if(prior.rowCount)return await stop(409,"An invitation is already pending.");
  await db.query("delete from tpk.admin_invites where email=$1",[email]);
  await db.query("insert into tpk.admin_invites(email,campus_id,global_admin,issuer,expires_at) values($1,$2,$3,$4,now()+interval '1 hour')",[email,actor.campus_id,global?1:0,actor.id]);
  const sent=await provider("otp",{email,create_user:true});
  if(!sent.ok)return await stop(503,"Email delivery is unavailable. No invitation was created.");
  await audit(db,actor.campus_id,actor.id,"ADMIN_INVITED","Campus",actor.campus_id,{global});
  await db.query("commit");return ok({sent:true});
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
export async function registerTeacher(pool,input,provider){
 const code=clean(input.campusCode),email=clean(input.email).toLowerCase(),gender=clean(input.gender).toUpperCase();
 const first=clean(input.firstName).replace(/\s+/g," "),last=clean(input.lastName).replace(/\s+/g," ");
 const address=clean(input.residentialAddress),birth=clean(input.birthDate),whatsapp=phone(input.whatsappNumber);
 const mobile=clean(input.mobileNumber)?phone(input.mobileNumber):whatsapp;
 const date=new Date(birth+"T00:00:00Z");
 if(!["PETRA-LEKKI","PETRA-MABUSHI"].includes(code)||!emailValid(email)||!["FEMALE","MALE"].includes(gender)
  ||!first||!last||first.length>100||last.length>100||!address||!whatsapp||!mobile
  ||!/^\d{4}-\d{2}-\d{2}$/.test(birth)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==birth||birth>new Date().toISOString().slice(0,10)
  ||typeof input.password!=="string"||input.password.length<8||Buffer.byteLength(input.password)>72||input.password!==input.confirmPassword)
  return fail(422,"Complete the required details and check your password.");
 const inviteCode=clean(input.inviteCode);
 if(inviteCode&&!/^\d{6,10}$/.test(inviteCode))return fail(422,"Check your invitation code.");
 // An invitation only grants access after the invited email has been verified.
 if(inviteCode){
  const check=await provider("verify",{email,type:"email",token:inviteCode});
  const identity=check.ok?await check.json():null;
  if(!identity?.user?.email_confirmed_at||identity.user.email?.toLowerCase()!==email)return fail(422,"The invitation code is invalid or expired.");
 }
 const passwordHash=await bcrypt.hash(input.password,12);
 const db=await pool.connect();
 const stop=async(s,m)=>{await db.query("rollback");return fail(s,m)};
 try{
  await db.query("begin");
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,0))",[email]);
  await db.query("select pg_advisory_xact_lock(hashtextextended($1,1))",[whatsapp]);
  const campus=(await db.query("select id from tpk.campuses where code=$1",[code])).rows[0];
  if(!campus)return await stop(503,"This campus is unavailable.");
  const existing=await db.query(`select s.email from tpk.staff_users s left join tpk.teacher_profiles p on p.staff_user_id=s.id
   where lower(trim(s.email))=$1 or p.whatsapp_number_normalized=$2 limit 1`,[email,whatsapp]);
  if(existing.rowCount)return await stop(409,"An account already exists. Please sign in or reset your password.");
  let invite=null;
  if(inviteCode){
   invite=(await db.query(`select i.* from tpk.admin_invites i join tpk.staff_users s on s.id=i.issuer
    left join tpk.staff_workspace_roles r on r.staff_user_id=s.id where i.email=$1 and i.campus_id=$2 and i.expires_at>now()
    and s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' and s.access_level='TPK_SUPER_ADMIN'
    and (r.global_admin=1 or (s.campus_id=i.campus_id and i.global_admin=0)) for update of i`,[email,campus.id])).rows[0];
   if(!invite)return await stop(422,"This invitation is no longer available.");
  }
  const staff=(await db.query(`insert into tpk.staff_users(campus_id,name,email,role,access_level,team_status,account_status,is_active)
   values($1,$2,$3,'VIEWER',$4,'ACTIVE','VERIFIED',1) returning id`,[campus.id,first+" "+last,email,invite?"TPK_SUPER_ADMIN":"TPK_ADMIN"])).rows[0];
  await db.query(`insert into tpk.teacher_profiles(staff_user_id,title,first_name,last_name,birth_date,gender,marital_status,primary_phone,
   secondary_phone,residential_address,emergency_contact,emergency_relationship_phone,password_hash,whatsapp_number,
   whatsapp_number_normalized,mobile_number,mobile_number_normalized,whatsapp_verified_at)
   values($1,$2,$3,$4,$5,$6,'Not provided',$7,$8,$9,'Not provided','Not provided',$10,$7,$7,$11,$11,now())`,
   [staff.id,gender==="FEMALE"?"Auntie":"Uncle",first,last,birth,gender,whatsapp,mobile===whatsapp?null:mobile,address,passwordHash,mobile===whatsapp?null:mobile]);
  if(invite){
   if(invite.global_admin)await db.query("insert into tpk.staff_workspace_roles(staff_user_id,is_minister,global_admin) values($1,0,1)",[staff.id]);
   await db.query("delete from tpk.admin_invites where email=$1",[email]);
   await audit(db,campus.id,staff.id,"ADMIN_INVITE_ACCEPTED","StaffUser",staff.id,{global:!!invite.global_admin});
  }
  await audit(db,campus.id,staff.id,"TEACHER_REGISTERED","StaffUser",staff.id,{});
  await db.query("commit");return ok({message:"Account created. You can now sign in."},201);
 }catch(e){await db.query("rollback");if(e.code==="23505")return fail(409,"An account already exists.");throw e}finally{db.release()}
}
