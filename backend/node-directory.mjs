import {createHash,randomBytes} from 'node:crypto';

const clean=value=>String(value??'').trim();
const phone=value=>{const n=clean(value).replace(/\D/g,'');return /^(?:234|0)?[789]\d{9}$/.test(n)?'+234'+n.slice(-10):''};
const digest=value=>createHash('sha256').update(value).digest('hex');
const split=value=>{const [first,...rest]=value.split(/\s+/);return [first,rest.join(' ')]};

// All writes use the authenticated administrator's campus. Preview shares the
// same checks and transaction as import, and never writes directory records.
export async function importDirectory(pool,actor,rows,preview){
 if(!['TPK_SUPER_ADMIN'].includes(actor.access_level))return {status:403,error:'Super Admin access required.'};
 if(!Array.isArray(rows)||!rows.length||rows.length>1000)return {status:422,error:'Choose 1–1000 records.'};
 const db=await pool.connect();
 try{
  await db.query('begin');
  const campus=actor.campus_id;
  const selected=await db.query('select id from tpk.campuses where id=$1 for update',[campus]);
  if(!selected.rowCount)throw Error('Campus unavailable.');
  const existing=(await db.query('select g.* from tpk.guardians g join tpk.families f on f.id=g.family_id where f.campus_id=$1',[campus])).rows;
  const contacts=new Map();
  const add=g=>{for(const key of [phone(g.phone),phone(g.secondary_phone),clean(g.email).toLowerCase()].filter(Boolean)){const list=contacts.get(key)||[];list.push(g);contacts.set(key,list)}};
  existing.forEach(add);
  const result={created:0,guardians:0,skipped:[],review:[],incomplete:[]};
  const seen=new Set();
  for(const [index,row] of rows.entries()){
   const number=index+1, name=clean(row?.child), adult=clean(row?.guardian), email=clean(row?.email).toLowerCase(), tel=phone(row?.phone), other=phone(row?.second), birth=clean(row?.dob);
   if((!name&&!adult)||name.length>100||adult.length>100||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||(clean(row?.phone)&&!tel)||(clean(row?.second)&&!other)){result.review.push(number);continue}
   const key=digest(JSON.stringify([campus,name,adult,birth,tel,email]).toLowerCase());
   if(seen.has(key)||(name&&(await db.query('select c.id from tpk.children c join tpk.families f on f.id=c.family_id where f.campus_id=$1 and c.source_record_key=$2',[campus,key])).rowCount)){result.skipped.push(number);continue}
   seen.add(key);
   const matches=[...new Set([tel,other,email].filter(Boolean).flatMap(k=>contacts.get(k)||[]))];
   let guardian=matches[0];
   if(matches.length>1||(guardian&&((adult&&clean(guardian.first_name+' '+guardian.last_name).toLowerCase()!==adult.toLowerCase())||(email&&guardian.email&&email!==guardian.email.toLowerCase())))){result.review.push(number);continue}
   const [first,last]=split(name),[af,al]=split(adult);
   if(guardian&&(!name||(await db.query('select id from tpk.children where family_id=$1 and lower(first_name)=lower($2) and lower(last_name)=lower($3)',[guardian.family_id,first,last])).rowCount)){result.skipped.push(number);continue}
   const validBirth=/^\d{4}-\d{2}-\d{2}$/.test(birth)&&!Number.isNaN(Date.parse(birth))&&new Date(birth).toISOString().slice(0,10)===birth&&birth<=new Date().toISOString().slice(0,10)?birth:null;
   if((name&&(!adult||(!tel&&!email)||!validBirth))||(!name&&(!adult||(!tel&&!email))))result.incomplete.push(number);
   // Run the real validation and linking logic in the same transaction for
   // preview. Roll back at the end so later rows see earlier proposed links.
   if(!guardian){
    const family=await db.query('insert into tpk.families(campus_id,family_code,surname,phone,email) values($1,$2,$3,$4,$5) returning id',[campus,'TPK-'+randomBytes(6).toString('hex').toUpperCase(),last||al||first||af,tel||null,email||null]);
    const familyId=family.rows[0].id;
    guardian={family_id:familyId,first_name:af,last_name:al,email,phone:tel,secondary_phone:other,relationship:clean(row.relationship)||'Guardian'};
    if(adult||tel||email){const g=await db.query('insert into tpk.guardians(family_id,first_name,last_name,phone,secondary_phone,email,relationship,is_primary,is_authorized) values($1,$2,$3,$4,$5,$6,$7,1,0) returning id',[familyId,af,al,tel||'',other||null,email||null,clean(row.relationship)||'Guardian']);guardian.id=g.rows[0].id;add(guardian);result.guardians++}
   }
   if(!name)continue;
   const cls=validBirth?(await db.query('select id from tpk.classes where campus_id=$1 and is_active=1 and extract(year from age(current_date,$2::date)) between min_age and max_age limit 1',[campus,validBirth])).rows[0]?.id:null;
   const gender=clean(row.gender).toUpperCase();
   const child=await db.query("insert into tpk.children(family_id,class_id,first_name,last_name,date_of_birth,gender,medical_notes,safeguarding_notes,joined_at,class_assignment_required,source_system,source_record_key) values($1,$2,$3,$4,$5,$6,$7,$8,current_date,$9,'directory-import',$10) returning id",[guardian.family_id,cls||null,first,last,validBirth,['MALE','FEMALE'].includes(gender)?gender:'UNSPECIFIED',clean(row.needs)||null,clean([row.notes,birth&&!validBirth?'Birthday as provided: '+birth:''].filter(Boolean).join('\n'))||null,cls?0:1,key]);
   if(guardian.id)await db.query('insert into tpk.child_guardians(child_id,guardian_id,relationship,is_primary,authorised_pickup) values($1,$2,$3,1,0)',[child.rows[0].id,guardian.id,clean(row.relationship)||guardian.relationship||'Guardian']);
   result.created++;
  }
  if(!preview)await db.query("insert into tpk.audit_logs(campus_id,actor_id,action,entity_type,entity_id,metadata) values($1,$2,'DIRECTORY_IMPORTED','Campus',$1,$3)",[campus,actor.id,JSON.stringify(result)]);
  await db.query(preview?'rollback':'commit');return {status:200,data:result};
 }catch(error){await db.query('rollback');throw error}finally{db.release()}
}
