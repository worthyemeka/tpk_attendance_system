import test from "node:test";
import assert from "node:assert/strict";
import {nodeConnectionOptions} from "../../backend/node-connection.mjs";
test("uses the dedicated role and verified TLS with arbitrary password characters",()=>{
 const options=nodeConnectionOptions({TPK_POSTGRES_PASSWORD:"a#b@c%123"});
 assert.equal(options.password,"a#b@c%123");
 assert.equal(options.user,"tpk_node_app.jxrlraznobohpqjldfwq");
 assert.equal(options.ssl.rejectUnauthorized,true);
 assert.equal(options.port,6543);
});
test("rejects other projects and privileged database users",()=>{
 assert.throws(()=>nodeConnectionOptions({}));
 assert.throws(()=>nodeConnectionOptions({TPK_POSTGRES_URL:"postgres://postgres:pass@db.jxrlraznobohpqjldfwq.supabase.co/postgres"}));
 assert.throws(()=>nodeConnectionOptions({TPK_POSTGRES_URL:"postgres://tpk_node_app:pass@db.other.supabase.co/postgres"}));
 const options=nodeConnectionOptions({TPK_POSTGRES_URL:"postgres://tpk_node_app:pass@db.jxrlraznobohpqjldfwq.supabase.co/postgres?sslmode=disable"});
 assert.equal(new URL(options.connectionString).search,"");
 assert.equal(options.ssl.rejectUnauthorized,true);
});
