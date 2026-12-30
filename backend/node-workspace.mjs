const campuses=["PETRA-LEKKI","PETRA-MABUSHI"];
const fail=(status,message)=>({status,error:{message}});
const ok=data=>({status:200,data});
const roles=["TPK_ADMIN","TPK_FOLLOW_UP_ADMIN","TPK_SUPER_ADMIN"];

export async function workspaceRead(pool,actor,path,params){
 if(actor.access_level!=="TPK_SUPER_ADMIN"||!actor.global_admin)return fail(403,"Global Admin access is required.");
 if(path==="/api/v1/global/overview"){
  const {rows}=await pool.query(`select cp.code,cp.name,
   (select count(*) from tpk.children c join tpk.families f on f.id=c.family_id where f.campus_id=cp.id and c.is_active=1) children,
   (select count(*) from tpk.families f where f.campus_id=cp.id) families,
   (select count(*) from tpk.classes c where c.campus_id=cp.id and c.is_active=1) classrooms,
   (select count(*) from tpk.staff_users s where s.campus_id=cp.id and s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' and s.access_level<>'EVENT_VOLUNTEER') teachers
   from tpk.campuses cp where cp.code=any($1) order by cp.code`,[campuses]);
  for(const c of rows){
   for(const k of ["children","families","classrooms","teachers"])c[k]=Number(c[k]);
   const admins=await pool.query(`select s.id::integer,s.name,p.title,p.profile_image_url as photo,
    coalesce(r.is_minister,0) as minister,coalesce(r.global_admin,0) as "globalAdmin"
    from tpk.staff_users s join tpk.teacher_profiles p on p.staff_user_id=s.id
    left join tpk.staff_workspace_roles r on r.staff_user_id=s.id join tpk.campuses cp on cp.id=s.campus_id
    where cp.code=$1 and s.is_active=1 and s.team_status<>'INACTIVE' and s.access_level='TPK_SUPER_ADMIN' and s.account_status='VERIFIED' order by s.name`,[c.code]);
   c.admins=admins.rows.map(a=>({...a,minister:!!a.minister,globalAdmin:!!a.globalAdmin,title:a.minister?"Min.":a.title}));
  }
  return ok({campuses:rows});
 }
 const selected=params.get("campus")||"";
 if(selected&&!campuses.includes(selected))return fail(422,"Choose a configured campus.");
 const codes=selected?[selected]:campuses;
 const items=await pool.query(`select s.id::integer,s.email,s.campus_id::integer as "campusId",cp.code as "campusCode",cp.name as "campusName",
 s.access_level as "accessLevel",s.account_status as "accountStatus",s.team_status as "teamStatus",s.is_active as active,
 p.profile_image_url as "profileImageUrl",coalesce(nullif(trim(concat_ws(' ',p.title,p.first_name,p.last_name)),''),s.name) as name,
 coalesce(r.global_admin,0) as "globalAdmin",coalesce(r.is_minister,0) as minister
 from tpk.staff_users s join tpk.campuses cp on cp.id=s.campus_id left join tpk.teacher_profiles p on p.staff_user_id=s.id
 left join tpk.staff_workspace_roles r on r.staff_user_id=s.id where cp.code=any($1) and s.access_level<>'EVENT_VOLUNTEER'
 order by cp.name,coalesce(r.global_admin,0) desc,s.access_level,s.name`,[codes]);
 const list=await pool.query('select id::integer,name,code from tpk.campuses where code=any($1) order by name,id',[codes]);
 return ok({items:items.rows.map(r=>({...r,active:!!r.active,globalAdmin:!!r.globalAdmin,minister:!!r.minister,canManage:!!r.active&&r.accountStatus==="VERIFIED"&&r.teamStatus!=="INACTIVE"})),campuses:list.rows,campusFilter:selected});
}

export async function workspaceUpdate(pool,actor,id,input){
 if(actor.access_level!=="TPK_SUPER_ADMIN"||!actor.global_admin)return fail(403,"Global Admin access is required.");
 const global=input.globalAdmin===true,access=global?"TPK_SUPER_ADMIN":input.accessLevel;
 if(!roles.includes(access))return fail(422,"Choose a valid campus role.");
 if(String(id)===String(actor.id))return fail(403,"Use another Global Admin to change your own access.");
 const db=await pool.connect();
 const stop=async(status,message)=>{await db.query("rollback");return fail(status,message)};
 try{
  await db.query("begin");
  await db.query("select id from tpk.campuses where code=any($1) order by code for update",[campuses]);
  const target=(await db.query(`select s.*,cp.code,coalesce(r.global_admin,0) as global_admin from tpk.staff_users s
   join tpk.campuses cp on cp.id=s.campus_id left join tpk.staff_workspace_roles r on r.staff_user_id=s.id
   where s.id=$1 for update of s`,[id])).rows[0];
  if(!target||!campuses.includes(target.code))return await stop(404,"Staff account unavailable.");
  if(target.is_active!==1||target.account_status!=="VERIFIED"||target.team_status==="INACTIVE")return await stop(409,"Only active, verified team members can be assigned access.");
  if(target.global_admin&&!global){
   const n=await db.query(`select count(*) n from tpk.staff_users s join tpk.staff_workspace_roles r on r.staff_user_id=s.id
    join tpk.campuses c on c.id=s.campus_id where r.global_admin=1 and s.access_level='TPK_SUPER_ADMIN'
    and s.is_active=1 and s.account_status='VERIFIED' and s.team_status<>'INACTIVE' and c.code=any($1) and s.id<>$2`,[campuses,id]);
   if(Number(n.rows[0].n)<1)return await stop(409,"Keep at least one active Global Admin.");
  }
  if(target.access_level==="TPK_SUPER_ADMIN"&&access!==target.access_level){
   const n=await db.query(`select count(*) n from tpk.staff_users where campus_id=$1 and id<>$2 and access_level='TPK_SUPER_ADMIN'
    and is_active=1 and account_status='VERIFIED' and team_status<>'INACTIVE'`,[target.campus_id,id]);
   if(Number(n.rows[0].n)<1)return await stop(409,"Keep at least one active campus Super Admin.");
  }
  await db.query("update tpk.staff_users set access_level=$1 where id=$2",[access,id]);
  await db.query(`insert into tpk.staff_workspace_roles(staff_user_id,is_minister,global_admin) values($1,0,$2)
   on conflict(staff_user_id) do update set global_admin=excluded.global_admin`,[id,global?1:0]);
  await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,'GLOBAL_ADMIN_CONTROL_UPDATED','StaffUser',$3,$4)",[actor.campus_id,actor.id,id,JSON.stringify({campusCode:target.code,accessLevel:access,globalAdmin:global})]);
  await db.query("commit");
  return ok({id:Number(id),campusCode:target.code,accessLevel:access,globalAdmin:global});
 }catch(e){await db.query("rollback");throw e}finally{db.release()}
}
