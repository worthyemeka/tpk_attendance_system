// Call inside a transaction. Lock the campus while creating missing sessions
// so concurrent requests cannot create duplicate services.
export async function ensureSundaySessions(db,campusId,date){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+"T00:00:00Z").getUTCDay()!==0)throw Error("A Sunday is required.");
 const campus=(await db.query("select code from tpk.campuses where id=$1 for update",[campusId])).rows[0];
 if(!campus)return [];
 const plans=(await db.query("select to_regclass('tpk.sunday_service_plans') as name")).rows[0].name;
 const plan=plans?(await db.query("select 1 from tpk.sunday_service_plans where campus_id=$1 and service_date=$2",[campusId,date])).rows[0]:null;
 const list=async()=> (await db.query(`select id::integer,name,service_date::text as "serviceDate",service_type as "serviceType"
  from tpk.service_sessions where campus_id=$1 and service_date=$2 order by service_order,starts_at,id`,[campusId,date])).rows;
 if(plan)return list();
 const single=(process.env.TPK_SINGLE_SERVICE_DATES??"2026-10-04").split(",").map(v=>v.trim()).includes(date);
 const specs=[["First Service","FIRST_SERVICE",1,"08:30:00","10:15:00"],
  ["Second Service","SECOND_SERVICE",2,"10:30:00","12:15:00"],["Third Service","SERVICE_3",3,"12:30:00","14:15:00"]];
 const selected=campus.code==="PETRA-LEKKI"&&!single?specs:campus.code==="PETRA-LEKKI"?specs.slice(0,1):
  [["First Service","FIRST_SERVICE",1,"09:00:00","11:00:00"]];
 for(const [name,type,order,start,end] of selected){
  const existing=(await db.query("select id from tpk.service_sessions where campus_id=$1 and service_date=$2 and service_type=$3 limit 1",[campusId,date,type])).rows[0];
  if(!existing)await db.query(`insert into tpk.service_sessions(campus_id,name,starts_at,ends_at,is_open,service_date,service_order,service_type)
   values($1,$2,$3,$4,1,$5,$6,$7)`,[campusId,name,date+" "+start,date+" "+end,date,order,type]);
 }
 return list();
}
