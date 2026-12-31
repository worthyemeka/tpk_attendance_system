const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
require.extensions[".ts"] = (module, filename) => {
  const source = fs.readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS}});
  module._compile(compiled.outputText, filename);
};
const {registrationIssues, validRegistrationPhone} = require("../src/lib/admin-registration-validation.ts");
const base = {
  guardian: {firstName:"Test",lastName:"Guardian",phone:"0803 123 4567",secondaryPhone:"",email:"",relationship:"Mother",address:"Test address"},
  children:[{firstName:"Test",lastName:"Child",dateOfBirth:"2020-05-10",gender:"MALE"}],
  campusId:1, classesReady:true, classes:[{id:1,minAge:6,maxAge:8}], today:"2026-12-31"
};
assert.equal(validRegistrationPhone("+234 803 123 4567"), true);
assert.equal(validRegistrationPhone("0803"), false);
assert.deepEqual(registrationIssues(base), []);
assert.deepEqual(registrationIssues({...base,guardian:{...base.guardian,address:""}}).map(x=>x.field),["guardian-address"]);
assert.deepEqual(registrationIssues({...base,guardian:{...base.guardian,phone:"123",email:"bad",secondaryPhone:"123"}}).map(x=>x.field),["guardian-phone","guardian-secondary","guardian-email"]);
assert.deepEqual(registrationIssues({...base,classesReady:false}).map(x=>x.field),["campus"]);
assert.deepEqual(registrationIssues({...base,classes:[]}).map(x=>x.field),["child-0-dob"]);
assert.deepEqual(registrationIssues({...base,children:[{...base.children[0],dateOfBirth:"2025-01-01",gender:""}]}).map(x=>x.field),["child-0-dob","child-0-gender"]);
console.log("Registration validation checks passed.");
