import test from "node:test";
import assert from "node:assert/strict";
import {authorizeEmailTest,sendEmailTest} from "../../backend/node-email-test.mjs";

test("email test requires a verified super admin session",async()=>{
 const token="a".repeat(64),env={PHP_API_URL:"https://legacy.example.org"};
 assert.equal(await authorizeEmailTest("invalid",env),false);
 assert.equal(await authorizeEmailTest(token,env,async(url,options)=>{
  assert.equal(url.href,"https://legacy.example.org/api/teachers/session");
  assert.equal(options.headers.Authorization,"Bearer "+token);
  return {ok:true,json:async()=>({teacher:{accessLevel:"TPK_SUPER_ADMIN"}})};
 }),true);
 assert.equal(await authorizeEmailTest(token,env,async()=>({ok:true,json:async()=>({teacher:{accessLevel:"TPK_ADMIN"}})})),false);
});
test("live email test can only send to the provider simulator",async()=>{
 const id=await sendEmailTest({RESEND_API_KEY:"test-only"},new Date("2027-01-01T12:00:00Z"),async(url,options)=>{
  const mail=JSON.parse(options.body);
  assert.equal(url,"https://api.resend.com/emails");
  assert.deepEqual(mail.to,["delivered@resend.dev"]);
  assert.match(mail.from,/mail\.faithconf\.org/);
  return {ok:true,json:async()=>({id:"test-id"})};
 });
 assert.equal(id,"test-id");
});
