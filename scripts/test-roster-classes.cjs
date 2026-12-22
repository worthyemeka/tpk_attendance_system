const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText, file);
const { sundayRosterColumns, matchesSundayRosterColumn } = require('../src/lib/sunday-roster-columns.ts');
const { weeklyRosterRows } = require('../src/lib/weekly-roster-pdf.ts');
const { classForBirthDate } = require('../src/lib/automatic-class.ts');
const classes = [
  { id: 2, name: 'Tribe A', ageLabel: 'Ages 9–11', minAge: 9, maxAge: 11 },
  { id: 3, name: 'Tribe B', ageLabel: 'Ages 6–8', minAge: 6, maxAge: 8 },
  { id: 4, name: 'Tribe C', ageLabel: 'Ages 3–5', minAge: 3, maxAge: 5 },
  { id: 1, name: 'TribePetra Teens', ageLabel: 'Ages 12–19', minAge: 12, maxAge: 19 },
];
const columns = sundayRosterColumns(classes);
assert(!sundayRosterColumns(classes,true).some(item=>item.code==='FIRST_SERVICE_TEAM'),'single service does not require a first service team');
assert.equal(sundayRosterColumns(classes,true,true).find(item=>item.code==='FIRST_SERVICE_TEAM').label,'Service support','retained assignments stay visible as a role');
assert.deepEqual(columns.filter(item => item.code === 'CLASS_TEACHER').map(item => item.classId), [2, 3, 4, 1]);
const teens = columns.find(item => item.classId === 1);
assert.equal(teens.label, 'TribePetra Teens');
assert.equal(teens.sub, 'Ages 12–19');
assert.ok(matchesSundayRosterColumn({ dutyCode: 'CLASS_TEACHER', classId: 1 }, teens));
assert.ok(!matchesSundayRosterColumn({ dutyCode: 'CLASS_TEACHER', classId: 2 }, teens));
assert.ok(!matchesSundayRosterColumn({ dutyCode: 'ASSEMBLY', classId: 1 }, teens));
assert.ok(matchesSundayRosterColumn({ dutyCode: 'CLASS_TEACHER', classId: '1' }, teens));
assert.equal(sundayRosterColumns([{ id: 1, name: 'Renamed Teens', ageLabel: 'Ages 12–19' }])[1].label, 'Renamed Teens');
assert.ok(sundayRosterColumns([...classes, { id: 5, name: 'Additional configured class' }]).some(item => item.classId === 5));
assert.equal(classForBirthDate(classes, '2014-10-06', '2026-10-06').id, 1);
assert.equal(classForBirthDate(classes, '2007-10-06', '2026-10-06').id, 1);
const assignment = { id: 1, userId: 99, assignmentDate: '2026-10-11', status: 'ASSIGNED', dutyCode: 'CLASS_TEACHER', dutyName: 'Class Teacher', classId: 1, className: 'TribePetra Teens', teacherName: 'Sample teacher' };
assert.ok([...weeklyRosterRows([assignment], '2026-10-11')[0].roles].some(role => role.includes('TribePetra Teens')));
const roster = fs.readFileSync('src/app/account/roster/page.tsx', 'utf8');
// Render the actual roster views, including the Teens cell, rather than only
// testing a helper that the UI might fail to use.
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { rosterPlan } = require('../src/lib/roster-plan.ts');
require.extensions['.tsx'] = (module, file) => module._compile(ts.transpileModule(
  fs.readFileSync(file,'utf8').replaceAll('@/', '../../..' + '/').replace(/import "[^"]+\.css";/g,''),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,jsx:ts.JsxEmit.ReactJSX}}).outputText,file);
const { RosterViews } = require('../src/app/account/roster/roster-views.tsx');
const dates=['2026-10-11','2026-10-18','2026-10-25'];
const sessions=dates.flatMap((serviceDate,i)=>['FIRST_SERVICE','SECOND_SERVICE','SERVICE_3'].slice(0,i+1)
  .map((serviceType,j)=>({serviceDate,id:10*i+j+1,name:'Service '+(j+1),serviceType})));
const people=[{...assignment,serviceSessionId:1},{...assignment,assignmentDate:dates[2],teacherName:'Third only',serviceSessionId:23}];
const build=(items,matching=false)=>rosterPlan(dates,sessions,classes,items,true,'',matching);
const plan=build(people);
assert.deepEqual(dates.map(date=>plan.filter(s=>s.date===date).length),[1,2,3]);
assert.ok(plan.every(block=>block.slots.length===classes.length+6));
assert.deepEqual(plan.map(b=>b.slots.flatMap(slot=>slot.items.map(person=>person.teacherName))),
  [['Sample teacher'],[],[],[],[],['Third only']]);
assert.equal(rosterPlan(dates,[],classes,people,true,'',false).length,0);
assert.equal(build([{...people[0],status:"CANCELLED"}],true).flatMap(b=>b.slots).length,0);
const render=(display,sections,locked=true)=>renderToStaticMarkup(React.createElement(RosterViews,{
  sections,planDays:dates,day:dates[0],display,locked,chooseDay(){},assign(){},download(){},renderPeople:items=>items.map(t=>t.teacherName).join(', ')
}));
for(const view of ['GRID','LIST','CALENDAR']){
  const html=render(view,plan);
  assert.match(html,/TribePetra Teens/);
  assert.match(html,/Sample teacher/);
  assert.match(html,/Ages 12–19/);
  assert.match(render(view,build([])),/Unfilled/);
  assert.doesNotMatch(render(view,build([people[0]],true),false),/plan-add|Tribe A/);
}
assert.match(render('GRID',plan).split('<table')[0],/Sample teacher/);
assert.doesNotMatch(render('GRID',plan).split('<table')[0],/Third only/);
assert.match(render('GRID',plan).split('<table').at(-1),/Third only/);
assert.ok(roster.includes('sections.flatMap(section=>section.slots.map'), 'Exports follow the selected service and slots');
assert.ok(!roster.includes('className: "Tribe A"'), 'No fixed classroom allowlist');
const classrooms = fs.readFileSync('src/components/classrooms-workspace.tsx', 'utf8');
assert.ok(classrooms.includes('fetch(`${apiBase}/api/v1/classes`'));
assert.ok(classrooms.includes('{classOptions.map((item) => ('), 'Class choices must survive search/status/service filters');
console.log('PASS: all configured classes in grid/list/calendar and monthly/weekly exports; ID-based matching; Teens age placement; stable classroom filters.');
