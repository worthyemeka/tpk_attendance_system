import {mailConfiguration,queuePublication} from "./node-notifications.mjs";
import {localClock} from "./node-notification-plan.mjs";

export async function changeRosterState(pool,actor,input,now=new Date()){
 if(actor.access_level!=="TPK_SUPER_ADMIN")return {status:403,error:"Super Admin access required."};
 const month=String(input.month||""),status=input.status;
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!["DRAFT","PUBLISHED"].includes(status))
  return {status:422,error:"Choose a valid roster month and status."};
 const campus=(await pool.query("select timezone from tpk.campuses where id=$1",[actor.campus_id])).rows[0];
 const current=localClock(now,campus?.timezone||"Africa/Lagos").date.slice(0,7);
 if(month<current)return {status:409,error:"This roster month has ended."};
 const db=await pool.connect();
 try{
  await db.query("begin");
  await db.query(`insert into tpk.roster_month_states(campus_id,roster_month,status,published_at,published_by)
   values($1,$2::date,$3,case when $3='PUBLISHED' then now() else null end,$4)
   on conflict(campus_id,roster_month) do update set status=excluded.status,published_at=excluded.published_at,
   published_by=excluded.published_by,updated_at=now()`,[actor.campus_id,month+"-01",status,status==="PUBLISHED"?actor.id:null]);
  const config=mailConfiguration();
  const queued=status==="PUBLISHED"&&config?await queuePublication(db,actor.campus_id,month):0;
  await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,$3,'RosterMonth',0,$4::jsonb)",
   [actor.campus_id,actor.id,"ROSTER_MONTH_"+status,JSON.stringify({month,emailsQueued:queued})]);
  await db.query("commit");
  return {status:200,data:{month,status,inAppNotifications:queued,emailsQueued:queued,emailConfigured:!!config}};
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
