import {randomBytes} from "node:crypto";
const fail=(status,code,message)=>({status,error:{code,message}});
const ok=data=>({status:200,data});
const one=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const rows=async(db,sql,args=[]) => (await db.query(sql,args)).rows;
const same=(a,b)=>String(a)===String(b);
async function canOperate(db,actor,service){
 if(actor.access_level==="TPK_SUPER_ADMIN")return true;
 
 return !!await one(db,`select 1 from tpk.roster_assignments ra join tpk.duty_types dt on dt.id=ra.duty_type_id
  join tpk.service_sessions target on target.id=$1 and target.campus_id=$2
  left join tpk.service_sessions assigned on assigned.id=ra.service_session_id
  where ra.user_id=$3 and dt.code in ('ATTENDANCE','HEAD_OF_SERVICE','ASSISTANT_HEAD_OF_SERVICE_1','ASSISTANT_HEAD_OF_SERVICE_2')
  and ra.status not in ('CANCELLED','REPLACED','ABSENT') and ra.assignment_date=target.service_date
  and (ra.service_session_id=$1 or ra.service_session_id is null or assigned.service_type=target.service_type) limit 1`,
  [service,actor.campus_id,actor.id]);
}
async function serviceFor(db,actor,id){
 return one(db,"select * from tpk.service_sessions where id=$1 and campus_id=$2",[id,actor.campus_id]);
}
function ticketUrl(token){
 return (process.env.TPK_FRONTEND_URL||process.env.FRONTEND_ORIGIN||"http://localhost:3000").replace(/\/$/,"")+"/pickup-ticket?token="+token;
}
async function validPickupDay(db,service){
 if(!service.service_type)return true;
 const zone=await one(db,`select (extract(isodow from $1::date)=7 and (now() at time zone timezone)::date=$1::date) valid
  from tpk.campuses where id=$2`,[service.service_date,service.campus_id]);
 return !!zone?.valid;
}
async function issueCode(db,service,family,guardian){
 if(!await validPickupDay(db,service))return null;
 // The caller holds the service row lock, serialising sequence allocation.
 const existing=await one(db,"select id,display_code,qr_token from tpk.service_pickup_codes where service_session_id=$1 and family_id=$2",[service.id,family]);
 if(existing)return existing;
 const n=await one(db,"select coalesce(max(sequence_number),0)+1 n from tpk.service_pickup_codes where service_session_id=$1",[service.id]);
 const number=Number(n.n),letter=service.service_type==="FIRST_SERVICE"?"A":"B";
 const code="TPK-"+letter+"-"+Number(service.id).toString(36).toUpperCase()+"-"+String(number).padStart(3,"0");
 return one(db,`insert into tpk.service_pickup_codes(service_session_id,family_id,guardian_id,sequence_number,display_code,qr_token)
  values($1,$2,$3,$4,$5,$6) returning id,display_code,qr_token`,[service.id,family,guardian,number,code,randomBytes(32).toString("hex")]);
}
export async function checkinRequests(pool,actor,session){
 if(!session){
  const current=await one(pool,`select id from tpk.service_sessions where campus_id=$1 and is_open=1
   and service_date=(now() at time zone 'Africa/Lagos')::date order by starts_at desc limit 1`,[actor.campus_id]);
  session=current?.id;
 }
 if(!session)return ok({serviceSessionId:null,canApprove:false,items:[]});
 if(!await serviceFor(pool,actor,session))return fail(403,"FORBIDDEN","Service unavailable for this campus.");
 if(!await canOperate(pool,actor,session))return ok({serviceSessionId:Number(session),canApprove:false,items:[]});
 const items=await rows(pool,`select r.id::integer,r.status,r.requested_at as "requestedAt",r.approved_at as "approvedAt",
  r.child_ids_json,r.request_token as "requestToken",g.first_name as "guardianFirstName",g.last_name as "guardianLastName",
  g.phone as "guardianPhone",f.surname,pc.display_code as "pickupCode",pc.qr_token as "qrToken"
  from tpk.check_in_requests r join tpk.guardians g on g.id=r.guardian_id join tpk.families f on f.id=r.family_id
  left join tpk.service_pickup_codes pc on pc.id=r.pickup_code_id where r.service_session_id=$1
  order by (r.status='PENDING') desc,r.requested_at desc`,[session]);
 for(const item of items){
  const ids=Array.isArray(item.child_ids_json)?item.child_ids_json:[];
  item.children=ids.length?await rows(pool,'select id::integer,first_name as "firstName",last_name as "lastName" from tpk.children where id=any($1::bigint[]) order by first_name',[ids]):[];
  item.ticketUrl=item.qrToken?ticketUrl(item.qrToken):null;
  delete item.qrToken;delete item.child_ids_json;
 }
 return ok({serviceSessionId:Number(session),canApprove:true,items});
}
export async function approveCheckin(pool,actor,id){
 const db=await pool.connect(),stop=async(s,c,m)=>{await db.query("rollback");return fail(s,c,m)};
 try{
  await db.query("begin");
  const request=await one(db,`select r.*,ss.campus_id from tpk.check_in_requests r
   join tpk.service_sessions ss on ss.id=r.service_session_id where r.id=$1 and ss.campus_id=$2 for update of r`,[id,actor.campus_id]);
  if(!request)return await stop(404,"CHECKIN_REQUEST_NOT_FOUND","Request unavailable.");
  const service=await one(db,"select * from tpk.service_sessions where id=$1 and campus_id=$2 for update",[request.service_session_id,actor.campus_id]);
  if(!await canOperate(db,actor,service.id))return await stop(403,"FORBIDDEN","You are not assigned to operate this service.");
  if(request.status!=="PENDING")return await stop(409,"CHECKIN_REQUEST_ALREADY_DECIDED","This request has already been decided.");
  if(!await validPickupDay(db,service))return await stop(409,"PICKUP_CODE_EXPIRED","This service's pickup window has expired.");
  const ids=Array.isArray(request.child_ids_json)?[...new Set(request.child_ids_json.map(Number))]:[];
  if(!ids.length)return await stop(422,"CHECKIN_REQUEST_INVALID","This request has no children.");
  const children=await rows(db,`select id,class_id,is_first_visit,first_name,last_name from tpk.children
   where family_id=$1 and id=any($2::bigint[]) and is_active=1 for update`,[request.family_id,ids]);
  if(children.length!==ids.length)return await stop(422,"CHECKIN_REQUEST_INVALID","A child is no longer available.");
  if(children.some(c=>!c.class_id))return await stop(409,"CLASS_ASSIGNMENT_REQUIRED","Assign each child to a class before approval.");
  for(const c of children)await db.query(`insert into tpk.attendance(service_session_id,check_in_request_id,child_id,class_id,status,source,is_first_visit,checked_in_at)
   values($1,$2,$3,$4,'CHECKED_IN','PARENT_QR',$5,now())
   on conflict(service_session_id,child_id) do update set check_in_request_id=excluded.check_in_request_id,
   class_id=excluded.class_id,source='PARENT_QR',is_first_visit=excluded.is_first_visit,
   checked_in_at=coalesce(tpk.attendance.checked_in_at,now()),
   status=case when tpk.attendance.status='PICKED_UP' then 'PICKED_UP' else 'CHECKED_IN' end`,
   [service.id,id,c.id,c.class_id,c.is_first_visit]);
  const code=await issueCode(db,service,request.family_id,request.guardian_id);
  if(!code)return await stop(409,"PICKUP_CODE_EXPIRED","Pickup code unavailable.");
  await db.query("update tpk.check_in_requests set status='APPROVED',approved_at=now(),approved_by_staff_user_id=$1,pickup_code_id=$2 where id=$3",[actor.id,code.id,id]);
  await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,'CHECKIN_REQUEST_APPROVED','CheckInRequest',$3,$4)",
   [actor.campus_id,actor.id,id,JSON.stringify({pickupCode:code.display_code,children:children.map(c=>Number(c.id))})]);
  await db.query("commit");
  return ok({id:Number(id),status:"APPROVED",pickupCode:code.display_code,pickupTicketUrl:ticketUrl(code.qr_token),childrenApproved:children.length});
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
