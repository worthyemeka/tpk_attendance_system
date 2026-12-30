import test from "node:test";
import assert from "node:assert/strict";
import {dispatchNodeRequest} from "../../backend/node-http-adapter.mjs";

test("passes method, path, headers and body to the Node handler",async()=>{
 const request=new Request("https://example.test/api/v1/example?q=one",{
  method:"PATCH",headers:{authorization:"Bearer test","content-type":"application/json"},body:'{"a":1}'
 });
 const response=await dispatchNodeRequest(request,async(req,res)=>{
  assert.equal(req.method,"PATCH");
  assert.equal(req.url,"/api/v1/example?q=one");
  assert.equal(req.headers.authorization,"Bearer test");
  const parts=[];for await(const part of req)parts.push(part);
  res.writeHead(201,{"Content-Type":"application/json"});
  res.end(Buffer.concat(parts));
 });
 assert.equal(response.status,201);
 assert.deepEqual(await response.json(),{a:1});
});

test("does not disclose database errors",async()=>{
 const response=await dispatchNodeRequest(new Request("https://example.test/api/test"),async()=>{throw Error("secret");});
 assert.equal(response.status,503);
 assert.doesNotMatch(await response.text(),/secret/);
});
