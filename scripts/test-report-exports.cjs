// Exercise the production PDF writer and safe HTML identity fallback without an API.
const fs=require('node:fs'),assert=require('node:assert/strict'),ts=require('typescript');
require.extensions['.ts']=(module,file)=>module._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,file);
const {createTablePdf,pdfInitials}=require('../src/lib/table-pdf.ts');
const {csvText,reportFilename}=require('../src/lib/report-export.ts');
const {reportHeader,reportStyles}=require('../src/lib/branded-print.ts');
const {readTeacherSession,authHeaders}=require('../src/lib/session.ts');
const teacher={staffUserId:10,sessionToken:"test",campusCode:"PETRA-LEKKI",accessLevel:"TPK_SUPER_ADMIN",globalAdmin:true};
let campus="PETRA-MABUSHI";
global.window={location:{origin:"https://example.org"},localStorage:{getItem:()=>JSON.stringify(teacher)},sessionStorage:{getItem:()=>campus}};
assert.equal(authHeaders()["X-TPK-Campus"],campus);
assert.match(reportHeader(),/TPK Abuja/);
assert.match(reportStyles(),/table-header-group/);
assert.equal(reportFilename("TPK-team.csv"),"TPK-Abuja-team.csv");
teacher.globalAdmin=false;
assert.equal(authHeaders()["X-TPK-Campus"],undefined);
assert.equal(readTeacherSession().campusCode,"PETRA-LEKKI");
assert.match(reportHeader(),/TPK Lekki/);
assert.equal(pdfInitials('Min. Gloria Bola'),'GB');
assert.equal(csvText(["Name","Note","Count"],[['A, "B"','One\nTwo',0]]),
  '\uFEFF"Campus","Name","Note","Count"\r\n"TPK Lekki","A, ""B""","One\r\nTwo","0"\r\n');
assert.ok(csvText(["Input"],[['=1+1']]).includes('"\'=1+1"'));
(async()=>{
 const pdf=await createTablePdf({title:"Roster",columns:["Name","Note"],rows:[["One","content ".repeat(3400)+"LAST-WORD"]]}).text();
 assert.ok(pdf.includes("LAST-WORD"));
 assert.ok(pdf.includes("TPK Lekki")&&!pdf.includes("Mabushi"));
 assert.ok((pdf.match(/\/Type \/Page\b/g)||[]).length>2);
 console.log("PASS: campus exports, scoped requests, CSV escaping, headers and multipage PDF");
})().catch(error=>{console.error(error);process.exitCode=1});
