"use client";
import { TitleFlower } from "./person-record";
import { DataTable } from "./data-table";
import Link from "next/link";
import { FormEvent,useCallback,useEffect,useRef,useState } from "react";
import { FiArrowLeft,FiArrowRight,FiUserCheck,FiCalendar,FiCheck,FiCopy,FiDownload,FiPlus,FiEdit2,FiSearch,FiUsers,FiX } from "react-icons/fi";
import { AppSelect } from "./app-dropdown";
import { byEventMonth, monthsInYear, eventsInYear, eventYears } from "./event-month-board";
import { TeacherAttribution } from "./teacher-attribution";
import { RecordBadge } from "./record-badge";
import { StatCard } from "./stat-card";
import { DirectoryPagination } from "./directory-pagination";
import { apiBase,authHeaders,mediaUrl } from "@/lib/session";
import { downloadTablePdf,loadEventReportBranding } from "@/lib/table-pdf";
import { campusToday,registrationEligibility } from "@/lib/registration-eligibility";
import { eventCountdown,eventDate,type MinistryEvent,type EventSummary,type EventSession } from "@/lib/events";
import { EventCurriculum, EventDays, EventImports, EventVolunteerRegistration, eventRequest, type HistoryData, type Campus, type EventDay } from "./event-history-panels";
import { eventLifecycle } from "@/lib/events";
import "./events-workspace.css";
import "./events-calendar-filter.css";
import { EventChildRegister } from "./event-child-register";
import { EventAppearanceEditor } from "./event-appearance-editor";
import { paletteStyle } from "@/lib/event-palette";
import { EventHistoricalVolunteers, EventHistoricalRoster } from "./event-historical-roster";
import { EventAttendanceReport,EventCampusReport } from "./event-attendance-report";
import { YouTubeVideoCard } from "./youtube-video-card";
import { TeenProgrammeForm,TeenProgrammeRules,TeenProgrammeRegister,type TeenProgramme,type TeenRegistration } from "./teen-programme";
type Group={id:number;name:string;minAge:number;maxAge:number};
type Child={id:number;name:string;dateOfBirth:string;homeCampusId?:number;reportedAge?:number;ageQualifier?:string;careNotes?:string;groupId?:number;groupName?:string;guardianName?:string;guardianPhone:string;emergencyPhone:string;homeCampus:string;referenceCode:string;sessionIds:string};
type Arrival={id:number;childId:number;sessionId:number;pickupCode:string;pickedUpAt?:string};
type VolunteerAssignment={id:number;userId:number;name:string;profileImageUrl?:string;sessionId:number|null;sessionName:string|null;startsAt:string|null;groupId:number|null;groupName:string|null;responsibility:string};
type Workspace=HistoryData&{teenProgramme?:TeenProgramme|null;teenRegistrations?:TeenRegistration[];volunteerAssignments:VolunteerAssignment[];responsibilities:string[];event:MinistryEvent;summary:EventSummary;sessions:EventSession[];groups:Group[];children:Child[];attendance:Arrival[];volunteers:{userId:number;name:string;duty:string;profileImageUrl?:string}[];staff:{id:number;name:string}[];canManage:boolean;canOperate:boolean;canCheckIn:boolean;canPickUp:boolean};
type Guest={id?:number;name:string;dateOfBirth:string;careNotes:string;selected:boolean};
type Registration={guardianName:string;guardianPhone:string;emergencyPhone:string;homeCampus:string;homeCampusId?:number;children:Guest[];sessionIds:number[]};
type Mode="create"|"edit"|"register"|"sessions"|"groups"|"volunteers"|"duplicate";
const statusLabel=(status:string)=>({PUBLISHED:"Published",UPCOMING:"Upcoming",LIVE:"Live / current",COMPLETED:"Completed",ARCHIVED:"Archived",DRAFT:"Draft · Super Admin only",CANCELLED:"Cancelled"}[status]||status);
const tabs=["Overview","Registrations","Attendance","Groups","Volunteers","Roster","Curriculum","Reports"] as const;
async function request(path:string,method="GET",body?:unknown,publicRequest=false){const r=await fetch(`${apiBase}/api/v1/${publicRequest?"public/events":"events"}${path}`,{method,headers:{...(publicRequest?{}:authHeaders()),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:"no-store"});const b=await r.json().catch(()=>null);if(!r.ok||!b?.success)throw Error(b?.error?.message||"This event could not be loaded. Please try again.");return b.data;}
function useClock(){const[now,setNow]=useState(new Date());useEffect(()=>{const t=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(t);},[]);return now;}
export function EventHighlights(){const[items,setItems]=useState<MinistryEvent[]>([]);const now=useClock();useEffect(()=>{request("").then(b=>setItems(b.items)).catch(()=>{});},[]);const upcoming=items.filter(e=>Boolean(Number(e.countdown))&&e.status==="PUBLISHED"&&e.endDate>=campusToday(now)).sort((a,b)=>a.startDate.localeCompare(b.startDate)).slice(0,2);return upcoming.length?<section className="event-highlights" aria-label="Upcoming events">{upcoming.map(e=><Link key={e.id} href={`/account/events?event=${e.id}`}><i><FiCalendar/></i><div><small>Events &amp; Conferences</small><h3>{e.name}</h3><b>{eventCountdown(e,now)}</b><p>{Number(e.summary?.registered||0)} children registered · {Number(e.summary?.volunteers||0)} volunteers{campusToday(now)>=e.startDate?` · ${Number(e.summary?.checkedIn||0)} checked in today`:""}</p></div><span>View event →</span></Link>)}</section>:null;}
export function EventsWorkspace(){
 const[editRequested,setEditRequested]=useState(false);const[assignment,setAssignment]=useState<VolunteerAssignment|null>(null);const[items,setItems]=useState<MinistryEvent[]>([]);const[canManage,setCanManage]=useState(false);const[id,setId]=useState(0);const[data,setData]=useState<Workspace|null>(null);const[tab,setTab]=useState<(typeof tabs)[number]>("Overview");const[loading,setLoading]=useState(true);const[error,setError]=useState("");const[message,setMessage]=useState("");const[query,setQuery]=useState("");const[status,setStatus]=useState("");const[selectedMonth,setSelectedMonth]=useState("");const[selectedYear,setSelectedYear]=useState(()=>Number(campusToday().slice(0,4)));const[sessionId,setSessionId]=useState("");const[page,setPage]=useState(1);const[pageSize,setPageSize]=useState(12);const[modal,setModal]=useState<Mode|null>(null);const[pickup,setPickup]=useState<Arrival|null>(null);const[busy,setBusy]=useState(false);const now=useClock();const version=useRef(0);
 useEffect(()=>{const next=Number(new URLSearchParams(window.location.search).get("event"));if(next>0)setId(next);},[]);
 const load=useCallback(async()=>{const current=++version.current;setLoading(true);setError("");try{const b=await request(id?`/${id}`:"");if(current!==version.current)return;if(id){setData(b);setSessionId(previous=>b.sessions.some((s:EventSession)=>String(s.id)===previous)?previous:String(b.sessions[0]?.id||""));}else{setItems(b.items);setCanManage(b.canManage);setData(null);}}catch(e){if(current===version.current)setError(e instanceof Error?e.message:"Could not load events.");}finally{if(current===version.current)setLoading(false);}},[id]);
 useEffect(()=>{void load();},[load]);useEffect(()=>{if(data?.teenProgramme)setTab("Registrations");},[data?.event.id]);useEffect(()=>{if(editRequested&&data?.canManage){setEditRequested(false);setModal("edit");}},[editRequested,data]);useEffect(()=>setPage(1),[query,status,selectedMonth,sessionId,id,pageSize,tab]);
 useEffect(()=>{if(!id||tab!=="Attendance")return;const timer=setInterval(()=>{if(!busy&&!modal&&!pickup)void load();},15000);return()=>clearInterval(timer);},[id,tab,busy,modal,pickup,load]);
 function open(next:number){setId(next);setData(null);setTab("Overview");setQuery("");setMessage("");window.history.replaceState(null,"",next?`/account/events?event=${next}`:"/account/events");}
 async function act(path:string,body:unknown){if(busy)return;setBusy(true);setError("");try{const b=await request(`/${id}/${path}`,"POST",body);setMessage(path==="check-in"?`Checked in. Guardian pickup code: ${b.pickupCode}`:"Saved successfully.");setPickup(null);await load();}catch(e){setError(e instanceof Error?e.message:"Could not save.");}finally{setBusy(false);}}
 const filteredEvents=eventsInYear(items,selectedYear).filter(e=>(!status||eventLifecycle(e,now)===status)&&e.name.toLowerCase().includes(query.trim().toLowerCase()));
 const programmes=byEventMonth(filteredEvents,selectedYear,selectedMonth);
 const hasListFilters=Boolean(query.trim()||status||selectedMonth);
 const availableYear=eventYears(items,now).filter(year=>eventsInYear(items,year).length>0).sort((a,b)=>Math.abs(a-selectedYear)-Math.abs(b-selectedYear)||b-a)[0];
 function clearListFilters(){setSelectedMonth("");setQuery("");setStatus("");}

 const eventActions = (event: (typeof programmes)[number]) => (
   <div className="programme-actions">
     {canManage && <button onClick={() => {open(Number(event.id));setEditRequested(true);}} aria-label={`Edit ${event.name}`}>
       <FiEdit2 /> {event.status === "DRAFT" ? "Edit draft" : "Edit"}
     </button>}
     <button onClick={() => open(Number(event.id))} aria-label={`View ${event.name}`}>View event <FiArrowRight /></button>
   </div>
 );
 const monthNames = monthsInYear(selectedYear);
 const compactEvents = programmes.length > 0 && (
   <div className="event-programmes">
     {programmes.map(event => (
       <article className="programme-ticket" key={event.id}>
         <div className="ticket-top">
           <time dateTime={event.startDate}>
             <span>{monthNames[Number(event.startDate.slice(5,7))-1]?.label.slice(0,3)}</span>
             <b>{Number(event.startDate.slice(8,10))}</b>
           </time>
           <div>
             <small>{event.type !== "OTHER" && event.type.replaceAll("_"," ").toLowerCase()+" · "}{statusLabel(eventLifecycle(event,now))}</small>
             <h2>{event.name}</h2>
             <p>{eventDate(event.startDate)}{event.endDate !== event.startDate && <> – {eventDate(event.endDate)}</>}</p>
             {Boolean(Number(event.countdown)) && <p>{eventCountdown(event,now)}</p>}
           </div>
         </div>
         <div className="ticket-counts">
           <span><FiUserCheck /><b>{Number(event.summary?.registered || 0)}</b> registered</span>
           <span><FiUsers /><b>{Number(event.summary?.volunteers || 0)}</b> volunteers</span>
         </div>
         {eventActions(event)}
       </article>
     ))}
   </div>
 );


const children=(data?.children||[]).filter(c=>!query||[c.name,c.guardianName,c.homeCampus,c.groupName].join(" ").toLowerCase().includes(query.toLowerCase()));
 async function exportReport(){if(!data)return;const historical=data.historicalReport.length>0;try{await downloadTablePdf(`TPK-${data.event.name.replace(/[^a-z0-9]+/gi,"-")}-event-report.pdf`,{branding:await loadEventReportBranding(data.event.type),title:data.event.name,subtitle:`Event report | ${eventDate(data.event.startDate)} - ${eventDate(data.event.endDate)}${historical?" | Imported source checkboxes; not live pickup status":""}`,columns:historical?["Day","Recorded rows","Present","Unchecked drop-off","Pickup recorded","Pickup unknown"]:["Session","Expected","Checked in","Awaiting pickup"],rows:historical?data.historicalReport.map(d=>[`${d.label} - ${eventDate(d.date)}`,String(d.recorded),String(d.present||0),String(d.absent||0),String(d.pickedUp||0),String(d.pickupUnknown||0)]):data.sessions.map(s=>[`${s.name} - ${eventDate(s.startsAt)}`,String(s.expected||0),String(s.attended||0),String(s.awaitingPickup||0)])});}catch(e){setError(e instanceof Error?e.message:"Export unavailable.");}}
 return <section className={`events-workspace ${data?.appearance.enabled && data.appearance.preset !== "DEFAULT" ? "event-local-theme" : ""}`} style={data?.appearance.enabled?paletteStyle(data.appearance.palette):undefined}><header className="events-heading"><div><p className="eyebrow">Special programmes</p>{id>0&&<button className="event-back" onClick={()=>open(0)}><FiArrowLeft/>All events</button>}<h1 className={!id?"illustrated-heading":undefined}>{data?.event.name||"Events & Conferences"}{!id && <TitleFlower colour="#ff9786" />}</h1>{!!id && <p>{data?.teenProgramme?"Boys aged 11–19 · Registrations and curriculum · No participant accounts":"Registration, care and attendance—separate from Sunday services."}</p>}</div>{(id?data?.canManage:canManage)&&<button className="solid-button" onClick={()=>setModal(id?"edit":"create")}>{id?<FiEdit2/>:<FiPlus/>}{id?"Edit event":"Create event"}</button>}</header>
 {error&&<div className="event-error" role="alert">{error}<button onClick={()=>void load()}>Retry</button></div>}{message&&<p className="event-success" role="status">{message}</p>}
 {!id ? <>
   <div className="event-list-filters">
     <Search value={query} set={setQuery} placeholder="Search events"/>
     <AppSelect aria-label="Event year" value={String(selectedYear)} onChange={e=>{setSelectedYear(Number(e.target.value));setSelectedMonth("");}}>
       {eventYears(items,now).map(year=><option key={year} value={year}>{year}</option>)}
     </AppSelect>
     <AppSelect aria-label="Event month" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)}>
       <option value="">All months</option>
       {monthsInYear(selectedYear).map(({key,label})=><option key={key} value={key}>{label}</option>)}
     </AppSelect>
     <AppSelect aria-label="Filter events" value={status} onChange={e=>setStatus(e.target.value)}>
       <option value="">All statuses</option>
       {(canManage?["UPCOMING","LIVE","COMPLETED","ARCHIVED","DRAFT","CANCELLED"]:["UPCOMING","LIVE","COMPLETED","ARCHIVED","CANCELLED"]).map(x=><option key={x} value={x}>{statusLabel(x)}</option>)}
     </AppSelect>
   </div>
   {loading ? <p role="status">Loading events…</p> : programmes.length>0 && !error &&
     <DataTable aria-label="Events and conferences" className="programme-list" layout="stack" actions compact={compactEvents}>
       <thead><tr>{["Event","Dates","Status","Registered","Volunteers","Actions"].map(title=><th key={title} scope="col">{title}</th>)}</tr></thead>
       <tbody>
         {programmes.map(e=><tr key={e.id}>
           <td><div className="event-identity">
             <time dateTime={e.startDate}><b>{Number(e.startDate.slice(8,10))}</b>{monthNames[Number(e.startDate.slice(5,7))-1]?.label.slice(0,3)}</time>
             <div><button onClick={()=>open(Number(e.id))}>{e.name}</button><small>{e.type.replaceAll("_"," ").toLowerCase()}</small></div>
           </div></td>
           <td data-label="Dates">{eventDate(e.startDate)}{e.endDate!==e.startDate && <> – {eventDate(e.endDate)}</>}
             {Boolean(Number(e.countdown))&&<small>{eventCountdown(e,now)}</small>}
           </td>
           <td data-label="Status"><RecordBadge tone={e.status==="PUBLISHED"?"green":e.status==="DRAFT"?"neutral":"orange"}>{statusLabel(eventLifecycle(e,now))}</RecordBadge></td>
           <td data-label="Registered">{Number(e.summary?.registered||0)}</td>
           <td data-label="Volunteers">{Number(e.summary?.volunteers||0)}</td>
           <td>{eventActions(e)}</td>
         </tr>)}

       </tbody>
     </DataTable>}
   {!loading&&!error&&!programmes.length&&<section className="event-empty event-list-empty" role="status">
     <span className="event-empty-icon"><FiCalendar aria-hidden="true"/></span>
     <div>
       <h2>{hasListFilters ? "No events match your filters" : items.length ? `No events in ${selectedYear} yet` : "No events yet"}</h2>
       <p>{hasListFilters ? "Try another search, month or status." : items.length ? "Events from other years are available in the year selector." : canManage ? "Create an event and add its sessions to get started." : "Programmes will appear here when your Super Admin creates them."}</p>
       {hasListFilters ? <button className="outline-button" onClick={clearListFilters}>Clear filters</button> : availableYear !== undefined && availableYear !== selectedYear ? <button className="outline-button" onClick={()=>setSelectedYear(availableYear)}>View {availableYear} events</button> : null}
     </div>
   </section>}</>:data&&<>
 {data.event.status==="DRAFT"&&data.canManage&&<div className="event-draft-banner"><FiEdit2/><div><b>This event is a private draft</b><p>Only Super Admins can see it. Finish planning, then make it live from Edit event.</p></div><button className="outline-button" onClick={()=>setModal("edit")}>Edit draft & publish</button></div>}
 <nav className="event-tabs" aria-label="Event sections">{(data.teenProgramme?tabs.filter(t=>t==="Registrations"||t==="Curriculum"):tabs).map(t=><button key={t} aria-current={tab===t?"page":undefined} onClick={()=>{setTab(t);setQuery("");}}>{t}</button>)}</nav>
 {!data.teenProgramme&&<div className="event-stats"><StatCard icon={<FiUsers/>} value={Number(data.summary.registered||0)} title="Registered children" description="" tone="green"/><StatCard icon={<FiCalendar/>} value={data.sessions.length} title="Sessions" description="" tone="blue"/><StatCard icon={<FiUsers/>} value={Number(data.summary.volunteers||0)} title="Volunteers" description="" tone="purple"/><StatCard icon={<FiCheck/>} value={Number(data.summary.registeredCampuses||0)} title="Total campuses registered" description="" tone="orange"/></div>}
 {data.teenProgramme&&<><p className="teen-programme-summary">{data.event.description}</p>{data.canManage&&<><TeenProgrammeRules form={data.teenProgramme} onSave={async rules=>{await request(`/${id}/teen-rules`,"PUT",{rules});await load();}}/><div className="teen-registration-tools"><label>Standalone registration page<input aria-label="Public programme registration link" readOnly value={typeof window!=="undefined"?`${window.location.origin}/events/${data.event.publicKey}`:""} onFocus={e=>e.target.select()}/></label><button type="button" className="outline-button" onClick={async()=>{try{await navigator.clipboard.writeText(`${window.location.origin}/events/${data.event.publicKey}`);setMessage("Standalone registration page link copied.");}catch{setMessage("Select the registration page link above and copy it.");}}}><FiCopy/>Copy page link</button>{data.event.status==="PUBLISHED"&&data.event.publicRegistration?<a className="outline-button" href={`/events/${data.event.publicKey}`} target="_blank" rel="noopener noreferrer">Open separate page</a>:<><a className="outline-button" href={`/events/${data.event.publicKey}?preview=${id}`} target="_blank" rel="noopener noreferrer">Preview separate page</a><small>The preview is Super Admin only and saves no registrations. Publish from Edit event to activate the public page for boys—no sign-in needed.</small></>}</div></>}</>}
 {tab==="Overview"&&<>{data.appearance.enabled&&data.appearance.artwork_url&&<img className="event-local-art" src={data.appearance.artwork_url} alt={`${data.event.name} artwork`}/>}<EventDays id={id} days={data.days} startDate={data.event.startDate} endDate={data.event.endDate} manage={data.canManage} reload={load}/><section className="event-panel"><h2>Programme details</h2>{data.event.themeName&&<h3>{data.event.themeName}</h3>}{data.event.themeSongUrl&&<YouTubeVideoCard url={data.event.themeSongUrl} label="Theme song"/>}<p>{data.event.description||"A safe, welcoming programme for children and families."}</p><div className="event-detail-grid"><div><small>Dates</small><b>{eventDate(data.event.startDate)} — {eventDate(data.event.endDate)}</b></div><div><small>Registration</small><b>{eventDate(data.event.registrationOpens||"")} — {eventDate(data.event.registrationCloses||"")}</b></div><div><small>Status</small><RecordBadge tone={data.event.status==="PUBLISHED"?"green":"neutral"}>{statusLabel(eventLifecycle(data.event,now))}</RecordBadge></div></div>{data.canManage&&data.event.publicRegistration&&data.event.status==="PUBLISHED"&&<div className="event-public-link"><label>Parent registration link<input readOnly value={`${window.location.origin}/events/${data.event.publicKey}`} onFocus={e=>e.target.select()}/></label><a className="outline-button" href={`/events/${data.event.publicKey}`} target="_blank" rel="noopener noreferrer">Preview form</a></div>}{data.canManage&&<button className="outline-button" onClick={()=>setModal("duplicate")}><FiCopy/>Duplicate event structure</button>}</section><section className="event-panel"><header><h2>Event sessions</h2>{data.canManage&&<button className="outline-button" onClick={()=>setModal("sessions")}><FiPlus/>Add session</button>}</header><div className="event-session-grid">{data.sessions.map(s=><article key={s.id}><FiCalendar/><h3>{s.name}</h3><p>{eventDate(s.startsAt)} · {s.startsAt.slice(11,16)}–{s.endsAt.slice(11,16)}</p><small>{Number(s.expected||0)} expected · {Number(s.attended||0)} checked in</small></article>)}</div>{!data.sessions.length&&<p>Add a session for each programme day or meeting before registering children.</p>}</section></>}
 {tab==="Registrations"&&data.teenProgramme&&<><TeenProgrammeRegister rows={data.canManage?(data.teenRegistrations||[]):data.children} privateDetails={data.canManage} startDate={data.event.startDate}/>{data.canManage&&<button className="solid-button" onClick={()=>setModal("register")}><FiPlus/>Add registration</button>}</>}
 {tab==="Registrations"&&!data.teenProgramme&&<><EventChildRegister key={`${id}-${tab}`} id={id} data={data} children={data.children} eventName={data.event.name} eventType={data.event.type} privateDetails={data.canOperate} manage={data.canManage} reload={load}/>{data.canManage&&<button className="solid-button" disabled={!data.sessions.length} onClick={()=>setModal("register")}><FiPlus/>Register children</button>}</>}
 {tab==="Attendance"&&<EventAttendanceReport eventName={data.event.name} eventType={data.event.type} children={data.children} sessions={data.sessions} days={data.days} arrivals={data.attendance} historical={data.historicalAttendance} canCheckIn={data.canCheckIn} canPickUp={data.canPickUp} busy={busy} onCheckIn={(childId,selectedSessionId)=>void act("check-in",{childId,sessionId:selectedSessionId})} onPickup={arrival=>setPickup(arrival as Arrival)}/>}
 {tab==="Groups"&&<section className="event-panel"><header><div><h2>Temporary event groups</h2><p>Automatic placement uses age on the event start date.</p></div>{data.canManage&&<button className="outline-button" onClick={()=>setModal("groups")}><FiPlus/>Add group</button>}</header><div className="event-session-grid">{data.groups.map(g=><article key={g.id}><FiUsers/><h3>{g.name}</h3><p>Ages {g.minAge}–{g.maxAge}</p>{data.children.every(c=>Object.prototype.hasOwnProperty.call(c,"sessionIds"))?<><small>{data.children.filter(c=>Number(c.groupId)===Number(g.id)).length} children</small><ul>{data.children.filter(c=>Number(c.groupId)===Number(g.id)).map(c=><li key={c.id}>{c.name}</li>)}</ul></>:<small>Group list will appear after the event service updates.</small>}</article>)}</div>{!data.groups.length&&<p>No groups have been added yet.</p>}{data.canManage&&<div className="event-group-assignments">{data.children.map(c=><label key={c.id}>{c.name}<AppSelect aria-label={`Group for ${c.name}`} value={String(c.groupId||"")} disabled={busy} onChange={e=>void act("group-assignment",{childId:c.id,groupId:Number(e.target.value)})}><option value="">Choose group</option>{data.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</AppSelect></label>)}</div>}</section>}
 {tab==="Volunteers"&&<><EventHistoricalVolunteers id={id} data={data} staff={data.staff} reload={load}/><section className="event-panel"><h2>Assigned event volunteers</h2><p>Event access is separate from the historical names recorded in an archived roster.</p><div className="event-session-grid">{data.volunteers.map(v=><article key={v.userId}><TeacherAttribution name={v.name} staffId={v.userId} photo={v.profileImageUrl}/><RecordBadge tone="neutral">{v.duty.replaceAll("_"," ")}</RecordBadge></article>)}</div>{!data.volunteers.length&&<p>No active staff assignments for this event.</p>}{data.canManage&&<button className="outline-button" onClick={()=>{setAssignment(null);setModal("volunteers");}}><FiPlus/>Assign existing teacher</button>}</section>{data.canManage&&<EventVolunteerRegistration id={id} data={data} sessions={data.sessions} groups={data.groups} reload={load}/>}</>}
 {tab==="Roster"&&<><EventHistoricalRoster id={id} data={data} staff={data.staff} eventType={data.event.type} reload={load}/>{(!data.historicalRoster?.length||data.volunteerAssignments.length>0)&&<EventVolunteerRoster data={data} onAssign={item=>{setAssignment(item||null);setModal("volunteers");}}/>}</>}
 {tab==="Curriculum"&&<EventCurriculum eventName={data.event.name} eventType={data.event.type} id={id} data={data} groups={data.groups} sessions={data.sessions} manage={data.canManage} reload={load}/>}
 {tab==="Overview"&&data.canManage&&<EventAppearanceEditor id={id} data={data} event={data.event} reload={load}/>}
{tab==="Reports"&&<><section className="event-panel"><h2>Historical attendance</h2><p>Source checkboxes are preserved separately. “Pickup recorded” is not a live pending-pickup count. Unknown facts remain unknown.</p><div className="event-table"><DataTable aria-label="Daily attendance"><thead><tr><th>Day</th><th>Recorded</th><th>Present</th><th>Unchecked drop-off</th><th>Pickup recorded</th><th>Pickup unknown</th></tr></thead><tbody>{data.historicalReport.map(d=><tr key={d.dayId}><td>{d.label}<small>{eventDate(d.date)}</small></td><td>{d.recorded}</td><td>{d.present||0}</td><td>{d.absent||0}</td><td>{d.pickedUp||0}</td><td>{d.pickupUnknown||0}</td></tr>)}</tbody></DataTable></div>{data.reportedStatistics.length>0&&<><h3>Source-reported statistics</h3><div className="event-detail-grid">{data.reportedStatistics.map((s,i)=><div key={i}><small>{data.days.find(d=>Number(d.id)===Number(s.dayId))?.label} · {s.metric}</small><b>{s.value}</b><small>{s.source} · page {s.page}</small></div>)}</div></>}{data.programme.length>0&&<button className="records-view-action" onClick={()=>setTab("Volunteers")}>View daily programme & volunteer roster →</button>}</section><section className="event-panel"><header><h2>Programme report</h2><button className="outline-button" disabled={!data.sessions.length&&!data.historicalReport.some(d=>Number(d.recorded)>0)} onClick={()=>void exportReport()}><FiDownload/>Export PDF</button></header>{!data.historicalReport.some(d=>Number(d.recorded)>0)&&<div className="event-table"><DataTable aria-label="Session attendance"><thead><tr><th>Session</th><th>Expected</th><th>Checked in</th><th>Awaiting pickup</th></tr></thead><tbody>{data.sessions.map(s=><tr key={s.id}><td><b>{s.name}</b><small>{eventDate(s.startsAt)}</small></td><td>{Number(s.expected||0)}</td><td>{Number(s.attended||0)}</td><td>{Number(s.awaitingPickup||0)}</td></tr>)}</tbody></DataTable></div>}<EventCampusReport eventName={data.event.name} eventType={data.event.type} children={data.children} sessions={data.sessions} days={data.days} arrivals={data.attendance} historical={data.historicalAttendance}/>{data.canOperate&&Number(data.summary.careNotes||0)>0&&<p>{Number(data.summary.careNotes)} children have care information for the event team to review.</p>}</section>{data.canManage&&<EventImports id={id} data={data} reload={load}/>}</>}
 </>}
 {modal&&<Dialog title={modal==="register"?(data?.teenProgramme?"Register for the Boys Programme":"Register children for this event"):modal==="create"?"Create event":modal==="edit"?"Edit event":`Add ${modal==="duplicate"?"a new edition":modal}`} onClose={()=>setModal(null)}>{modal==="create"||modal==="edit"?<Editor event={modal==="edit"?data?.event:undefined} days={data?.days} sessions={data?.sessions} onSaved={next=>{setModal(null);if(next===id)void load();else open(next);}}/>:data&&modal==="register"&&data.teenProgramme?<TeenProgrammeForm form={data.teenProgramme} startDate={data.event.startDate} onSubmit={async registration=>{const b=await request(`/${id}/registrations`,"POST",registration);setMessage(`Registration saved. Reference: ${b.referenceCode}`);setModal(null);await load();}}/>:data&&modal==="register"?<EventRegistrationForm sessions={data.sessions} startDate={data.event.startDate} eventId={id} campuses={data.campuses} onSubmit={async registration=>{const b=await request(`/${id}/registrations`,"POST",registration);setMessage(`Registration saved. Reference: ${b.referenceCode}`);setModal(null);await load();}}/>:data&&modal==="volunteers"?<VolunteerEditor data={data} assignment={assignment} onSaved={async()=>{setModal(null);setAssignment(null);await load();}}/>:data&&<Setup kind={modal as "sessions"|"groups"|"duplicate"} data={data} onSaved={async next=>{setModal(null);if(next)open(next);else await load();}}/>}</Dialog>}
 {pickup&&data&&<Dialog title="Verify event pickup" onClose={()=>setPickup(null)}><Pickup child={data.children.find(c=>Number(c.id)===Number(pickup.childId))!} busy={busy} onSave={(code,collector)=>void act("pickup",{pickupCode:code,collectorName:collector,guardianVerified:true})}/>{error&&<p role="alert" className="event-error">{error}</p>}</Dialog>}
 </section>;
}
function Search({value,set,placeholder="Search child, guardian or campus…"}:{value:string;set:(s:string)=>void;placeholder?:string}){return <label className="event-search"><FiSearch/><input aria-label="Search event records" value={value} onChange={e=>set(e.target.value)} placeholder={placeholder}/></label>;}
function Dialog({title,onClose,children}:{title:string;onClose:()=>void;children:React.ReactNode}){const ref=useRef<HTMLElement>(null);const close=useRef(onClose);close.current=onClose;useEffect(()=>{const previous=document.activeElement as HTMLElement;const overflow=document.body.style.overflow;document.body.style.overflow="hidden";ref.current?.focus();const keys=(e:KeyboardEvent)=>{if(e.key==="Escape")close.current();if(e.key!=="Tab")return;const nodes=Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),[tabindex="0"],select:not(:disabled),a[href]')||[]).filter(n=>n.getClientRects().length);if(!nodes.length)return;if(e.shiftKey&&(document.activeElement===nodes[0]||document.activeElement===ref.current)){e.preventDefault();nodes[nodes.length-1].focus();}else if(!e.shiftKey&&document.activeElement===nodes[nodes.length-1]){e.preventDefault();nodes[0].focus();}};document.addEventListener("keydown",keys);return()=>{document.body.style.overflow=overflow;document.removeEventListener("keydown",keys);previous?.focus();};},[]);return <div className="event-modal"><section ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><header><div><p className="eyebrow">TribePetra Kids</p><h2>{title}</h2></div><button aria-label="Close dialog" className="outline-button" onClick={onClose}><FiX/></button></header>{children}</section></div>;}
function Editor({event,days=[],sessions=[],onSaved}:{
  event?:MinistryEvent;
  days?:EventDay[];
  sessions?:EventSession[];
  onSaved:(id:number)=>void;
}){
  const [form,setForm]=useState({
    name:event?.name||"",type:event?.type||"CONFERENCE",
    startDate:event?.startDate||"",endDate:event?.endDate||"",
    registrationOpens:event?.registrationOpens||campusToday(),
    registrationCloses:event?.registrationCloses||"",
    themeName:event?.themeName||"",themeSongUrl:event?.themeSongUrl||"",
    timezone:event?.timezone||"Africa/Lagos",status:event?.status||"DRAFT",
    description:event?.description||"",countdown:event?Boolean(event.countdown):true,
    publicRegistration:event?.publicRegistration||false,
  });
  const [moveSchedule,setMoveSchedule]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const scheduleDates=[...new Set([
    ...days.map(day=>day.date),
    ...sessions.flatMap(session=>[session.startsAt.slice(0,10),session.endsAt.slice(0,10)]),
  ])].sort();
  const shift=event&&form.startDate?Date.parse(form.startDate)-Date.parse(event.startDate):0;
  const showMoveOption=Boolean(shift&&scheduleDates.length);
  const preview=showMoveOption?scheduleDates.map(date=>({
    date,
    moved:new Date(Date.parse(date)+shift).toISOString().slice(0,10),
  })):[];
  const firstDate=moveSchedule&&showMoveOption?preview[0]?.moved:scheduleDates[0];
  const lastDate=moveSchedule&&showMoveOption?preview.at(-1)?.moved:scheduleDates.at(-1);
  const scheduleOutside=Boolean(event&&form.startDate&&form.endDate&&firstDate&&lastDate&&
    (firstDate<form.startDate||lastDate>form.endDate));

  async function save(e:FormEvent){
    e.preventDefault();
    setBusy(true);
    setError("");
    try{
      const payload=event&&showMoveOption&&moveSchedule?{
        ...form,moveSchedule:true,originalStartDate:event.startDate,originalEndDate:event.endDate,
      }:form;
      const result=await request(event?`/${event.id}`:"",event?"PATCH":"POST",payload);
      onSaved(Number(result.id));
    }catch(error){
      setError(error instanceof Error?error.message:"Could not save event.");
    }finally{
      setBusy(false);
    }
  }

  return <form className="event-form" onSubmit={save}>
    <p>Drafts are visible only to Super Admins. Add sessions, groups and volunteers, then publish when ready. Past events remain fully accessible as historical records.</p>
    <div className="event-form-grid">
      <label>Event name<input required maxLength={180} value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Rain Conference 2027"/></label>
      <label>Event theme<input maxLength={180} value={form.themeName} onChange={e=>setForm({...form,themeName:e.target.value})}/></label>
      <label>Theme song URL<input type="url" value={form.themeSongUrl} onChange={e=>setForm({...form,themeSongUrl:e.target.value})}/></label>
      <label>Event timezone (IANA)<input required value={form.timezone} onChange={e=>setForm({...form,timezone:e.target.value})} placeholder="Africa/Lagos"/></label>
      <label>Programme type<AppSelect value={form.type} onChange={e=>setForm({...form,type:e.target.value})}>
        {["CONFERENCE","VBS","CAMP","SPECIAL_SERVICE","OTHER"].map(type=><option key={type} value={type}>{type.replaceAll("_"," ")}</option>)}
      </AppSelect></label>
      {(["startDate","endDate","registrationOpens","registrationCloses"] as const).map((key,index)=>
        <label key={key}>
          {["Start date","End date","Registration opens","Registration closes"][index]}
          <input type="date" required value={form[key]} onChange={e=>{
            const date=e.target.value;
            if(key==="startDate")setMoveSchedule(false);
            setForm({
              ...form,[key]:date,
              ...(key==="startDate"&&(!event||form.registrationOpens>date)?{registrationOpens:date}:{}),
              ...(key==="endDate"&&!form.registrationCloses?{registrationCloses:date}:{}),
            });
          }}/>
          {key==="startDate"&&form.endDate&&form.endDate<campusToday()&&
            <small className="event-past-hint">This event has already taken place. You can still publish it for record and archive purposes.</small>}
        </label>
      )}
      <label>Status<AppSelect value={form.status} onChange={e=>setForm({...form,status:e.target.value})}>
        <option value="DRAFT">Draft · Super Admin only</option>
        <option value="PUBLISHED">Published · upcoming, current or completed by date</option>
        <option value="ARCHIVED">Archived · historical record</option>
        <option value="CANCELLED">Cancelled</option>
      </AppSelect></label>
      {showMoveOption&&<div className="full event-reschedule">
        <label className="event-checkbox">
          <input type="checkbox" checked={moveSchedule} onChange={e=>setMoveSchedule(e.target.checked)}/>
          Move programme days and sessions
        </label>
        {moveSchedule&&<>
          <p>Session times and links to registrations and curriculum stay in place.</p>
          <ul aria-label="Proposed programme dates">
            {preview.map(({date,moved})=><li key={date}>{eventDate(date)} → {eventDate(moved)}</li>)}
          </ul>
        </>}
      </div>}
      {scheduleOutside&&<p className="full event-error" role="status">
        {moveSchedule&&showMoveOption
          ? "Extend the end date to include the last moved programme day or session."
          : showMoveOption
            ? "This range excludes saved programme days or sessions. Select Move programme days and sessions or adjust the date range."
            : "This range excludes saved programme days or sessions. Include the existing schedule in the date range."}
      </p>}
      <label className="full">About the programme
        <textarea maxLength={4000} rows={3} value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/>
        {showMoveOption&&form.description&&<small>Review any dates mentioned here before saving.</small>}
      </label>
    </div>
    <label className="event-checkbox"><input type="checkbox" checked={form.countdown} onChange={e=>setForm({...form,countdown:e.target.checked})}/>Show dashboard countdown</label>
    <label className="event-checkbox"><input type="checkbox" checked={form.publicRegistration} onChange={e=>setForm({...form,publicRegistration:e.target.checked})}/>Enable public registration during the registration window</label>
    {error&&<p className="event-error" role="alert">{error}</p>}
    <button className="solid-button" disabled={busy||scheduleOutside}>{busy?"Saving…":form.status==="PUBLISHED"?"Save & publish":form.status==="DRAFT"?"Save draft":"Save event"}</button>
  </form>;
}
function Setup({kind,data,onSaved}:{kind:"sessions"|"groups"|"duplicate";data:Workspace;onSaved:(id?:number)=>Promise<void>}){const[form,setForm]=useState({name:"",startsAt:data.event.startDate+"T09:00",endsAt:data.event.startDate+"T12:00",minAge:"3",maxAge:"5",userId:"",duty:"TEACHER",startDate:""});const[busy,setBusy]=useState(false);const[error,setError]=useState("");async function save(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{const b=await request(`/${data.event.id}/${kind}`,"POST",{...form,userId:Number(form.userId),minAge:Number(form.minAge),maxAge:Number(form.maxAge)});await onSaved(kind==="duplicate"?Number(b.id):undefined);}catch(e){setError(e instanceof Error?e.message:"Could not save.");}finally{setBusy(false);}}return <form className="event-form" onSubmit={save}><div className="event-form-grid">{<label className="full">{kind==="duplicate"?"New event name":"Name"}<input required value={form.name} maxLength={120} onChange={e=>setForm({...form,name:e.target.value})}/></label>}{kind==="sessions"&&(["startsAt","endsAt"]as const).map(key=><label key={key}>{key==="startsAt"?"Starts (Lagos time)":"Ends (Lagos time)"}<input required type="datetime-local" value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}{kind==="groups"&&(["minAge","maxAge"]as const).map(key=><label key={key}>{key==="minAge"?"Minimum age":"Maximum age"}<input type="number" min={0} max={19} required value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})}/></label>)}{kind==="duplicate"&&<><label>New start date<input required type="date" value={form.startDate} onChange={e=>setForm({...form,startDate:e.target.value})}/></label><p className="full">Copies sessions and groups only. Registrations, attendance and volunteers are not copied.</p></>}</div>{error&&<p className="event-error" role="alert">{error}</p>}<button className="solid-button" disabled={busy}>{busy?"Saving…":"Save"}</button></form>;}
function Pickup({child,busy,onSave}:{child:Child;busy:boolean;onSave:(code:string,collector:string)=>void}){const[code,setCode]=useState("");const[verified,setVerified]=useState(false);return <form className="event-form" onSubmit={e=>{e.preventDefault();onSave(code,child.guardianName||"");}}><h3>{child.name}</h3><p>Registered guardian: <b>{child.guardianName}</b></p><p>Contact: {child.guardianPhone} · Emergency: {child.emergencyPhone}</p><label>Guardian’s pickup code<input autoComplete="off" required value={code} maxLength={12} onChange={e=>setCode(e.target.value.toUpperCase())}/></label><label className="event-checkbox"><input type="checkbox" required checked={verified} onChange={e=>setVerified(e.target.checked)}/>I verified the registered guardian’s identity in person.</label><p>For a different collector, contact the event lead. Do not release the child through this form.</p><button className="solid-button" disabled={busy||!verified}>{busy?"Recording…":"Confirm safe pickup"}</button></form>;}
const emptyRegistration=():Registration=>({guardianName:"",guardianPhone:"",emergencyPhone:"",homeCampus:"",children:[{name:"",dateOfBirth:"",careNotes:"",selected:true}],sessionIds:[]});
export function EventRegistrationForm({sessions,startDate,eventId,campuses=[],onSubmit}:{sessions:EventSession[];startDate:string;eventId?:number;campuses?:Campus[];onSubmit:(r:Registration)=>Promise<void>}){
 const[mode,setMode]=useState<"NEW"|"RETURNING">("NEW");const[phone,setPhone]=useState("");const[form,setForm]=useState<Registration>(emptyRegistration);const[busy,setBusy]=useState(false);const[error,setError]=useState("");const[loaded,setLoaded]=useState(false);
 async function find(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{const b=await request(`/${eventId}/family?phone=${encodeURIComponent(phone)}`);setForm({...b,children:b.children.map((c:Guest)=>({...c,selected:false,careNotes:c.careNotes||""})),sessionIds:[]});setLoaded(true);}catch(e){setError(e instanceof Error?e.message:"Family not found.");}finally{setBusy(false);}}
 const selected=form.children.filter(c=>c.selected);const eligible=selected.length>0&&selected.every(c=>registrationEligibility(c.dateOfBirth,startDate)==="ELIGIBLE"&&c.dateOfBirth<=campusToday());
 async function save(e:FormEvent){e.preventDefault();if(!eligible||!form.sessionIds.length)return;setBusy(true);setError("");try{await onSubmit({...form,children:selected});}catch(e){setError(e instanceof Error?e.message:"Registration could not be saved.");}finally{setBusy(false);}}
 function choose(next:"NEW"|"RETURNING"){setMode(next);setLoaded(false);setError("");setForm(emptyRegistration());}
 function childEdit(index:number,patch:Partial<Guest>){setForm({...form,children:form.children.map((x,i)=>i===index?{...x,...patch}:x)});}
 return <div>{eventId&&<div className="event-mode-choices"><button aria-pressed={mode==="RETURNING"} onClick={()=>choose("RETURNING")}><FiSearch/><b>Returning family</b><small>Load saved campus details</small></button><button aria-pressed={mode==="NEW"} onClick={()=>choose("NEW")}><FiPlus/><b>New event registration</b><small>Visitors and new families</small></button></div>}{mode==="RETURNING"&&!loaded?<form className="event-form" onSubmit={find}><label>Registered guardian phone<input required type="tel" value={phone} onChange={e=>setPhone(e.target.value)}/></label><button className="solid-button" disabled={busy}>{busy?"Finding…":"Find family"}</button></form>:<form className="event-form" onSubmit={save}><p>Registration reserves programme sessions; check-in happens separately on the day. Children remain linked to their home campus.</p><div className="event-form-grid">{(["guardianName","guardianPhone","emergencyPhone","homeCampus"]as const).map((key,i)=><label key={key}>{["Parent / guardian name","Parent phone","Emergency contact phone","Home campus"][i]}{key==="homeCampus"?<AppSelect required value={String(form.homeCampusId||"")} onChange={e=>setForm({...form,homeCampusId:Number(e.target.value),homeCampus:campuses.find(c=>String(c.id)===e.target.value)?.name||""})}><option value="">Choose home campus</option>{campuses.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</AppSelect>:<input required readOnly={mode==="RETURNING"&&(key==="guardianName"||key==="guardianPhone")} maxLength={180} type={key.includes("Phone")?"tel":"text"} value={form[key]} onChange={e=>setForm({...form,[key]:e.target.value})} placeholder=""/>}</label>)}</div><h3>{mode==="RETURNING"?"Choose children attending":"Children attending"}</h3>{form.children.map((c,i)=><fieldset className="event-child-form" key={i}><legend>Child {i+1}</legend>{mode==="RETURNING"?<label className="event-checkbox"><input type="checkbox" checked={c.selected} onChange={e=>childEdit(i,{selected:e.target.checked})}/><b>{c.name}</b> · {eventDate(c.dateOfBirth)}</label>:<><div className="event-form-grid"><label>Child’s full name<input required maxLength={180} value={c.name} onChange={e=>childEdit(i,{name:e.target.value})}/></label><label>Date of birth<input required type="date" max={campusToday()} value={c.dateOfBirth} onChange={e=>childEdit(i,{dateOfBirth:e.target.value})}/></label><label className="full">Care information <small>Optional · allergies, medical needs or other instructions</small><textarea maxLength={4000} value={c.careNotes} onChange={e=>childEdit(i,{careNotes:e.target.value})}/></label></div>{form.children.length>1&&<button type="button" className="event-back" onClick={()=>setForm({...form,children:form.children.filter((_,j)=>j!==i)})}>Remove child</button>}</>}{c.selected&&c.dateOfBirth&&registrationEligibility(c.dateOfBirth,startDate)!=="ELIGIBLE"&&<p className="event-error">Children must be at least three years old when the event starts.</p>}</fieldset>)}{mode==="NEW"&&form.children.length<10&&<button className="outline-button" type="button" onClick={()=>setForm({...form,children:[...form.children,{name:"",dateOfBirth:"",careNotes:"",selected:true}]})}><FiPlus/>Add child</button>}<fieldset className="event-session-picker"><legend>Choose sessions for the selected children</legend>{sessions.map(s=><label className="event-checkbox" key={s.id}><input type="checkbox" checked={form.sessionIds.includes(Number(s.id))} onChange={e=>setForm({...form,sessionIds:e.target.checked?[...form.sessionIds,Number(s.id)]:form.sessionIds.filter(id=>id!==Number(s.id))})}/><span><b>{s.name}</b><small>{eventDate(s.startsAt)} · {s.startsAt.slice(11,16)}–{s.endsAt.slice(11,16)}</small></span></label>)}</fieldset><button className="solid-button" disabled={busy||!eligible||!form.sessionIds.length}>{busy?"Saving…":"Complete event registration"}</button></form>}{error&&<p className="event-error" role="alert">{error}</p>}</div>;
}
type PublicRegistrationData={name:string;description:string;startDate:string;endDate:string;registrationOpens:string;registrationCloses:string;open:boolean;teenProgramme?:TeenProgramme|null;sessions:EventSession[];campuses:Campus[]};
export function PublicEventRegistration({eventKey,previewEventId=0}:{eventKey:string;previewEventId?:number}){
 const[data,setData]=useState<PublicRegistrationData|null>(null);const[error,setError]=useState("");const[reference,setReference]=useState("");const preview=previewEventId>0;
 useEffect(()=>{let active=true;setData(null);setError("");setReference("");
  const load=preview?request(`/${previewEventId}`).then((workspace:Workspace)=>{
   if(!workspace.canManage||!workspace.teenProgramme||workspace.event.publicKey!==eventKey)throw Error("This form preview is available only to this event’s Super Admin.");
   return {name:workspace.event.name,description:workspace.event.description||"",startDate:workspace.event.startDate,endDate:workspace.event.endDate,registrationOpens:workspace.event.registrationOpens||"",registrationCloses:workspace.event.registrationCloses||"",open:true,teenProgramme:workspace.teenProgramme,sessions:workspace.sessions,campuses:workspace.campuses};
  }):request(`/${eventKey}`,"GET",undefined,true);
  load.then(b=>{if(active)setData(b);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};
 },[eventKey,previewEventId,preview]);
 async function submit(registration:unknown){if(preview){setReference("PREVIEW");return;}const b=await request(`/${eventKey}`,"POST",registration,true);setReference(b.referenceCode);}
 return <main className="event-public"><header><img src="/brand/tpk-logo.png" alt="TribePetra Kids" width={80} height={80}/><p className="eyebrow">Programme registration</p><h1>{data?.name||"TribePetra Kids Events"}</h1>{data&&<p>{eventDate(data.startDate)} — {eventDate(data.endDate)}</p>}</header>
 {error?<p className="event-error" role="alert">{error}</p>:!data?<p>Loading registration…</p>:reference?<section className="event-panel"><FiCheck/><h2>{preview?"Preview complete":"You’re registered!"}</h2>{preview?<p>This was a preview. No registration or login account was created.</p>:<><p>Keep this reference for the programme team: <b>{reference}</b></p>{data.teenProgramme?<p>Your programme registration has been saved. No login account was created. The team will share programme arrangements with your listed contact.</p>:<p>This is not a pickup code. The team will issue a secure pickup code when checking in your children on arrival.</p>}</>}</section>:<section className="event-panel">
 {preview&&<p className="event-preview-notice" role="status">Super Admin preview · This does not publish the event. Test submissions are not saved.</p>}<h2>{data.teenProgramme?"Register for the Boys Programme":"Register your children"}</h2><p>{data.description}</p>
 {data.open&&data.teenProgramme?<TeenProgrammeForm form={data.teenProgramme} startDate={data.startDate} onSubmit={submit}/>:data.open&&data.sessions.length?<EventRegistrationForm sessions={data.sessions} startDate={data.startDate} campuses={data.campuses} onSubmit={submit}/>:<p>Registration is available from {eventDate(data.registrationOpens)} to {eventDate(data.registrationCloses)}. Contact the event team if you need help.</p>}</section>}</main>;
}

function EventVolunteerRoster({data,onAssign}:{data:Workspace;onAssign:(assignment?:VolunteerAssignment)=>void}){
 const[session,setSession]=useState("");const[search,setSearch]=useState("");
 const assignments=(data.volunteerAssignments||[]).filter(a=>(!session||String(a.sessionId||"EVENT")===session)&&[a.name,a.responsibility,a.groupName].join(" ").toLowerCase().includes(search.toLowerCase()));
 const sections=[...new Set(assignments.map(a=>a.sessionId||0))];
 return <section className="event-panel event-roster"><header><div><p className="eyebrow">Event team · Roles & responsibilities</p><h2>Volunteer roster</h2><p>Assign responsibilities for the whole event or individual sessions. Your Sunday roster stays unchanged.</p></div>{data.canManage&&<button className="solid-button" onClick={()=>onAssign()}><FiPlus/>Assign responsibility</button>}</header><div className="event-roster-summary"><span><FiUsers/><b>{data.volunteers.length}</b> volunteers assigned</span><span><FiCalendar/><b>{data.volunteerAssignments?.length||0}</b> responsibilities</span></div><div className="event-roster-grid">{data.volunteers.filter(v=>!data.volunteerAssignments.some(a=>Number(a.userId)===Number(v.userId))).map(v=><article key={v.userId}><TeacherAttribution name={v.name} staffId={v.userId} photo={v.profileImageUrl}/><div className="event-role"><b>{v.duty.replaceAll("_"," ")}</b><span>Whole event · no specific responsibility yet</span></div></article>)}</div><div className="event-toolbar"><Search value={search} set={setSearch} placeholder="Search teacher or responsibility…"/><AppSelect aria-label="Filter volunteer sessions" value={session} onChange={e=>setSession(e.target.value)}><option value="">All event sessions</option><option value="EVENT">Whole event</option>{data.sessions.map(s=><option key={s.id} value={s.id}>{eventDate(s.startsAt)} · {s.name}</option>)}</AppSelect></div>{sections.map(id=>{const rows=assignments.filter(a=>Number(a.sessionId||0)===Number(id));const date=data.sessions.find(s=>Number(s.id)===Number(id));return <section className="event-roster-session" key={id}><header><FiCalendar/><div><h3>{date?date.name:"Whole event"}</h3><p>{date?`${eventDate(date.startsAt)} · ${date.startsAt.slice(11,16)}–${date.endsAt.slice(11,16)}`:`${eventDate(data.event.startDate)} — ${eventDate(data.event.endDate)}`}</p></div><RecordBadge tone="neutral">{new Set(rows.map(r=>Number(r.userId))).size} teachers assigned</RecordBadge></header><div className="event-roster-grid">{rows.map(a=><article key={a.id}><TeacherAttribution name={a.name} staffId={a.userId} photo={a.profileImageUrl}/><div className="event-role"><b>{a.responsibility}</b>{a.groupName&&<span>{a.groupName}</span>}</div>{data.canManage&&<button className="outline-button" onClick={()=>onAssign(a)}><FiEdit2/>Edit responsibility</button>}</article>)}</div></section>;})}{!assignments.length&&<div className="event-empty"><FiUsers/><h3>{search||session?"No matching responsibilities":"Build your event team"}</h3><p>Assign teachers to sessions and groups, just as you do for Sunday services.</p>{data.canManage&&<button className="outline-button" onClick={()=>onAssign()}><FiPlus/>Assign responsibility</button>}</div>}</section>;
}
function VolunteerEditor({data,assignment,onSaved}:{data:Workspace;assignment:VolunteerAssignment|null;onSaved:()=>Promise<void>}){
 const[form,setForm]=useState({userId:String(assignment?.userId||""),sessionId:String(assignment?.sessionId||""),groupId:String(assignment?.groupId||""),responsibility:assignment?.responsibility||"Class Teacher",duty:data.volunteers.find(v=>Number(v.userId)===Number(assignment?.userId))?.duty||"TEACHER"});
 const[busy,setBusy]=useState(false);const[error,setError]=useState("");
 async function save(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await request(`/${data.event.id}/volunteers`,"POST",{...form,userId:Number(form.userId),sessionId:Number(form.sessionId)||null,groupId:Number(form.groupId)||null,assignmentId:assignment?.id||0});await onSaved();}catch(e){setError(e instanceof Error?e.message:"Could not save responsibility.");}finally{setBusy(false);}}
 const person=data.staff.find(s=>String(s.id)===form.userId);
 return <form className="event-form" onSubmit={save}><p>Give a teacher their role, programme session and group. You can assign the same teacher more than one responsibility.</p><div className="event-form-grid"><label className="full">Teacher<AppSelect required value={form.userId} onChange={e=>setForm({...form,userId:e.target.value,duty:data.volunteers.find(v=>String(v.userId)===e.target.value)?.duty||"TEACHER"})}><option value="">Choose teacher</option>{data.staff.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</AppSelect></label>{person&&<div className="event-selected-teacher full"><TeacherAttribution staffId={person.id} name={person.name}/></div>}<label>Session<AppSelect value={form.sessionId} onChange={e=>setForm({...form,sessionId:e.target.value})}><option value="">Whole event</option>{data.sessions.map(s=><option key={s.id} value={s.id}>{eventDate(s.startsAt)} · {s.name}</option>)}</AppSelect></label><label>Group<AppSelect value={form.groupId} onChange={e=>setForm({...form,groupId:e.target.value})}><option value="">All groups / not applicable</option>{data.groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</AppSelect></label><label className="full">Role / responsibility<input list="event-responsibilities" required maxLength={120} value={form.responsibility} onChange={e=>setForm({...form,responsibility:e.target.value})}/><datalist id="event-responsibilities">{[...new Set([...(data.responsibilities||[]),"Pickup","Games / Activities","Welfare","Media"])].map(r=><option key={r} value={r}/>)}</datalist><small>Choose a Sunday role or enter a responsibility for this event.</small></label><label className="full">Event access<AppSelect value={form.duty} onChange={e=>setForm({...form,duty:e.target.value})}><option value="TEACHER">Teacher · programme and roster</option><option value="LEAD">Event lead · check-in and pickup</option><option value="CHECK_IN">Check-in operator</option><option value="PICKUP">Pickup operator</option></AppSelect><small>Applies to this teacher across the event. Only leads and assigned operators can access guardian and care details.</small></label></div>{error&&<p className="event-error" role="alert">{error}</p>}<button className="solid-button" disabled={busy||!form.userId||!form.responsibility.trim()}>{busy?"Saving…":assignment?"Save responsibility":"Assign responsibility"}</button></form>;
}
