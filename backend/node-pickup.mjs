const fail=(status,code,message)=>({status,error:{code,message}});
const ok=data=>({status:200,data});
const one=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const ticketUrl=token=>(process.env.TPK_FRONTEND_URL||process.env.FRONTEND_ORIGIN||"http://localhost:3000").replace(/\/$/,"")+"/pickup-ticket?token="+token;

async function valid(db,id){
 const r=await one(db,"select (ss.service_type is null or (extract(isodow from ss.service_date)=7 and (now() at time zone coalesce(nullif(cp.timezone,''),'Africa/Lagos'))::date=ss.service_date)) valid from tpk.service_pickup_codes pc join tpk.service_sessions ss on ss.id=pc.service_session_id join tpk.campuses cp on cp.id=ss.campus_id where pc.id=$1",[id]);
 return !!r?.valid;
}
async function canRelease(db,actor,session){
 if(actor.access_level==="TPK_SUPER_ADMIN")return true;
 return !!await one(db,"select 1 from tpk.roster_assignments ra join tpk.duty_types dt on dt.id=ra.duty_type_id join tpk.service_sessions target on target.id=$1 and target.campus_id=$2 left join tpk.service_sessions assigned on assigned.id=ra.service_session_id where ra.user_id=$3 and dt.code in ('ASSEMBLY','ATTENDANCE','HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2') and ra.status not in ('CANCELLED','REPLACED','ABSENT') and ra.assignment_date=target.service_date and (ra.service_session_id=$1 or ra.service_session_id is null or assigned.service_type=target.service_type) limit 1",[session,actor.campus_id,actor.id]);
}
async function details(db,code){
 if(!await valid(db,code.id))return fail(410,"PICKUP_CODE_EXPIRED","This pickup code has expired.");
 code.children=(await db.query("select a.id as \"attendanceId\",c.first_name as \"firstName\",c.last_name as \"lastName\",cl.name as \"className\",a.status from tpk.attendance a join tpk.children c on c.id=a.child_id left join tpk.classes cl on cl.id=a.class_id join tpk.service_pickup_codes pc on pc.service_session_id=a.service_session_id and pc.family_id=c.family_id where pc.id=$1 and a.status in ('CHECKED_IN','PICKUP_REQUESTED') order by c.first_name",[code.id])).rows;
 code.pickupTicketUrl=ticketUrl(code.ticketToken);delete code.ticketToken;
 return ok(code);
}
const select='select pc.id,pc.display_code as "pickupCode",pc.qr_token as "ticketToken",pc.collected_at as "collectedAt",f.surname,ss.name as "serviceName" from tpk.service_pickup_codes pc join tpk.families f on f.id=pc.family_id join tpk.service_sessions ss on ss.id=pc.service_session_id';
export async function pickupLookup(db,actor,input){
 const value=String(input||"").trim().replace(/^TPK-PICKUP:/,"");
 if(!value)return fail(422,"VALIDATION_ERROR","Scan a pickup QR code or enter a pickup code.");
 const field=/^[a-f0-9]{64}$/i.test(value)?"pc.qr_token":"pc.display_code";
 const code=await one(db,select+" where ss.campus_id=$1 and "+field+"=$2 order by pc.id desc limit 1",[actor.campus_id,value]);
 return code?details(db,code):fail(404,"PICKUP_CODE_NOT_FOUND","This pickup code is not available at this campus.");
}
export async function assistedPickupLookup(db,actor,input){
 const first=String(input.firstName||"").trim(),last=String(input.lastName||"").trim(),dob=String(input.dateOfBirth||"").trim();
 if(!first||!last||!/^\d{4}-\d{2}-\d{2}$/.test(dob)||!Number.isFinite(Date.parse(dob)))return fail(422,"VALIDATION_ERROR","Enter the child's first name, last name and date of birth.");
 const code=await one(db,select+" join tpk.attendance a on a.service_session_id=pc.service_session_id join tpk.children c on c.id=a.child_id and c.family_id=pc.family_id where ss.campus_id=$1 and lower(c.first_name)=lower($2) and lower(c.last_name)=lower($3) and c.date_of_birth=$4::date and a.status in ('CHECKED_IN','PICKUP_REQUESTED') and ($5::bigint is null or pc.service_session_id=$5) order by ss.service_date desc,pc.id desc limit 1",[actor.campus_id,first,last,dob,input.serviceSessionId||null]);
 if(!code)return fail(404,"ASSISTED_PICKUP_NOT_FOUND","We could not verify a checked-in child with those details.");
 const result=await details(db,code);
 if(!result.error)await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,'PICKUP_ASSISTED_BIRTH_DATE_VERIFIED','PickupCode',$3,$4)",[actor.campus_id,actor.id,code.id,JSON.stringify({pickupCode:code.pickupCode})]);
 return result;
}
export async function completePickup(pool,actor,id,input){
 const method=input.verificationMethod||"PICKUP_CODE";
 if(!["PICKUP_CODE","QR_CODE","ASSISTED_BIRTH_DATE"].includes(method))return fail(422,"VALIDATION_ERROR","Use an approved pickup verification method.");
 const db=await pool.connect(),stop=async(s,c,m)=>{await db.query("rollback");return fail(s,c,m)};
 try{
  await db.query("begin");
  const code=await one(db,"select pc.* from tpk.service_pickup_codes pc join tpk.service_sessions ss on ss.id=pc.service_session_id where pc.id=$1 and ss.campus_id=$2 for update of pc",[id,actor.campus_id]);
  if(!code)return await stop(404,"PICKUP_CODE_NOT_FOUND","This pickup code is not available.");
  if(!await valid(db,id))return await stop(410,"PICKUP_CODE_EXPIRED","This pickup code has expired.");
  if(!await canRelease(db,actor,code.service_session_id))return await stop(403,"FORBIDDEN","Pickup is read-only unless you are today's Assembly lead.");
  if(code.collected_at)return await stop(409,"PICKUP_ALREADY_COMPLETED","This pickup code has already been used.");
  const updated=await db.query("update tpk.attendance a set status='PICKED_UP',picked_up_at=now() from tpk.children c where c.id=a.child_id and a.service_session_id=$1 and c.family_id=$2 and a.status in ('CHECKED_IN','PICKUP_REQUESTED') returning a.id",[code.service_session_id,code.family_id]);
  if(!updated.rows.length)return await stop(409,"NO_CHILDREN_TO_RELEASE","No children are awaiting pickup.");
  await db.query("update tpk.service_pickup_codes set collected_at=now(),collected_by_staff_user_id=$1 where id=$2",[actor.id,id]);
  const count=updated.rows.length;
  await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,'PICKUP_COMPLETED','PickupCode',$3,$4)",[actor.campus_id,actor.id,id,JSON.stringify({pickupCode:code.display_code,verificationMethod:method,childrenReleased:count})]);
  await db.query("commit");return ok({pickupCode:code.display_code,childrenReleased:count,completed:true});
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
