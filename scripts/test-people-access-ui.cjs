const fs = require('node:fs');
const assert = require('node:assert/strict');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Render both navigation surfaces with a session, without mounting a browser or making API calls.
const code = ts.transpileModule(fs.readFileSync('src/components/sidebar.tsx','utf8').replace(/<style jsx( global)?>/g, '<style>'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 }
}).outputText;
function nav(accessLevel, section, globalAdmin=false) {
  const view = {};
  const state = [{accessLevel,globalAdmin, firstName:'Test',lastName:'Teacher'},false,section];
  new Function('exports','require',code)(view, name => {
    if(name === './role-badge') return {RoleBadge:()=>null};
    if(name === '@/lib/teacher-campuses') return {teacherCampuses:{'PETRA-LEKKI':'TPK Lekki','PETRA-MABUSHI':'TPK Abuja'}};
    if(name === 'react') return {...React,useState:initial=>[state.length?state.shift():initial,()=>{}],useEffect(){}};
    if(name === 'next/navigation') return {usePathname:()=>'/account/overview',useRouter:()=>({})};
    if(name === 'next/link') return {default:'a'};
    if(name === 'next/image') return {default:()=>null};
    if(name === '@/components/notification-bell') return {NotificationBell:()=>null};
    if(name === '@/components/use-profile-dialog') return {useProfileDialog(){}};
    if(name.startsWith('@/') || name.endsWith('.css')) return {};
    return require(name);
  });
  const html = renderToStaticMarkup(React.createElement(view.Sidebar));
  return section ? html.split('role="dialog"')[1].split('</nav>')[0] : html.split('aria-label="Dashboard navigation"')[1].split('</nav>')[0];
}
for (const role of ['TPK_SUPER_ADMIN','TPK_FOLLOW_UP_ADMIN','TPK_ADMIN','EVENT_VOLUNTEER']) {
  const desktop = nav(role,null);
  for(const [section,links] of Object.entries({
    Sunday:['check-in','pick-up','classrooms'],
    People:['team','children','guardians','families','relations'],
    Ministry:['roster','teacher-check-in','events','classes','reports'],
    More:['settings','discussions/classrooms','discussions/assembly','discussions/head-of-service','discussions/attendance']
  })) {
    const mobile = nav(role,section);
    for (const link of links) {
      const restricted = link.startsWith('discussions/') || ['children','guardians','families','relations'].includes(link);
      const expected = link === 'reports' ? role === 'TPK_SUPER_ADMIN' : !(role === 'EVENT_VOLUNTEER' && restricted);
      for(const surface of [desktop,mobile]) assert.equal(surface.includes('href="/account/'+link+'"'),expected,role+' '+link);
    }
  }
}
for(const file of ['app-shell','account-guard']) assert.ok(!fs.readFileSync('src/components/'+file+'.tsx','utf8').includes('PeopleRecordsGuard'));
console.log('PASS: Staff and volunteer links on desktop and all four mobile menus.');

for (const section of [null, 'More']) {
  assert.match(nav('TPK_SUPER_ADMIN',section,true), /href="\/account\/global\/teachers"/);
  for(const role of ['TPK_SUPER_ADMIN','TPK_ADMIN']){
    assert.doesNotMatch(nav(role,section), /href="\/account\/global/);
  }
}
