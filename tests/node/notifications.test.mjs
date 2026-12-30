import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {PGlite} from "@electric-sql/pglite";
import {localClock,reminderWindow,rosterReminder,renderMail} from "../../backend/node-notification-plan.mjs";
import {mailConfiguration,planCampus,queuePublication,processNotifications,sendResend} from "../../backend/node-notifications.mjs";
import {changeRosterState} from "../../backend/node-roster-state.mjs";

test("campus-local Friday, Saturday 8pm and Sunday 6am reminders",()=>{
 const at=s=>localClock(new Date(s),"Africa/Lagos");
 assert.equal(reminderWindow(at("2027-01-01T06:59:00Z")),null);
 assert.deepEqual(reminderWindow(at("2027-01-01T07:00:00Z")),{date:"2027-01-03",kind:"FRIDAY"});
 assert.equal(reminderWindow(at("2027-01-02T18:59:00Z")),null);
 assert.equal(reminderWindow(at("2027-01-02T19:00:00Z")).kind,"SATURDAY");
 assert.equal(reminderWindow(at("2027-01-03T05:00:00Z")).kind,"SUNDAY");
 assert.equal(reminderWindow(at("2027-01-03T11:00:00Z")),null);
 const duties=[{user_id:"1",assignment_date:"2027-01-03",role:"Class teacher",name:"Test One"},
  {user_id:"2",assignment_date:"2027-01-03",role:"Assembly",name:"Test Two"}];
 const n=rosterReminder({kind:"SUNDAY",date:"2027-01-03"},{id:"1",campus_id:"1"},duties);
 assert.ok(n.lines.includes("Test Two · Assembly"));
 assert.equal(rosterReminder({kind:"FRIDAY"},{id:"3"},duties),null);
 assert.throws(()=>renderMail({path:"https://evil.example/",subject:"x",lines:[]},"https://tribepetra-kids.vercel.app"));
});
test("delivery requires explicit configuration and uses provider idempotency",async()=>{
 assert.equal(mailConfiguration({}),null);
 let request;
 const result=await sendResend({deliveryId:1,name:"Test",email:"test@example.org",subject:"Roster",lines:["Duty"],path:"/account/roster"},
  {origin:"https://tribepetra-kids.vercel.app",from:"tpk@mail.faithconf.org",key:"test-only"},
  async(url,options)=>{request={url,options};return {ok:true,json:async()=>({id:"mock-id"})}});
 assert.equal(result,"mock-id");
 assert.equal(request.options.headers["Idempotency-Key"],"tpk-node-delivery-1");
 assert.equal(JSON.parse(request.options.body).to[0],"test@example.org");
});
test("schema-backed planning, publication, deduplication and mock delivery",async()=>{
 const pg=new PGlite();
 const query=async(sql,args=[])=>{const r=await pg.query(sql,args);return {...r,rowCount:r.rows.length}};
 const pool={query,async connect(){return {query,release(){}}}};
 try{
  await pg.exec(await readFile(new URL("./fixtures/notification-schema.sql",import.meta.url),"utf8"));
  await pg.exec(`
   insert into tpk.campuses(id,name,code,timezone) values(1,'Test','TEST','Africa/Lagos');
   insert into tpk.staff_users(id,campus_id,name,email,access_level) values
    (1,1,'Test One','one@example.org','TPK_SUPER_ADMIN'),(2,1,'Test Two','two@example.org','TPK_ADMIN');
   insert into tpk.duty_types(id,name,code,category) values
    (1,'Class teacher','CLASS_TEACHER','FIRST_SERVICE'),(2,'Assembly','ASSEMBLY','FIRST_SERVICE');
   insert into tpk.service_sessions(id,campus_id,name,starts_at,ends_at,service_date) values
    (1,1,'First service','2027-01-03 09:00','2027-01-03 11:00','2027-01-03');
   insert into tpk.roster_assignments(user_id,assignment_date,service_session_id,duty_type_id,assigned_by)
    values(1,'2027-01-03',1,1,1),(2,'2027-01-03',1,2,1);
  `);
  const campus={id:"1",timezone:"Africa/Lagos"};
  const start="2026-12-01T00:00:00Z";
  await pg.exec("insert into tpk.roster_month_states(campus_id,roster_month,status,published_at) values(1,'2027-01-01','PUBLISHED','2026-12-30')");
  const planned=await planCampus(pool,campus,new Date("2027-01-03T05:00:00Z"),start);
  assert.equal(planned.filter(x=>x.type==="ROSTER_REMINDER").length,2);
  assert.equal(await queuePublication(pool,1,"2027-01"),2);
  assert.equal(await queuePublication(pool,1,"2027-01"),0);
  const after=await planCampus(pool,campus,new Date("2027-01-03T13:00:00Z"),start);
  assert.equal(after.filter(x=>x.type==="DISCUSSION_REMINDER").length,2);
  await pg.exec("insert into tpk.assembly_notes(campus_id,service_session_id,note,created_by_staff_user_id) values(1,1,'Test note',2)");
  const reviewed=await planCampus(pool,campus,new Date("2027-01-03T13:00:00Z"),start);
  assert.equal(reviewed.filter(x=>x.type==="DISCUSSION_REMINDER").length,1);
  let calls=0;
  const config={origin:"https://tribepetra-kids.vercel.app",from:"tpk@mail.faithconf.org",key:"test-only",startAt:start};
  const result=await processNotifications(pool,config,{now:new Date("2027-01-03T05:00:00Z"),
   transport:async()=>({ok:true,json:async()=>({id:"mock-"+(++calls)})})});
  assert.equal(result.sent,4);assert.equal(calls,4);
  const again=await processNotifications(pool,config,{now:new Date("2027-01-03T05:00:00Z"),
   transport:async()=>{throw Error("Unexpected duplicate")}});
  assert.equal(again.sent,0);
  assert.equal((await changeRosterState(pool,{id:2,campus_id:1,access_level:"TPK_ADMIN"},{month:"2027-01",status:"PUBLISHED"})).status,403);
  await pg.exec(`
   insert into tpk.staff_team_status_audits(staff_user_id,previous_team_status,next_team_status,changed_by_staff_user_id,created_at)
    values(2,'ACTIVE','PROBATION',1,'2026-12-10');
   insert into tpk.staff_onboarding_profiles(staff_user_id,onboarding_status,probation_started_at) values(2,'PROBATION','2026-12-10');
   insert into tpk.follow_up_cases(id,campus_id,family_id,owner_staff_user_id) values(1,1,1,2);
   insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata,created_at)
    values(1,1,'FOLLOW_UP_ASSIGNED','FollowUpCase',1,'{"assignedTo":2}','2026-12-20'),
    (1,2,'TEACHER_REGISTERED','StaffUser',2,'{}','2026-12-20');
   insert into tpk.ministry_events(campus_id,name,event_type,starts_on,ends_on,registration_opens,registration_closes,status,public_key,created_by,created_at)
    values(1,'Test event','OTHER','2027-02-01','2027-02-02','2027-01-01','2027-01-31','PUBLISHED','test',1,'2026-12-20');
   insert into tpk.campus_transfers(entity_type,source_entity_id,source_campus_id,destination_campus_id,requested_by_staff_user_id,created_at)
    values('CHILD',1,1,2,2,'2026-12-29');
  `);
  const notices=await planCampus(pool,campus,new Date("2027-01-03T22:30:00Z"),start);
  for(const type of ["PROBATION_UPDATE","PROBATION_WEEK_OVERDUE","FOLLOW_UP_ASSIGNED","FOLLOW_UP_OVERDUE",
   "ACCOUNT_CREATED","EVENT_PUBLISHED","TRANSFER_REPORT"])assert.ok(notices.some(n=>n.type===type),type);
  // Exercise the exact grants and RLS policies used by the worker.
  await pg.exec(`create role tpk_node_app login nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
   grant usage on schema tpk to tpk_node_app;
   grant select on tpk.campuses,tpk.staff_users,tpk.roster_assignments,tpk.duty_types,tpk.service_sessions,
    tpk.classes,tpk.audit_logs,tpk.campus_transfers to tpk_node_app;
   grant insert on tpk.audit_logs to tpk_node_app;
   do $$ declare r record; begin for r in select tablename from pg_tables where schemaname='tpk' loop
    execute format('alter table tpk.%I enable row level security',r.tablename);
   end loop; end $$;`);
  await pg.exec(await readFile(new URL("../../backend/database/supabase/002-node-notifications.sql",import.meta.url),"utf8"));
  await pg.exec(`do $$ declare tab text; begin foreach tab in array array['campuses','staff_users','roster_assignments',
   'duty_types','service_sessions','classes','audit_logs','campus_transfers'] loop
   execute format('create policy test_baseline on tpk.%I to tpk_node_app using (true) with check (true)',tab);
   end loop; end $$; set role tpk_node_app;`);
  const restricted=await planCampus(pool,campus,new Date("2027-01-03T22:30:00Z"),start);
  assert.ok(restricted.some(n=>n.type==="TRANSFER_REPORT"));
  const delivered=await processNotifications(pool,config,{now:new Date("2027-01-03T22:30:00Z"),
   transport:async()=>({ok:true,json:async()=>({id:"mock-restricted"})})});
  assert.ok(delivered.sent>0);
  await assert.rejects(pool.query("select note from tpk.teacher_welfare_events"));
 }finally{await pg.close()}
});
