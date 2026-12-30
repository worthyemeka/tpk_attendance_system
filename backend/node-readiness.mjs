// The application must connect as its dedicated role, with RLS enforced.
export async function verifyNodeDatabase(pool,diagnose=()=>{}){
 const {rows:[role]}=await pool.query(`select current_user as name,rolsuper,rolbypassrls,
  rolcreaterole,rolcreatedb,rolreplication from pg_roles where rolname=current_user`);
 if(!role||role.name!=="tpk_node_app"||role.rolsuper||role.rolbypassrls||
  role.rolcreaterole||role.rolcreatedb||role.rolreplication){diagnose("ROLE_CHECK");return false;}
 const {rows:[schema]}=await pool.query(`select count(*)::integer as n from pg_class c
  join pg_namespace n on n.oid=c.relnamespace where n.nspname='tpk'
  and c.relname in ('staff_users','teacher_profiles','campuses','staff_sessions')
  and c.relrowsecurity and not pg_has_role(current_user,c.relowner,'MEMBER')`);
 if(schema.n!==4){diagnose("RLS_CHECK");return false;}
 const {rows:[access]}=await pool.query(`select has_table_privilege(current_user,'tpk.staff_users','SELECT')
  and has_table_privilege(current_user,'tpk.staff_sessions','INSERT') as ok`);
 if(access.ok!==true)diagnose("PRIVILEGE_CHECK");
 return access.ok===true;
}
