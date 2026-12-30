const fail=(status,message)=>({status,error:{message}});
const ok=(data,status=200)=>({status,data});
const one=async(db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const rows=async(db,sql,args=[]) => (await db.query(sql,args)).rows;
const admin=a=>a.access_level==="TPK_SUPER_ADMIN";
const same=(a,b)=>String(a)===String(b);
const profiles=["child_care_profiles","child_emergency_profiles","child_ministry_profiles"];
const allowedTables=new Set(["families","guardians","authorized_pickups","children","child_guardians",...profiles]);
const ident=s=>'"'+s.replaceAll('"','""')+'"';

async function audit(db,actor,campus,action,type,id,meta){
 await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,$3,$4,$5,$6)",
 [campus,actor.id,action,type,id,JSON.stringify(meta)]);
}
async function copy(db,table,record,overrides={},omit=[]){
 if(!allowedTables.has(table))throw Error("Invalid copy table.");
 const columns=await rows(db,"select column_name,data_type from information_schema.columns where table_schema='tpk' and table_name=$1 and is_generated='NEVER' and is_identity='NO' order by ordinal_position",[table]);
 const permitted=new Map(columns.map(c=>[c.column_name,c.data_type]));
 const values=Object.fromEntries(Object.entries({...record,...overrides})
  .filter(([k])=>permitted.has(k)&&k!=="id"&&!omit.includes(k))
  .map(([k,v])=>[k,v!==null&&["json","jsonb"].includes(permitted.get(k))?JSON.stringify(v):v]));
 const keys=Object.keys(values);
 if(!keys.length)throw Error("No transferable fields.");
 return (await one(db,"insert into tpk."+ident(table)+" ("+keys.map(ident).join(",")+") values ("+keys.map((_,i)=>"$"+(i+1)).join(",")+") returning *",Object.values(values)));
}
async function exists(db,table){
 return !!(await one(db,"select 1 from information_schema.tables where table_schema='tpk' and table_name=$1",[table]));
}
async function childTransfer(db,actor,t){
 const child=await one(db,`select c.* from tpk.children c join tpk.families f on f.id=c.family_id
  where c.id=$1 and f.campus_id=$2 and c.is_active=1 for update of c,f`,[t.source_entity_id,t.source_campus_id]);
 if(!child)return fail(409,"The child is no longer active at the sending campus.");
 const family=await one(db,"select * from tpk.families where id=$1",[child.family_id]);
 const guardians=await rows(db,"select * from tpk.guardians where family_id=$1 order by is_primary desc,id",[child.family_id]);
 if(!guardians.length)return fail(409,"Add a guardian before transferring this child.");
 const sourceClass=child.class_id?await one(db,"select name from tpk.classes where id=$1",[child.class_id]):null;
 const cls=child.date_of_birth
  ?await one(db,`select id from tpk.classes where campus_id=$1 and is_active=1 and
    extract(year from age((now() at time zone 'Africa/Lagos')::date,$2::date)) between min_age and max_age order by display_order,id limit 1`,[t.destination_campus_id,child.date_of_birth])
  :sourceClass?await one(db,"select id from tpk.classes where campus_id=$1 and name=$2 and is_active=1 order by id limit 1",[t.destination_campus_id,sourceClass.name]):null;
 if(!cls)return fail(409,"The destination needs an active Tribe for this child.");
 const pickups=await rows(db,"select * from tpk.authorized_pickups where family_id=$1 and is_active=1 order by id",[child.family_id]);
 const links=await rows(db,"select * from tpk.child_guardians where child_id=$1",[child.id]);
 const profileRows={};
 for(const table of profiles)if(await exists(db,table))profileRows[table]=await one(db,"select * from tpk."+ident(table)+" where child_id=$1",[child.id])||null;
 const snapshot={child,family,guardians,authorizedPickups:pickups,childGuardianLinks:links,profiles:profileRows};
 await db.query("insert into tpk.campus_transfer_archives(transfer_id,source_campus_id,entity_type,source_entity_id,snapshot_json) values($1,$2,'CHILD',$3,$4)",
 [t.id,t.source_campus_id,child.id,JSON.stringify(snapshot)]);
 const newFamily=await copy(db,"families",family,{campus_id:t.destination_campus_id,family_code:"TPK-TRANSFER-"+t.id,is_active:1},["created_at","updated_at"]);
 const map=new Map();
 for(const g of guardians){
  const n=await copy(db,"guardians",g,{family_id:newFamily.id},["created_at","updated_at"]);map.set(String(g.id),n.id);
 }
 for(const p of pickups)await copy(db,"authorized_pickups",p,{family_id:newFamily.id,is_active:1});
 const newChild=await copy(db,"children",child,{family_id:newFamily.id,class_id:cls.id,is_active:1,class_assignment_required:0,
  is_first_visit:1,source_system:"campus-transfer",source_record_key:"transfer:"+t.id});
 if(links.length){
  for(const link of links)if(map.has(String(link.guardian_id)))await copy(db,"child_guardians",link,{child_id:newChild.id,guardian_id:map.get(String(link.guardian_id))});
 }else{
  for(const g of guardians)if(g.is_primary===1)await copy(db,"child_guardians",{},{child_id:newChild.id,guardian_id:map.get(String(g.id)),is_primary:1,relationship:g.relationship||"Guardian",authorised_pickup:0});
 }
 for(const [table,row] of Object.entries(profileRows))if(row)await copy(db,table,row,{child_id:newChild.id},["created_at","updated_at"]);
 await db.query("update tpk.children set is_active=0 where id=$1",[child.id]);
 await db.query("update tpk.families set is_active=0 where id=$1 and not exists(select 1 from tpk.children where family_id=$1 and is_active=1)",[child.family_id]);
 return ok(newChild.id);
}
async function teacherTransfer(db,actor,t){
 const staff=await one(db,`select s.* from tpk.staff_users s where s.id=$1 and s.campus_id=$2
  and s.access_level='TPK_ADMIN' and s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' for update`,[t.source_entity_id,t.source_campus_id]);
 if(!staff)return fail(409,"The teacher is no longer active at the sending campus.");
 const role=await one(db,"select global_admin from tpk.staff_workspace_roles where staff_user_id=$1",[staff.id]);
 if(role?.global_admin)return fail(409,"Global Admin transfers require separate review.");
 const profile=await one(db,"select * from tpk.teacher_profiles where staff_user_id=$1",[staff.id]);
 if(!profile)return fail(409,"Teacher profile unavailable.");
 const roster=await exists(db,"roster_assignments")?await rows(db,"select * from tpk.roster_assignments where user_id=$1 order by assignment_date,id",[staff.id]):[];
 // Authentication secrets never enter the archive.
 const safeStaff={...staff},safeProfile={...profile};
 for(const obj of [safeStaff,safeProfile])for(const k of Object.keys(obj))if(/password|token|secret|hash/i.test(k))delete obj[k];
 await db.query("insert into tpk.campus_transfer_archives(transfer_id,source_campus_id,entity_type,source_entity_id,snapshot_json) values($1,$2,'TEACHER',$3,$4)",
 [t.id,t.source_campus_id,staff.id,JSON.stringify({staffProfile:{...safeStaff,...safeProfile},upcomingRosterAssignments:roster})]);
 await db.query("update tpk.staff_users set campus_id=$1 where id=$2 and campus_id=$3",[t.destination_campus_id,staff.id,t.source_campus_id]);
 if(await exists(db,"teachers"))await db.query("update tpk.teachers set campus_id=$1 where staff_user_id=$2 and campus_id=$3",[t.destination_campus_id,staff.id,t.source_campus_id]);
 await db.query("update tpk.staff_sessions set revoked_at=now() where staff_user_id=$1 and revoked_at is null",[staff.id]);
 return ok(staff.id);
}
export async function transferRead(pool,actor,path){
 if(!["TPK_ADMIN","TPK_FOLLOW_UP_ADMIN","TPK_SUPER_ADMIN"].includes(actor.access_level))return fail(403,"Access unavailable.");
 if(path==="/api/v1/transfers/campuses"){
  const all=await rows(pool,"select id::integer,name,code from tpk.campuses order by name,id");
  return ok({items:all.filter(c=>!same(c.id,actor.campus_id)),allItems:admin(actor)?all:[],campusId:Number(actor.campus_id)});
 }
 if(!admin(actor))return fail(403,"Super Admin access required.");
 const list=await rows(pool,`select t.id::integer,t.entity_type as "entityType",t.source_entity_id::integer as "sourceEntityId",
 t.destination_entity_id::integer as "destinationEntityId",t.source_campus_id::integer as "sourceCampusId",
 t.destination_campus_id::integer as "destinationCampusId",t.request_reason as reason,t.request_notes as notes,t.status,
 t.created_at as "createdAt",t.source_decision_at as "sourceDecisionAt",t.destination_decision_at as "destinationDecisionAt",
 src.name as "sourceCampusName",dst.name as "destinationCampusName",requester.name as "requestedBy",
 case when t.entity_type='CHILD' then trim(concat_ws(' ',c.first_name,c.last_name))
 else coalesce(nullif(trim(concat_ws(' ',p.first_name,p.last_name)),''),s.name) end as "personName"
 from tpk.campus_transfers t join tpk.campuses src on src.id=t.source_campus_id join tpk.campuses dst on dst.id=t.destination_campus_id
 join tpk.staff_users requester on requester.id=t.requested_by_staff_user_id
 left join tpk.children c on t.entity_type='CHILD' and c.id=t.source_entity_id
 left join tpk.staff_users s on t.entity_type='TEACHER' and s.id=t.source_entity_id
 left join tpk.teacher_profiles p on p.staff_user_id=s.id
 where t.source_campus_id=$1 or t.destination_campus_id=$1
 order by case t.status when 'PENDING_SOURCE' then 0 when 'PENDING_DESTINATION' then 1 when 'COMPLETED' then 2 when 'DECLINED_SOURCE' then 3 else 4 end,t.created_at desc limit 300`,[actor.campus_id]);
 const campus=await rows(pool,"select id::integer,name,code from tpk.campuses where id<>$1 order by name,id",[actor.campus_id]);
 return ok({items:list.map(t=>({...t,canDecide:t.status==="PENDING_SOURCE"&&same(t.sourceCampusId,actor.campus_id)||t.status==="PENDING_DESTINATION"&&same(t.destinationCampusId,actor.campus_id),isIncoming:same(t.destinationCampusId,actor.campus_id)})),campuses:campus,campusId:Number(actor.campus_id)});
}
export async function transferCreate(pool,actor,input){
 if(!["TPK_ADMIN","TPK_FOLLOW_UP_ADMIN","TPK_SUPER_ADMIN"].includes(actor.access_level))return fail(403,"Access unavailable.");
 const type=String(input.entityType||"").toUpperCase(),id=Number(input.entityId),dest=Number(input.destinationCampusId),notes=String(input.notes||"").trim();
 if(!["CHILD","TEACHER"].includes(type)||!Number.isSafeInteger(id)||id<1||!Number.isSafeInteger(dest)||dest<1||same(dest,actor.campus_id)||notes.length>2000)return fail(422,"Choose a person, a different campus and valid notes.");
 const db=await pool.connect();
 const stop=async(s,m)=>{await db.query("rollback");return fail(s,m)};
 try{
  await db.query("begin");
  if(!await one(db,"select id from tpk.campuses where id=$1",[dest]))return await stop(422,"Choose an available campus.");
  const person=type==="CHILD"
   ?await one(db,"select c.id from tpk.children c join tpk.families f on f.id=c.family_id where c.id=$1 and f.campus_id=$2 and c.is_active=1 for update of c",[id,actor.campus_id])
   :await one(db,`select s.id,coalesce(r.global_admin,0) global_admin from tpk.staff_users s left join tpk.staff_workspace_roles r on r.staff_user_id=s.id
     where s.id=$1 and s.campus_id=$2 and s.access_level='TPK_ADMIN' and s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' for update of s`,[id,actor.campus_id]);
  if(!person)return await stop(404,"This person is not active at your campus.");
  if(person.global_admin)return await stop(409,"Global Admin transfers require separate review.");
  if(await one(db,"select id from tpk.campus_transfers where entity_type=$1 and source_entity_id=$2 and status in ('PENDING_SOURCE','PENDING_DESTINATION')",[type,id]))return await stop(409,"A transfer is already pending.");
  const t=await one(db,`insert into tpk.campus_transfers(entity_type,source_entity_id,source_campus_id,destination_campus_id,requested_by_staff_user_id,request_reason,request_notes)
    values($1,$2,$3,$4,$5,'CAMPUS_TRANSFER',$6) returning id`,[type,id,actor.campus_id,dest,actor.id,notes||null]);
  await audit(db,actor,actor.campus_id,"CAMPUS_TRANSFER_REQUESTED",type==="CHILD"?"Child":"StaffUser",id,{transferId:Number(t.id),destinationCampusId:dest});
  await db.query("commit");return ok({id:Number(t.id),status:"PENDING_SOURCE"},201);
 }catch(e){await db.query("rollback");if(e.code==="23505")return fail(409,"A transfer is already pending.");throw e}finally{db.release()}
}
export async function transferDecision(pool,actor,id,input){
 if(!admin(actor))return fail(403,"Super Admin access required.");
 const choice=String(input.decision||"").toUpperCase();
 if(!["APPROVE","DECLINE"].includes(choice))return fail(422,"Choose approve or decline.");
 const db=await pool.connect();
 const stop=async(s,m)=>{await db.query("rollback");return fail(s,m)};
 try{
  await db.query("begin");
  const t=await one(db,"select * from tpk.campus_transfers where id=$1 for update",[id]);
  if(!t)return await stop(404,"Transfer unavailable.");
  const type=t.entity_type==="CHILD"?"Child":"StaffUser";
  if(t.status==="PENDING_SOURCE"&&same(t.source_campus_id,actor.campus_id)){
   const status=choice==="DECLINE"?"DECLINED_SOURCE":"PENDING_DESTINATION";
   await db.query("update tpk.campus_transfers set status=$1,source_decided_by_staff_user_id=$2,source_decision_at=now() where id=$3",[status,actor.id,id]);
   await audit(db,actor,actor.campus_id,choice==="DECLINE"?"TRANSFER_DECLINED_AT_SOURCE":"TRANSFER_APPROVED_AT_SOURCE",type,t.source_entity_id,{transferId:Number(id),destinationCampusId:Number(t.destination_campus_id)});
   await db.query("commit");return ok({id:Number(id),status});
  }
  if(t.status!=="PENDING_DESTINATION"||!same(t.destination_campus_id,actor.campus_id))return await stop(403,"Only the responsible campus can decide this transfer.");
  if(choice==="DECLINE"){
   await db.query("update tpk.campus_transfers set status='DECLINED_DESTINATION',destination_decided_by_staff_user_id=$1,destination_decision_at=now() where id=$2",[actor.id,id]);
   await audit(db,actor,actor.campus_id,"TRANSFER_DECLINED_AT_DESTINATION",type,t.source_entity_id,{transferId:Number(id)});
   await db.query("commit");return ok({id:Number(id),status:"DECLINED_DESTINATION"});
  }
  const moved=t.entity_type==="CHILD"?await childTransfer(db,actor,t):await teacherTransfer(db,actor,t);
  if(moved.error)return await stop(moved.status,moved.error.message);
  await db.query("update tpk.campus_transfers set destination_entity_id=$1,status='COMPLETED',destination_decided_by_staff_user_id=$2,destination_decision_at=now() where id=$3",[moved.data,actor.id,id]);
  const prefix=t.entity_type==="CHILD"?"CHILD":"TEACHER";
  await audit(db,actor,t.source_campus_id,prefix+"_TRANSFERRED_OUT",type,t.source_entity_id,{transferId:Number(id),destinationCampusId:Number(t.destination_campus_id)});
  await audit(db,actor,t.destination_campus_id,prefix+"_TRANSFERRED_IN",type,moved.data,{transferId:Number(id),sourceCampusId:Number(t.source_campus_id)});
  await db.query("commit");return ok({id:Number(id),status:"COMPLETED",destinationEntityId:Number(moved.data)});
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
