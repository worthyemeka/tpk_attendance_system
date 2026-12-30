const ok=data=>({status:200,data});
const fail=(status,message)=>({status,error:{message}});
export const directoryReadPaths=new Set([
 "/api/v1/campuses","/api/v1/classes","/api/v1/children/summary",
 "/api/v1/guardians/summary","/api/v1/guardians/relationships","/api/v1/families/summary"
]);

export async function directoryRead(pool,actor,path){
 if(!["TPK_ADMIN","TPK_FOLLOW_UP_ADMIN","TPK_SUPER_ADMIN"].includes(actor.access_level))
  return fail(403,"This directory is unavailable for your account.");
 const campus=actor.campus_id;
 if(path==="/api/v1/campuses"){
  const r=await pool.query("select id::integer,name,code,timezone from tpk.campuses where id=$1",[campus]);
  return ok(r.rows);
 }
 if(path==="/api/v1/classes"){
  const r=await pool.query(`select id::integer,campus_id::integer as "campusId",name,min_age as "minAge",
   max_age as "maxAge",age_label as "ageLabel",display_order as "displayOrder",is_active as active
   from tpk.classes where campus_id=$1 and is_active=1 order by display_order,name`,[campus]);
  return ok(r.rows);
 }
 if(path==="/api/v1/children/summary"){
  const r=await pool.query(`select count(*) as total, count(*) filter(where c.is_active=1) as active,
   count(*) filter(where c.gender='MALE') as male,count(*) filter(where c.gender='FEMALE') as female
   from tpk.children c join tpk.families f on f.id=c.family_id where f.campus_id=$1`,[campus]);
  const latest=await pool.query("select max(service_date)::text as date from tpk.service_sessions where campus_id=$1 and service_type is not null and service_date<=(now() at time zone 'Africa/Lagos')::date",[campus]);
  const date=latest.rows[0].date;
  const present=date?await pool.query(`select count(distinct a.child_id) as n from tpk.attendance a
   join tpk.service_sessions s on s.id=a.service_session_id join tpk.children c on c.id=a.child_id
   join tpk.families f on f.id=c.family_id where f.campus_id=$1 and s.service_date=$2
   and a.status in ('CHECKED_IN','PICKUP_REQUESTED','PICKED_UP')`,[campus,date]):null;
  const x=r.rows[0];
  return ok({registeredChildren:Number(x.total),active:Number(x.active),male:Number(x.male),female:Number(x.female),
   presentThisSunday:Number(present?.rows[0].n||0),currentSundayDate:date});
 }
 if(path==="/api/v1/guardians/relationships"){
  const r=await pool.query(`select distinct g.relationship from tpk.guardians g join tpk.families f on f.id=g.family_id
   where f.campus_id=$1 and trim(g.relationship)<>'' order by g.relationship`,[campus]);
  return ok(r.rows.map(x=>x.relationship));
 }
 if(path==="/api/v1/guardians/summary"){
  const r=await pool.query(`select
   (select count(*) from tpk.guardians g join tpk.families f on f.id=g.family_id where f.campus_id=$1) guardians,
   (select count(distinct cg.child_id) from tpk.child_guardians cg join tpk.guardians g on g.id=cg.guardian_id join tpk.families f on f.id=g.family_id where f.campus_id=$1) children,
   (select count(*) from tpk.authorized_pickups ap join tpk.families f on f.id=ap.family_id where f.campus_id=$1 and ap.is_active=1) pickups,
   (select count(*) from tpk.guardians g join tpk.families f on f.id=g.family_id where f.campus_id=$1
    and (g.first_name='' or g.last_name='' or g.phone='' or g.relationship='' or coalesce(f.home_address,'')='')) needs`,[campus]);
  const x=r.rows[0];return ok({guardians:Number(x.guardians),linkedChildren:Number(x.children),authorisedPickupPeople:Number(x.pickups),needsInformation:Number(x.needs)});
 }
 if(path==="/api/v1/families/summary"){
  const r=await pool.query(`select
   (select count(*) from tpk.families where campus_id=$1) families,
   (select count(*) from tpk.children c join tpk.families f on f.id=c.family_id where f.campus_id=$1 and c.is_active=1) children,
   (select count(*) from tpk.guardians g join tpk.families f on f.id=g.family_id where f.campus_id=$1) guardians,
   (select count(*) from tpk.families f where f.campus_id=$1 and (coalesce(f.home_address,'')='' or not exists
    (select 1 from tpk.guardians g where g.family_id=f.id and g.is_primary=1 and g.phone<>''))) needs`,[campus]);
  const x=r.rows[0];return ok({families:Number(x.families),children:Number(x.children),guardians:Number(x.guardians),needsInformation:Number(x.needs)});
 }
 return fail(404,"Route unavailable.");
}
