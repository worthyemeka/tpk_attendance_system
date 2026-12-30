import {createHash} from "node:crypto";
import {localClock,addDays,reminderWindow,dutyLines,notice,rosterReminder,safeEmail,renderMail} from "./node-notification-plan.mjs";

const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const rows=async(db,sql,args=[]) => (await db.query(sql,args)).rows;
const active="s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' and s.access_level<>'EVENT_VOLUNTEER'";
async function staff(db,campus,id){
 return (await rows(db,`select s.id,s.campus_id,s.name,s.email from tpk.staff_users s
  where ${active} and s.campus_id=$1 and s.id=$2`,[campus,id]))[0];
}
// The notification and its delivery are created atomically. The unique key makes
// repeated scheduler runs safe, including overlapping invocations.
export async function enqueue(db,item){
 const person=await staff(db,item.campusId,item.staffId);
 if(!person||!safeEmail(person.email))return false;
 const inserted=await rows(db,`with inserted as (insert into tpk.notifications
  (campus_id,staff_user_id,type,category,importance,title,body,target_path,dedupe_key,metadata_json)
  values($1,$2,$3,'SYSTEM','ESSENTIAL',$4,$5,$6,$7,$8::jsonb)
  on conflict(dedupe_key) do nothing returning id)
  insert into tpk.notification_deliveries
  (notification_id,staff_user_id,channel,recipient,provider,status)
  select id,$2,'EMAIL',$9,'RESEND','PENDING' from inserted
  on conflict(notification_id,channel) do nothing returning id`,
  [item.campusId,item.staffId,item.type,item.subject,item.lines.join("\n"),item.path,item.key,JSON.stringify({lines:item.lines}),person.email]);
 return inserted.length>0;
}
async function duties(db,campus,from,to){
 return rows(db,`select r.user_id,r.assignment_date::text as assignment_date,ss.name as service,d.name as role,c.name as class_name,s.name
  from tpk.roster_assignments r join tpk.staff_users s on s.id=r.user_id
  join tpk.duty_types d on d.id=r.duty_type_id
  join tpk.roster_month_states ms on ms.campus_id=s.campus_id
   and ms.roster_month=date_trunc('month',r.assignment_date)::date and ms.status='PUBLISHED'
  left join tpk.service_sessions ss on ss.id=r.service_session_id and ss.campus_id=s.campus_id
  left join tpk.classes c on c.id=r.class_id and c.campus_id=s.campus_id
  where s.campus_id=$1 and ${active} and r.assignment_date >= $2::date and r.assignment_date < $3::date
  and r.status not in ('CANCELLED','REPLACED')
  order by r.assignment_date,ss.service_order,d.name,c.name,s.name,r.id`,[campus,from,to]);
}
export async function queuePublication(db,campus,month){
 const date=month+"-01",end=new Date(date+"T12:00:00Z");end.setUTCMonth(end.getUTCMonth()+1);
 const all=await duties(db,campus,date,end.toISOString().slice(0,10));
 let queued=0;
 for(const id of new Set(all.map(d=>String(d.user_id)))){
  const lines=dutyLines(all.filter(d=>String(d.user_id)===id));
  const item=notice("PUBLISHED:"+date+":"+id+":"+digest(lines),campus,id,"ROSTER_PUBLISHED",
   "Your monthly TPK roster",lines,"/account/roster?month="+month);
  if(await enqueue(db,item))queued++;
 }
 return queued;
}
// Build all messages from the current database. startAt prevents an initial
// deployment from mailing historical records.
export async function planCampus(db,campus,now,startAt){
 const result=[];
 const add=(key,id,type,subject,lines,path)=>result.push(notice(key,campus.id,id,type,subject,lines,path));
 const clock=localClock(now,campus.timezone||"Africa/Lagos");
 const window=reminderWindow(clock);
 if(window){
  const all=await duties(db,campus.id,window.date,addDays(window.date,1));
  for(const id of new Set(all.map(d=>String(d.user_id)))){
   const n=rosterReminder(window,{id,campus_id:campus.id},all);if(n)result.push(n);
  }
 }
 const published=await rows(db,`select roster_month::text as roster_month from tpk.roster_month_states
  where campus_id=$1 and status='PUBLISHED' and published_at >= $2::timestamp`,[campus.id,startAt]);
 for(const p of published){
  const month=String(p.roster_month).slice(0,10);
  const end=new Date(month+"T12:00:00Z");end.setUTCMonth(end.getUTCMonth()+1);
  const all=await duties(db,campus.id,month,end.toISOString().slice(0,10));
  for(const id of new Set(all.map(d=>String(d.user_id)))){
   const own=all.filter(d=>String(d.user_id)===id),lines=dutyLines(own);
   add("PUBLISHED:"+month+":"+id+":"+digest(lines),id,"ROSTER_PUBLISHED","Your monthly TPK roster",lines,"/account/roster?month="+month.slice(0,7));
  }
 }
 const registered=await rows(db,`select actor_id,id from tpk.audit_logs where campus_id=$1
  and action='TEACHER_REGISTERED' and created_at >= $2::timestamptz and actor_id is not null`,[campus.id,startAt]);
 for(const r of registered)add("REGISTERED:"+r.id,r.actor_id,"ACCOUNT_CREATED","Your TPK account is ready",["Your account has been created. You can sign in to your dashboard."],"/account/overview");
 const probation=await rows(db,`select a.id,a.staff_user_id from tpk.staff_team_status_audits a
  join tpk.staff_users s on s.id=a.staff_user_id where s.campus_id=$1 and a.next_team_status='PROBATION'
  and a.created_at >= $2::timestamptz`,[campus.id,startAt]);
 for(const p of probation)add("PROBATION:"+p.id,p.staff_user_id,"PROBATION_UPDATE","Your TPK probation journey",["You have been placed on probation. Open your onboarding journey for details."],"/account/team");
 // Completed probation weeks are measured from the configured start date.
 const overdue=await rows(db,`select s.id,p.probation_started_at::text as probation_started_at,p.probation_target_weeks,
  s.campus_id from tpk.staff_users s join tpk.staff_onboarding_profiles p on p.staff_user_id=s.id
  where s.campus_id=$1 and ${active} and p.onboarding_status='PROBATION'
  and p.probation_started_at is not null`,[campus.id]);
 for(const p of overdue){
  const started=String(p.probation_started_at).slice(0,10);
  const weeks=Math.min(Number(p.probation_target_weeks),Math.floor((Date.parse(clock.date)-Date.parse(started))/604800000));
  for(let week=1;week<=weeks;week++){
   if(addDays(started,week*7)<String(startAt).slice(0,10))continue;
   const logs=await rows(db,`select 1 from tpk.staff_probation_weekly_logs where staff_user_id=$1 and week_number=$2
    and teacher_reflection is not null and trim(teacher_reflection)<>''`,[p.id,week]);
   if(logs.length)continue;
   const admins=await rows(db,`select s.id from tpk.staff_users s where s.campus_id=$1 and ${active} and s.access_level='TPK_SUPER_ADMIN'`,[campus.id]);
   for(const recipient of [p.id,...admins.map(a=>a.id)])add("PROBATION_WEEK:"+p.id+":"+week+":"+recipient,recipient,"PROBATION_WEEK_OVERDUE",
    "Probation record outstanding",["The record for supported-service week "+week+" is still outstanding.","Please check the onboarding journey."],"/account/team");
  }
 }
 const welfare=await rows(db,`select e.id,e.actor_id,e.created_at,w.id as case_id,w.assigned_to,w.status
  from tpk.teacher_welfare_events e join tpk.teacher_welfare_cases w on w.id=e.case_id
  join tpk.teacher_services s on s.id=w.service_id
  where s.campus_id=$1 and e.action='ASSIGNED' and e.created_at >= $2::timestamptz
  order by e.id desc`,[campus.id,startAt]);
 const seenWelfare=new Set();
 for(const a of welfare){
  if(seenWelfare.has(String(a.case_id))||!a.assigned_to)continue;
  seenWelfare.add(String(a.case_id));
  const path="/account/teacher-check-in?tab=welfare&caseId="+a.case_id;
  add("WELFARE:"+a.id,a.assigned_to,"FOLLOW_UP_ASSIGNED","A teacher follow-up was assigned",
   ["Please open your dashboard and record the follow-up."],path);
  if(now.getTime()-new Date(a.created_at).getTime()>=3*86400000&&a.status!=="CONTACTED"){
   for(const id of new Set([String(a.assigned_to),String(a.actor_id)]))
    add("WELFARE_OVERDUE:"+a.id+":"+id,id,"FOLLOW_UP_OVERDUE","Follow-up update overdue",
     ["The follow-up has no completed update three days after assignment."],path);
  }
 }
 // The audit record preserves the assignee and the assigning lead.
 const assignments=await rows(db,`select id,actor_id,entity_id,metadata,created_at,action from tpk.audit_logs
  where campus_id=$1 and action='FOLLOW_UP_ASSIGNED' and created_at >= $2::timestamptz`,[campus.id,startAt]);
 for(const a of assignments){
  const assignee=a.metadata?.assignedTo??a.metadata?.assignedToStaffUserId;
  if(!assignee)continue;
  const family=a.action==="FOLLOW_UP_ASSIGNED";
  const current=family
   ?await rows(db,"select owner_staff_user_id as owner,status from tpk.follow_up_cases where id=$1 and campus_id=$2",[a.entity_id,campus.id])
   :await rows(db,`select w.assigned_to as owner,w.status from tpk.teacher_welfare_cases w
     join tpk.teacher_services s on s.id=w.service_id where w.id=$1 and s.campus_id=$2`,[a.entity_id,campus.id]);
  if(!current[0]||String(current[0].owner)!==String(assignee))continue;
  const path=family?"/account/relations?caseId="+a.entity_id:"/account/teacher-check-in";
  add("FOLLOWUP:"+a.id,assignee,"FOLLOW_UP_ASSIGNED","A follow-up was assigned to you",["Please open the dashboard and record your follow-up."],path);
  const age=now.getTime()-new Date(a.created_at).getTime();
  const pending=family?!["CONTACTED","RESOLVED"].includes(current[0].status):current[0].status!=="CONTACTED";
  if(age>=3*86400000&&pending){
   for(const id of new Set([String(assignee),String(a.actor_id)].filter(x=>x!=="null")))
    add("FOLLOWUP_OVERDUE:"+a.id+":"+id,id,"FOLLOW_UP_OVERDUE","Follow-up update overdue",
     ["No completed follow-up has been recorded three days after assignment. Please check in."],path);
  }
 }
 const events=await rows(db,`select e.id,e.name from tpk.ministry_events e where e.campus_id=$1 and e.status='PUBLISHED'
  and (e.created_at >= $2::timestamptz or exists(select 1 from tpk.audit_logs a
   where a.campus_id=e.campus_id and a.entity_id=e.id and a.entity_type='Event' and a.action='EVENT_SAVED' and a.created_at >= $2::timestamptz))`,[campus.id,startAt]);
 if(events.length){
  const team=await rows(db,`select s.id from tpk.staff_users s where s.campus_id=$1 and ${active}`,[campus.id]);
  for(const e of events)for(const s of team)add("EVENT:"+e.id+":"+s.id,s.id,"EVENT_PUBLISHED","A TPK event has been published",
   ["New event: "+e.name,"Open Events & Conferences for details."],"/account/events");
 }
 // Send one weekly transfer summary after Sunday evening. Monday catch-up
 // preserves a missed scheduler run. No child or teacher names leave the app.
 if((clock.day===0&&clock.minute>=1380)||clock.day===1){
  const sunday=clock.day===0?clock.date:addDays(clock.date,-1),from=addDays(sunday,-6),until=addDays(sunday,1);
  const transfers=await rows(db,`select entity_type,count(*)::int as count from tpk.campus_transfers
   where (source_campus_id=$1 or destination_campus_id=$1) and created_at >= $2::date
   and created_at < $3::date and created_at >= $4::timestamptz group by entity_type`,[campus.id,from,until,startAt]);
  if(transfers.length){
   const recipients=await rows(db,`select distinct s.id from tpk.staff_users s where s.campus_id=$1 and ${active}
    and (s.access_level='TPK_SUPER_ADMIN' or s.id in (select requested_by_staff_user_id from tpk.campus_transfers
    where source_campus_id=$1 and created_at >= $2::date and created_at < $3::date and created_at >= $4::timestamptz))`,[campus.id,from,until,startAt]);
   for(const s of recipients)add("TRANSFER_WEEK:"+sunday+":"+s.id,s.id,"TRANSFER_REPORT","Weekly campus transfer report",
    ["Week ending "+sunday,...transfers.map(t=>t.entity_type+": "+t.count),"Review the transfer records in your dashboard."],"/account/transfers");
  }
 }
 // A service must have ended at least two hours ago before requesting a review.
 const completed=await rows(db,`select r.user_id,r.id,d.code,r.class_id,r.service_session_id,ss.service_date
  from tpk.roster_assignments r join tpk.staff_users s on s.id=r.user_id
  join tpk.duty_types d on d.id=r.duty_type_id join tpk.service_sessions ss on ss.id=r.service_session_id
  join tpk.roster_month_states ms on ms.campus_id=s.campus_id
   and ms.roster_month=date_trunc('month',r.assignment_date)::date and ms.status='PUBLISHED'
  where s.campus_id=$1 and ${active} and ss.service_date >= $2::date and ss.service_date >= $3::date
  and ss.ends_at is not null and ss.ends_at <= $4::timestamp - interval '2 hours'
  and d.code in ('CLASS_TEACHER','TEACHER_AT_DOOR','ASSEMBLY','HEAD_OF_SERVICE','ATTENDANCE')
  and r.status not in ('CANCELLED','REPLACED')`,[campus.id,addDays(clock.date,-7),String(startAt).slice(0,10),clock.date+" "+String(Math.floor(clock.minute/60)).padStart(2,"0")+":"+String(clock.minute%60).padStart(2,"0")+":00"]);
 for(const r of completed){
  const table=r.code==="CLASS_TEACHER"?"classroom_notes":r.code==="ASSEMBLY"?"assembly_notes":"service_reviews";
  const extra=table==="service_reviews"?" and review_role=$2 and created_by_staff_user_id=$3":
   table==="classroom_notes"?" and class_id is not distinct from $2::bigint and created_by_staff_user_id=$3":" and created_by_staff_user_id=$2";
  const args=table==="service_reviews"?[r.service_session_id,r.code==="TEACHER_AT_DOOR"?"ATTENDANCE":r.code,r.user_id]:
   table==="classroom_notes"?[r.service_session_id,r.class_id,r.user_id]:[r.service_session_id,r.user_id];
  if((await rows(db,`select 1 from tpk.${table} where service_session_id=$1${extra} limit 1`,args)).length)continue;
  add("DISCUSSION:"+r.id,r.user_id,"DISCUSSION_REMINDER","Please add your service discussion",
   ["Your "+r.code.toLowerCase().replaceAll("_"," ")+" discussion is outstanding. Please add it as soon as possible."],"/account/discussions/"+(
    r.code==="ASSEMBLY"?"assembly":r.code==="HEAD_OF_SERVICE"?"head-of-service":["ATTENDANCE","TEACHER_AT_DOOR"].includes(r.code)?"attendance":"classrooms"));
 }
 return result;
}

export function mailConfiguration(env=process.env){
 const origin=env.TPK_FRONTEND_URL||"https://tribepetra-kids.vercel.app";
 let url;try{url=new URL(origin)}catch{return null}
 if(env.TPK_BACKEND_MODE!=="node"||env.TPK_EMAIL_NOTIFICATIONS_ENABLED!=="true"||
  url.protocol!=="https:"||url.origin!==origin.replace(/\/$/,"")||
  !safeEmail(env.TPK_EMAIL_FROM)||!env.RESEND_API_KEY||
  !Number.isFinite(Date.parse(env.TPK_EMAIL_START_AT||"")))return null;
 return {origin:url.origin,from:env.TPK_EMAIL_FROM,key:env.RESEND_API_KEY,startAt:env.TPK_EMAIL_START_AT};
}
export async function sendResend(item,config,transport=fetch){
 const mail=renderMail(item,config.origin);
 const response=await transport("https://api.resend.com/emails",{
  method:"POST",headers:{"Authorization":"Bearer "+config.key,"Content-Type":"application/json",
   "Idempotency-Key":"tpk-node-delivery-"+item.deliveryId},
  body:JSON.stringify({from:"TribePetra Kids <"+config.from+">",to:[item.email],subject:mail.subject,text:mail.text}),
  signal:AbortSignal.timeout(15000)
 });
 if(!response.ok){const error=Error("Provider rejected delivery");error.retryable=response.status===429||response.status>=500;throw error}
 const data=await response.json();
 if(!data.id)throw Error("Provider response unavailable");
 return data.id;
}
export async function processNotifications(pool,config,{now=new Date(),transport=fetch}={}){
 if(!config)throw Error("Email is not enabled");
 const campuses=await rows(pool,"select id,timezone from tpk.campuses");
 let queued=0;
 for(const campus of campuses){
  for(const item of await planCampus(pool,campus,now,config.startAt))if(await enqueue(pool,item))queued++;
 }
 // Claim only this worker's own rows. A lease permits recovery after a crash.
 const claimed=await rows(pool,`with picked as (
  select d.id from tpk.notification_deliveries d join tpk.notifications n on n.id=d.notification_id
  where d.channel='EMAIL' and d.status='PENDING' and n.dedupe_key like 'NODE:%'
  and d.attempts<6 and (d.next_attempt_at is null or d.next_attempt_at<=now())
  and (d.locked_at is null or d.locked_at<now()-interval '5 minutes')
  order by d.id for update of d skip locked limit 20
 ) update tpk.notification_deliveries d set locked_at=now(),attempted_at=now(),attempts=d.attempts+1
 from picked where d.id=picked.id returning d.id,d.notification_id,d.recipient,d.attempts`);
 let sent=0,failed=0,retried=0;
 async function deliver(d){
  const n=(await rows(pool,`select n.title,n.body,n.target_path,n.dedupe_key,n.campus_id,n.staff_user_id,s.name,s.email
   from tpk.notifications n join tpk.staff_users s on s.id=n.staff_user_id and s.campus_id=n.campus_id
   where n.id=$1 and ${active}`,[d.notification_id]))[0];
  if(!n||!safeEmail(n.email)||n.email.toLowerCase()!==String(d.recipient).toLowerCase()){
   await pool.query("update tpk.notification_deliveries set status='SKIPPED',failure_reason='RECIPIENT_CHANGED',locked_at=null where id=$1",[d.id]);return;
  }
  const published=n.dedupe_key?.match(/^NODE:PUBLISHED:(\d{4}-\d{2}-01):(\d+):([a-f0-9]{64})$/);
  if(published){
   const state=await rows(pool,"select 1 from tpk.roster_month_states where campus_id=$1 and roster_month=$2::date and status='PUBLISHED'",[n.campus_id,published[1]]);
   const end=new Date(published[1]+"T12:00:00Z");end.setUTCMonth(end.getUTCMonth()+1);
   const all=await duties(pool,n.campus_id,published[1],end.toISOString().slice(0,10));
   const lines=dutyLines(all.filter(x=>String(x.user_id)===published[2]));
   if(!state.length||!lines.length||digest(lines)!==published[3]){
    await pool.query("update tpk.notification_deliveries set status='SKIPPED',failure_reason='ROSTER_CHANGED',locked_at=null where id=$1",[d.id]);return;
   }
  }
  const reminder=n.dedupe_key?.match(/^NODE:REMINDER:(FRIDAY|SATURDAY|SUNDAY):(\d{4}-\d{2}-\d{2}):(\d+)$/);
  if(reminder){
   const all=await duties(pool,n.campus_id,reminder[2],addDays(reminder[2],1));
   const refreshed=rosterReminder({kind:reminder[1],date:reminder[2]},{id:n.staff_user_id,campus_id:n.campus_id},all);
   if(!refreshed){
    await pool.query("update tpk.notification_deliveries set status='SKIPPED',failure_reason='ROSTER_CHANGED',locked_at=null where id=$1",[d.id]);return;
   }
   n.body=refreshed.lines.join("\n");
  }
  try{
   const providerId=await sendResend({deliveryId:d.id,name:n.name,email:n.email,subject:n.title,
    lines:n.body.split("\n"),path:n.target_path},config,transport);
   await pool.query("update tpk.notification_deliveries set status='SENT',provider_message_id=$2,sent_at=now(),locked_at=null,failure_reason=null where id=$1",[d.id,providerId]);sent++;
  }catch(error){
   const retry=error.retryable!==false&&d.attempts<6;
   await pool.query(`update tpk.notification_deliveries set status=$2,failure_reason=$3,locked_at=null,
    failed_at=case when $2='FAILED' then now() else null end,
    next_attempt_at=case when $2='PENDING' then now()+($4::int*interval '1 minute') else null end where id=$1`,
    [d.id,retry?"PENDING":"FAILED",retry?"RETRYABLE_PROVIDER_ERROR":"PROVIDER_ERROR",Math.min(60,2**d.attempts)]);
   if(retry)retried++;else failed++;
  }
 }
 // Bound concurrent provider requests so a slow provider cannot exhaust the
 // serverless invocation while a batch is leased.
 for(let i=0;i<claimed.length;i+=8)await Promise.all(claimed.slice(i,i+8).map(deliver));
 return {queued,sent,failed,retried};
}
