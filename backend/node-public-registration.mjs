import {createHash,randomBytes} from "node:crypto";
import {ensureSundaySessions} from "./node-sunday-schedule.mjs";
const fail=(status,code,message)=>({status,error:{code,message}});
const ok=(data,status=200)=>({status,data});
const clean=v=>String(v??"").trim().replace(/\s+/g," ");
const phone=v=>{
 let n=clean(v).replace(/\D/g,"");
 if(n.startsWith("234")&&n.length===13)n="0"+n.slice(3);
 return /^0\d{10}$/.test(n)?n:null;
};
const one=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const rows=async(db,sql,args=[]) => (await db.query(sql,args)).rows;
const localDate=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Africa/Lagos",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).reduce((o,p)=>(o[p.type]=p.value,o),{});
function clock(){
 const d=localDate(),date=d.year+"-"+d.month+"-"+d.day;
 const time=new Intl.DateTimeFormat("en-GB",{timeZone:"Africa/Lagos",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date());
 return {date,time,sunday:new Date(date+"T00:00:00Z").getUTCDay()===0};
}
function age(birth,today){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(birth))return null;
 const d=new Date(birth+"T00:00:00Z");
 if(Number.isNaN(d.getTime())||d.toISOString().slice(0,10)!==birth||birth>today)return null;
 return Number(today.slice(0,4))-Number(birth.slice(0,4))-(today.slice(5)<birth.slice(5)?1:0);
}
async function campus(db,id){
 if(id&&!Number.isSafeInteger(Number(id)))return null;
 return one(db,`select id,name,code,timezone from tpk.campuses where code in ('PETRA-LEKKI','PETRA-MABUSHI')
  and ($1::bigint is null or id=$1) order by id limit 1`,[id?Number(id):null]);
}
async function sessions(db,campusId,at){
 if(!at.sunday||at.time<"06:00"||at.time>="14:00")return [];
 return rows(db,`select id::integer,service_date::text as "serviceDate",service_type as "serviceType",name,
  starts_at::text as "startsAt",ends_at::text as "endsAt" from tpk.service_sessions
  where campus_id=$1 and service_date=$2 and service_type is not null and is_open=1 order by starts_at,id`,[campusId,at.date]);
}
export async function publicSession(pool,campusId){
 const cp=await campus(pool,campusId);
 if(!cp)return fail(422,"CAMPUS_NOT_FOUND","Choose a campus from the list.");
 const at=clock();
 if(at.sunday&&at.time>="06:00"&&at.time<"14:00"){
  const db=await pool.connect();
  try{await db.query("begin");await ensureSundaySessions(db,cp.id,at.date);await db.query("commit")}
  catch(e){await db.query("rollback");throw e}finally{db.release()}
 }
 const available=await sessions(pool,cp.id,at);
 return ok(available.length?{...available[0],services:available}:null);
}
export async function publicRegister(pool,payload){
 const g=payload.guardian,children=payload.children,at=clock();
 if(!g||!Array.isArray(children)||!children.length||children.length>100)return fail(422,"VALIDATION_ERROR","Provide children and guardian details.");
 if(!clean(g.firstName)||!clean(g.lastName)||!clean(g.relationship))return fail(422,"VALIDATION_ERROR","Complete the guardian details.");
 const primary=phone(g.primaryPhone),secondary=g.secondaryPhone?phone(g.secondaryPhone):null;
 if(!primary||(g.secondaryPhone&&!secondary))return fail(422,"INVALID_PHONE","Enter valid Nigerian phone numbers.");
 for(const c of children){
  const years=age(clean(c?.dateOfBirth),at.date);
  if(years===null||!clean(c?.firstName)||!clean(c?.lastName)||!["MALE","FEMALE"].includes(clean(c?.gender).toUpperCase()))
   return fail(422,"VALIDATION_ERROR","Complete each child's name, date of birth and gender.");
  if(years<2)return fail(422,"CHILD_TOO_YOUNG","Children can register with TPK from their second birthday.");
 }
 const pickup=payload.registrationOnly===true?{mode:"SELF"}:payload.pickup||{mode:"SELF"};
 if(!["SELF","OTHER"].includes(pickup.mode)||(pickup.mode==="OTHER"&&(!phone(pickup.phone)||!clean(pickup.fullName)||!clean(pickup.relationship))))
  return fail(422,"INVALID_PICKUP","Complete the authorised pickup details.");
 const key=clean(payload.submissionKey);
 if(key&&!/^[a-f0-9]{32,64}$/.test(key))return fail(422,"INVALID_SUBMISSION","Reload the form and try again.");
 const requestHash=createHash("sha256").update(JSON.stringify(payload)).digest("hex");
 const db=await pool.connect();
 const stop=async(s,code,message)=>{await db.query("rollback");return fail(s,code,message)};
 try{
  await db.query("begin");
  const cp=await campus(db,payload.campusId);
  if(!cp)return await stop(422,"CAMPUS_NOT_FOUND","Choose a campus from the list.");
  if(key){
   await db.query("insert into tpk.public_registration_submissions(submission_key,request_hash) values($1,$2) on conflict(submission_key) do nothing",[key,requestHash]);
   const receipt=await one(db,"select request_hash,response_json from tpk.public_registration_submissions where submission_key=$1 for update",[key]);
   if(receipt.request_hash!==requestHash)return await stop(409,"SUBMISSION_CHANGED","This submission changed. Review the form and try again.");
   if(receipt.response_json){await db.query("commit");return ok(typeof receipt.response_json==="string"?JSON.parse(receipt.response_json):receipt.response_json,202)}
  }
  let service=null;
  if(payload.registrationOnly!==true){
   if(at.sunday&&at.time>="06:00"&&at.time<"14:00")await ensureSundaySessions(db,cp.id,at.date);
   const available=await sessions(db,cp.id,at);
   if(payload.serviceSessionId)service=available.find(s=>String(s.id)===String(payload.serviceSessionId));
   else service=available.find(s=>s.serviceType===clean(payload.serviceStay).toUpperCase())||available[0];
   if(!service)return await stop(409,"SERVICE_SESSION_NOT_OPEN","Check-in is closed. Choose registration only to save the details.");
  }
  await db.query("select id from tpk.campuses where id=$1 for update",[cp.id]);
  const guardians=await rows(db,`select g.phone,g.secondary_phone from tpk.guardians g join tpk.families f on f.id=g.family_id
   where f.campus_id=$1 and f.is_active=1`,[cp.id]);
  if(guardians.some(x=>phone(x.phone)===primary||phone(x.secondary_phone)===primary))
   return await stop(409,"REGISTERED_FAMILY_FOUND","This guardian is already registered. Use Add a sibling or Returning family.");
  const family=await one(db,"insert into tpk.families(campus_id,family_code,surname,phone,email,home_address) values($1,$2,$3,$4,$5,$6) returning id",
   [cp.id,"TPK-"+at.date.slice(0,4)+"-"+randomBytes(6).toString("hex").toUpperCase(),clean(g.lastName),primary,clean(g.email)||null,clean(g.address)||null]);
  const guardian=await one(db,`insert into tpk.guardians(family_id,first_name,last_name,phone,secondary_phone,email,relationship,is_primary,is_authorized)
   values($1,$2,$3,$4,$5,$6,$7,1,1) returning id`,[family.id,clean(g.firstName),clean(g.lastName),primary,secondary,clean(g.email)||null,clean(g.relationship)]);
  const registered=[],seen=new Set();
  for(const c of children){
   const first=clean(c.firstName),last=clean(c.lastName),dob=clean(c.dateOfBirth),key=[first,last,dob].join("|").toLowerCase();
   if(seen.has(key))return await stop(409,"DUPLICATE_CHILD","A child appears twice in this submission.");
   seen.add(key);
   const cls=await one(db,`select id from tpk.classes where campus_id=$1 and is_active=1 and $2 between min_age and max_age order by display_order,id limit 1`,[cp.id,age(dob,at.date)]);
   const child=await one(db,`insert into tpk.children(family_id,class_id,first_name,last_name,date_of_birth,gender,joined_at,is_active,is_first_visit,class_assignment_required,source_system,source_record_key)
    values($1,$2,$3,$4,$5,$6,$7,1,1,$8,'public-parent-registration',$9) returning id`,
   [family.id,cls?.id||null,first,last,dob,clean(c.gender).toUpperCase(),at.date,cls?0:1,randomBytes(24).toString("hex")]);
   await db.query("insert into tpk.child_guardians(child_id,guardian_id,relationship,is_primary,authorised_pickup) values($1,$2,$3,1,1)",[child.id,guardian.id,clean(g.relationship)]);
   if(clean(c.careInformation))await db.query("insert into tpk.child_care_profiles(child_id,other_relevant_care_information) values($1,$2)",[child.id,clean(c.careInformation)]);
   registered.push({id:Number(child.id),firstName:first,lastName:last,classId:cls?Number(cls.id):null,classAssignmentRequired:!cls,checkedIn:false});
  }
  if(pickup.mode==="OTHER"){
   const [first,...rest]=clean(pickup.fullName).split(" ");
   await db.query("insert into tpk.authorized_pickups(family_id,first_name,last_name,phone,relationship,is_active) values($1,$2,$3,$4,$5,1)",
    [family.id,first,rest.join(" ")||"Pickup",phone(pickup.phone),clean(pickup.relationship)]);
  }
  let request=null;
  if(service){
   const token=randomBytes(32).toString("hex");
   request=await one(db,`insert into tpk.check_in_requests(campus_id,service_session_id,family_id,guardian_id,child_ids_json,pickup_details_json,request_token)
    values($1,$2,$3,$4,$5,$6,$7) returning id,request_token`,
    [cp.id,service.id,family.id,guardian.id,JSON.stringify(registered.map(c=>c.id)),JSON.stringify({pickup,serviceStay:payload.serviceStay||null}),token]);
  }
  const result={familyId:Number(family.id),guardianId:Number(guardian.id),serviceSessionId:service?Number(service.id):null,
   status:request?"PENDING":"REGISTERED",requestToken:request?.request_token||null,children:registered};
  await db.query("insert into tpk.audit_logs(campus_id,action,entity_type,entity_id,metadata) values($1,'PUBLIC_CHILDREN_REGISTERED','Family',$2,$3)",
   [cp.id,family.id,JSON.stringify({guardianId:Number(guardian.id),childIds:registered.map(c=>c.id),serviceSessionId:result.serviceSessionId,checkInRequestId:request?Number(request.id):null})]);
  if(key)await db.query("update tpk.public_registration_submissions set response_json=$1 where submission_key=$2",[JSON.stringify(result),key]);
  await db.query("commit");return ok(result,202);
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
export async function publicRequestStatus(pool,token){
 if(!/^[a-f0-9]{64}$/.test(token))return fail(422,"INVALID_REQUEST","Invalid request.");
 const r=await one(pool,`select r.id,r.status,r.requested_at as "requestedAt",r.approved_at as "approvedAt",
  r.decision_note as "decisionNote",r.child_ids_json,r.family_id,pc.display_code as "pickupCode",pc.qr_token as "qrToken",
  pc.id as "pickupCodeId" from tpk.check_in_requests r left join tpk.service_pickup_codes pc on pc.id=r.pickup_code_id where r.request_token=$1`,[token]);
 if(!r)return fail(404,"REQUEST_NOT_FOUND","This check-in request is unavailable.");
 const ids=Array.isArray(r.child_ids_json)?r.child_ids_json:[];
 r.children=ids.length?await rows(pool,`select first_name as "firstName",concat(left(last_name,1),'.') as "lastInitial"
  from tpk.children where id=any($1::bigint[]) order by first_name`,[ids]):[];
 delete r.child_ids_json;delete r.family_id;
 if(r.qrToken){
  const state=await pickupState(pool,r.pickupCodeId);
  r.pickupCodeExpired=!state.valid;r.pickupCodeExpiresAt=state.expiresAt;
  if(state.valid)r.pickupTicketUrl=ticketUrl(r.qrToken);else{r.pickupCode=null;r.pickupTicketUrl=null}
 }
 delete r.qrToken;delete r.pickupCodeId;
 return ok(r);
}
function ticketUrl(token){
 const origin=(process.env.TPK_FRONTEND_URL||process.env.FRONTEND_ORIGIN||"http://localhost:3000").replace(/\/$/,"");
 return origin+"/pickup-ticket?token="+encodeURIComponent(token);
}
async function pickupState(pool,id){
 const s=await one(pool,`select ss.service_date::text as date,ss.service_type,cp.timezone from tpk.service_pickup_codes pc
  join tpk.service_sessions ss on ss.id=pc.service_session_id join tpk.campuses cp on cp.id=ss.campus_id where pc.id=$1`,[id]);
 if(!s)return {valid:false,expiresAt:null};
 if(!s.service_type)return {valid:true,expiresAt:null};
 // Compare local calendar dates in Postgres, including the campus time zone.
 const state=await one(pool,`select (extract(isodow from $1::date)=7 and (now() at time zone $2)::date=$1::date) valid,
  (($1::date+1)::timestamp at time zone $2)::text as expires from tpk.campuses limit 1`,[s.date,s.timezone||"Africa/Lagos"]);
 return {valid:state.valid,expiresAt:state.expires};
}
export async function publicPickupTicket(pool,token){
 if(!/^[a-f0-9]{64}$/.test(token))return fail(422,"INVALID_TICKET","Invalid pickup ticket.");
 const t=await one(pool,`select pc.id as "pickupCodeId",pc.display_code as "pickupCode",pc.qr_token as "qrToken",
  pc.collected_at as "collectedAt",ss.name as "serviceName",ss.service_date::text as "serviceDate",f.surname
  from tpk.service_pickup_codes pc join tpk.service_sessions ss on ss.id=pc.service_session_id
  join tpk.families f on f.id=pc.family_id where pc.qr_token=$1 limit 1`,[token]);
 if(!t)return fail(404,"TICKET_NOT_FOUND","This pickup ticket is unavailable.");
 const state=await pickupState(pool,t.pickupCodeId);
 if(!state.valid)return fail(410,"PICKUP_CODE_EXPIRED","This pickup ticket has expired.");
 t.children=await rows(pool,`select c.first_name as "firstName",concat(left(c.last_name,1),'.') as "lastInitial",cl.name as "className"
  from tpk.attendance a join tpk.children c on c.id=a.child_id left join tpk.classes cl on cl.id=a.class_id
  join tpk.service_pickup_codes pc on pc.service_session_id=a.service_session_id and pc.family_id=c.family_id
  where pc.qr_token=$1 order by c.first_name`,[token]);
 delete t.pickupCodeId;t.expiresAt=state.expiresAt;t.qrData="TPK-PICKUP:"+token;
 return ok(t);
}
async function serviceGuardian(db,sessionId,number){
 const guardians=await rows(db,`select g.id,g.family_id,g.first_name,g.phone,g.secondary_phone from tpk.guardians g
  join tpk.families f on f.id=g.family_id join tpk.service_sessions s on s.campus_id=f.campus_id
  where s.id=$1 and f.is_active=1 order by g.is_primary desc,g.id`,[sessionId]);
 const matches=guardians.filter(g=>phone(g.phone)===number||phone(g.secondary_phone)===number);
 return matches.length&&new Set(matches.map(g=>String(g.family_id))).size===1?matches[0]:null;
}
export async function publicLookup(pool,input){
 const number=phone(input.phone),session=Number(input.serviceSessionId);
 if(!number||!Number.isSafeInteger(session)||session<1)return fail(422,"VALIDATION_ERROR","A valid phone number and service session are required.");
 const guardian=await serviceGuardian(pool,session,number);
 if(!guardian)return ok({guardianFirstName:null,children:[]});
 const children=await rows(pool,`select c.id::integer,c.first_name as "firstName",concat(left(c.last_name,1),'.') as "lastInitial",
  cl.name as "className",a.checked_in_at as "checkedInAt",
  coalesce(a.status in ('CHECKED_IN','PICKED_UP') and (a.source='ASSISTED' or r.id is not null or pc.id is not null),false) as "alreadyCheckedIn"
  from tpk.child_guardians cg join tpk.children c on c.id=cg.child_id left join tpk.classes cl on cl.id=c.class_id
  left join tpk.attendance a on a.child_id=c.id and a.service_session_id=$1
  left join tpk.check_in_requests r on r.id=a.check_in_request_id and r.status='APPROVED'
  left join tpk.service_pickup_codes pc on pc.service_session_id=a.service_session_id and pc.family_id=c.family_id
  where cg.guardian_id=$2 and c.family_id=$3 and c.is_active=1 order by c.first_name`,[session,guardian.id,guardian.family_id]);
 return ok({guardianFirstName:guardian.first_name,children});
}
export async function publicCheckin(pool,input){
 const number=phone(input.phone),session=Number(input.serviceSessionId);
 const ids=Array.isArray(input.childIds)?[...new Set(input.childIds.map(Number))]:[];
 if(!number||!Number.isSafeInteger(session)||session<1||!ids.length||ids.length>100||ids.some(id=>!Number.isSafeInteger(id)||id<1))
  return fail(422,"VALIDATION_ERROR","Provide a valid phone number and selected children.");
 const at=clock();
 if(!at.sunday||at.time<"06:00"||at.time>="14:00")return fail(409,"SERVICE_SESSION_NOT_OPEN","Parent check-in is available on Sundays from 6:00 AM to 2:00 PM.");
 let pickup=input.pickup||{mode:"SELF"};
 if(typeof pickup==="string")pickup={...(input.picker||{}),mode:pickup};
 if(!["SELF","OTHER"].includes(pickup.mode))return fail(422,"INVALID_PICKUP","Choose who will collect your children.");
 if(pickup.mode==="OTHER"){
  pickup={mode:"OTHER",fullName:clean(pickup.fullName),relationship:clean(pickup.relationship),phone:phone(pickup.phone)};
  if(!pickup.fullName||!pickup.relationship||!pickup.phone)return fail(422,"INVALID_PICKUP","Complete the pickup person's details.");
 }else pickup={mode:"SELF"};
 const db=await pool.connect(),stop=async(s,c,m)=>{await db.query("rollback");return fail(s,c,m)};
 try{
  await db.query("begin");
  const service=await one(db,"select id,campus_id from tpk.service_sessions where id=$1 and service_date=$2 and is_open=1 and service_type is not null for update",[session,at.date]);
  if(!service)return await stop(409,"SERVICE_SESSION_NOT_OPEN","That service is not open.");
  const guardian=await serviceGuardian(db,session,number);
  if(!guardian)return await stop(404,"REGISTRATION_NOT_FOUND","We could not find a registration for that phone number.");
  const children=await rows(db,`select c.id::integer,c.first_name,c.last_name from tpk.children c
   join tpk.child_guardians cg on cg.child_id=c.id where cg.guardian_id=$1 and c.family_id=$2
   and c.id=any($3::bigint[]) and c.is_active=1 order by c.first_name`,[guardian.id,guardian.family_id,ids]);
  if(children.length!==ids.length)return await stop(403,"CHILD_NOT_AUTHORISED","A selected child is not linked to this registration.");
  let request=await one(db,"select id,request_token from tpk.check_in_requests where service_session_id=$1 and family_id=$2 and status='PENDING' order by id desc limit 1 for update",[session,guardian.family_id]);
  const details=JSON.stringify({pickup,serviceStay:input.serviceStay||null});
  if(request)await db.query("update tpk.check_in_requests set guardian_id=$1,child_ids_json=$2,pickup_details_json=$3,requested_at=now() where id=$4",
   [guardian.id,JSON.stringify(ids),details,request.id]);
  else request=await one(db,`insert into tpk.check_in_requests(campus_id,service_session_id,family_id,guardian_id,child_ids_json,pickup_details_json,request_token)
   values($1,$2,$3,$4,$5,$6,$7) returning id,request_token`,[service.campus_id,session,guardian.family_id,guardian.id,JSON.stringify(ids),details,randomBytes(32).toString("hex")]);
  await db.query("insert into tpk.audit_logs(campus_id,action,entity_type,entity_id,metadata) values($1,'PUBLIC_CHECKIN_REQUESTED','CheckInRequest',$2,$3)",
   [service.campus_id,request.id,JSON.stringify({guardianId:Number(guardian.id),childIds:ids})]);
  await db.query("commit");
  return ok({serviceSessionId:session,status:"PENDING",requestToken:request.request_token,
   childrenRequested:children.map(c=>({id:c.id,firstName:c.first_name,lastName:c.last_name}))},202);
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
