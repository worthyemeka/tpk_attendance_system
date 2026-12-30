// Calendar calculations use the campus timezone, never the server's timezone.
export function localClock(now, timeZone="Africa/Lagos"){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",
  hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(now).map(p=>[p.type,p.value]));
 const date=parts.year+"-"+parts.month+"-"+parts.day;
 return {date,day:new Date(date+"T12:00:00Z").getUTCDay(),minute:Number(parts.hour)*60+Number(parts.minute)};
}
export function addDays(date,n){
 const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);
}
export function reminderWindow(clock){
 if(clock.day===5&&clock.minute>=480)return {date:addDays(clock.date,2),kind:"FRIDAY"};
 if(clock.day===6&&clock.minute>=1200)return {date:addDays(clock.date,1),kind:"SATURDAY"};
 if(clock.day===0&&clock.minute>=360&&clock.minute<720)return {date:clock.date,kind:"SUNDAY"};
 return null;
}
export function dutyLines(duties){
 return duties.map(d=>[d.assignment_date,d.service,d.role,d.class_name].filter(Boolean).join(" · "));
}
export function notice(key,campusId,staffId,type,subject,lines,path){
 return {key:"NODE:"+key,campusId,staffId,type,subject,lines,path};
}
export function rosterReminder(window,person,allDuties){
 const own=allDuties.filter(d=>String(d.user_id)===String(person.id));
 if(!own.length)return null;
 const lines=["Your duties this Sunday:",...dutyLines(own)];
 if(window.kind!=="FRIDAY"){
  const colleagues=allDuties.filter(d=>String(d.user_id)!==String(person.id));
  if(colleagues.length)lines.push("Serving with you:",...colleagues.map(d=>[d.name,d.service,d.role,d.class_name].filter(Boolean).join(" · ")));
 }
 return notice(["REMINDER",window.kind,window.date,person.id].join(":"),person.campus_id,person.id,
  "ROSTER_REMINDER","Your Sunday duties",lines,"/account/roster");
}
export function safeEmail(value){return typeof value==="string"&&value.length<=254&&/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);}
export function renderMail(item,origin){
 const url=new URL(item.path,origin);
 if(url.origin!==new URL(origin).origin||!url.pathname.startsWith("/account/"))throw Error("Invalid dashboard link");
 return {subject:String(item.subject).replace(/[\r\n]/g," "),text:
  "Hello "+item.name+",\n\n"+item.lines.join("\n")+"\n\nOpen your dashboard: "+url.href+"\n\nWith love,\nYour TPK family"};
}
