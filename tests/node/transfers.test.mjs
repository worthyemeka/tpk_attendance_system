import test from "node:test";
import assert from "node:assert/strict";
import {transferDecision,transferCreate,transferRead} from "../../backend/node-transfers.mjs";

function dbFor(initial){
 let saved=structuredClone(initial);
 const pool={get state(){return saved},async connect(){
 let working;
 const result=rows=>({rows,rowCount:rows.length});
 return {release(){},async query(sql,args=[]){
 const q=sql.toLowerCase().replace(/\s+/g," ").trim();
 if(q==="begin"){working=structuredClone(saved);return result([])}
 if(q==="rollback")return result([]);
 if(q==="commit"){saved=working;return result([])}
 if(q.startsWith("select * from tpk.campus_transfers"))return result(working.transfer&&String(working.transfer.id)===String(args[0])?[working.transfer]:[]);
 if(q.startsWith("update tpk.campus_transfers set status=")){working.transfer.status=args[0];return result([])}
 if(q.startsWith("update tpk.campus_transfers set status='declined_destination'")){working.transfer.status="DECLINED_DESTINATION";return result([])}
 if(q.startsWith("insert into tpk.audit_logs")){working.audit.push(args);return result([])}
 throw Error("Unexpected query: "+q);
 }};
 }};
 return pool;
}
const transfer={id:7,entity_type:"CHILD",source_entity_id:12,source_campus_id:1,destination_campus_id:2,status:"PENDING_SOURCE"};
const source={id:3,campus_id:1,access_level:"TPK_SUPER_ADMIN"};
const dest={id:4,campus_id:2,access_level:"TPK_SUPER_ADMIN"};
test("source approval requires destination decision",async()=>{
 const db=dbFor({transfer,audit:[]});
 assert.equal((await transferDecision(db,dest,7,{decision:"APPROVE"})).status,403);
 assert.equal(db.state.transfer.status,"PENDING_SOURCE");
 assert.equal((await transferDecision(db,source,7,{decision:"APPROVE"})).data.status,"PENDING_DESTINATION");
 assert.equal((await transferDecision(db,source,7,{decision:"APPROVE"})).status,403);
 assert.equal((await transferDecision(db,dest,7,{decision:"DECLINE"})).data.status,"DECLINED_DESTINATION");
 assert.equal(db.state.audit.length,2);
});
test("teachers cannot approve and event volunteers cannot request",async()=>{
 const db=dbFor({transfer,audit:[]});
 assert.equal((await transferDecision(db,{...source,access_level:"TPK_ADMIN"},7,{decision:"APPROVE"})).status,403);
 assert.equal((await transferCreate(db,{...source,access_level:"EVENT_VOLUNTEER"},{entityType:"CHILD",entityId:12,destinationCampusId:2})).status,403);
 assert.equal((await transferRead(db,{...source,access_level:"EVENT_VOLUNTEER"},"/api/v1/transfers")).status,403);
});
