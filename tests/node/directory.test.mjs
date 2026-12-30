import test from "node:test";
import assert from "node:assert/strict";
import {importDirectory} from "../../backend/node-directory.mjs";
import {workspaceRead,workspaceUpdate} from "../../backend/node-workspace.mjs";
import {directoryRead} from "../../backend/node-directory-reads.mjs";

// A transaction-aware test double exercises linking and rollback without
// connecting to a live campus database.
function database(){
 let saved={families:[],guardians:[],children:[],links:[]}, next=1;
 const pool={get state(){return saved},async connect(){
  let working;
  const result=rows=>({rows,rowCount:rows.length});
  return {release(){},async query(sql,v=[]){
   const q=sql.toLowerCase().replace(/\s+/g," ").trim();
   if(q==="begin"){working=structuredClone(saved);return result([])}
   if(q==="commit"){saved=working;return result([])}
   if(q==="rollback")return result([]);
   if(q.startsWith("select id from tpk.campuses"))return result([{id:v[0]}]);
   if(q.startsWith("select g.*"))return result(working.guardians.filter(g=>working.families.find(f=>f.id===g.family_id)?.campus===v[0]));
   if(q.startsWith("select c.id from tpk.children"))return result(working.children.filter(c=>c.key===v[1]&&working.families.find(f=>f.id===c.family_id)?.campus===v[0]));
   if(q.startsWith("select id from tpk.children"))return result(working.children.filter(c=>c.family_id===v[0]&&c.first.toLowerCase()===v[1].toLowerCase()&&c.last.toLowerCase()===v[2].toLowerCase()));
   if(q.startsWith("insert into tpk.families")){const f={id:next++,campus:v[0]};working.families.push(f);return result([f])}
   if(q.startsWith("insert into tpk.guardians")){const g={id:next++,family_id:v[0],first_name:v[1],last_name:v[2],phone:v[3],secondary_phone:v[4],email:v[5],relationship:v[6]};working.guardians.push(g);return result([g])}
   if(q.startsWith("select id from tpk.classes"))return result([]);
   if(q.startsWith("insert into tpk.children")){const c={id:next++,family_id:v[0],first:v[2],last:v[3],key:v[9]};working.children.push(c);return result([c])}
   if(q.startsWith("insert into tpk.child_guardians")){working.links.push(v);return result([])}
   if(q.startsWith("insert into tpk.audit_logs"))return result([]);
   throw Error("Unexpected query: "+q);
  }};
 }};
 return pool;
}
const admin={id:1,campus_id:10,access_level:"TPK_SUPER_ADMIN"};
const rows=[
 {child:"Ada Obi",guardian:"Amaka Obi",phone:"08012345678",dob:"2018-04-05"},
 {child:"Chidi Obi",guardian:"Amaka Obi",phone:"08012345678",dob:"2019-02-01"},
 {child:"Ada Obi",guardian:"Amaka Obi",phone:"08012345678",dob:"2018-04-05"}
];
test("preview rolls back and links siblings consistently with import",async()=>{
 const db=database();
 const preview=await importDirectory(db,admin,rows,true);
 assert.equal(preview.data.created,2);assert.equal(preview.data.guardians,1);
 assert.deepEqual(preview.data.skipped,[3]);assert.equal(db.state.children.length,0);
 const saved=await importDirectory(db,admin,rows,false);
 assert.deepEqual(saved.data,preview.data);
 assert.equal(db.state.children.length,2);assert.equal(db.state.guardians.length,1);
 assert.equal(db.state.links.length,2);assert.equal(db.state.links[0][1],db.state.links[1][1]);
});
test("incomplete records can be imported and conflicting contacts need review",async()=>{
 const db=database();
 const r=await importDirectory(db,admin,[rows[0],{child:"Other Child",guardian:"Different Person",phone:"08012345678"},{child:"New Child"}],false);
 assert.deepEqual(r.data.review,[2]);assert.deepEqual(r.data.incomplete,[3]);assert.equal(r.data.created,2);
});
test("non-admins cannot import or read protected workspaces",async()=>{
 const db=database();
 assert.equal((await importDirectory(db,{...admin,access_level:"TPK_ADMIN"},rows,false)).status,403);
 assert.equal((await workspaceRead(db,admin,"/api/v1/global/overview",new URLSearchParams())).status,403);
 assert.equal((await workspaceUpdate(db,admin,2,{accessLevel:"TPK_ADMIN"})).status,403);
 assert.equal((await directoryRead(db,{...admin,access_level:"EVENT_VOLUNTEER"},"/api/v1/classes")).status,403);
});
test("global admins cannot change their own access",async()=>{
 assert.equal((await workspaceUpdate(database(),{...admin,global_admin:1},1,{accessLevel:"TPK_ADMIN",globalAdmin:false})).status,403);
});
