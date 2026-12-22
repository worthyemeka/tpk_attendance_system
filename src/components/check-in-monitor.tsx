"use client";

import { DataTable } from "./data-table";
import { AppSelect } from "@/components/app-dropdown";
import "./check-in-qr.css";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { FiCheck, FiChevronDown, FiCopy, FiExternalLink, FiGrid, FiPhone, FiSearch, FiX } from "react-icons/fi";
import { FaWhatsapp } from "react-icons/fa";
import { apiBase, authHeaders, readTeacherSession } from "@/lib/session";

type Row = { id: number; name: string; group: string; gender: string; guardian: string; phone: string; service: string; time: string; visit: string; weeks: string[]; last: string; missed: number };
const groups = ["All Classes", "TribePetra Teens", "Tribe A", "Tribe B", "Tribe C", "Tribe D"];
const rows: Row[] = [
  { id: 1, name: "David Adebayo", group: "Tribe A", gender: "Male", guardian: "Grace Adebayo", phone: "0803••••567", service: "Second Service", time: "8:42 AM", visit: "Returning", weeks: ["Present", "Present", "Absent", "Present"], last: "20 Sep 2026", missed: 1 },
  { id: 2, name: "Joshua Adebayo", group: "Tribe B", gender: "Male", guardian: "Grace Adebayo", phone: "0803••••567", service: "Second Service", time: "8:39 AM", visit: "First Visit", weeks: ["–", "–", "–", "Present"], last: "27 Sep 2026", missed: 0 },
  { id: 3, name: "Sarah Okafor", group: "Tribe C", gender: "Female", guardian: "Ngozi Okafor", phone: "0805••••901", service: "Second Service", time: "8:35 AM", visit: "Returning", weeks: ["Present", "Absent", "Present", "Present"], last: "27 Sep 2026", missed: 1 },
  { id: 4, name: "Favour Emeka", group: "Tribe A", gender: "Female", guardian: "Chinedu Emeka", phone: "0812••••824", service: "Second Service", time: "8:28 AM", visit: "First Visit", weeks: ["–", "–", "–", "Present"], last: "27 Sep 2026", missed: 0 },
  { id: 5, name: "Daniel Okoye", group: "Tribe B", gender: "Male", guardian: "Miriam Okoye", phone: "0802••••431", service: "Second Service", time: "8:21 AM", visit: "Returning", weeks: ["Present", "Present", "Present", "Present"], last: "27 Sep 2026", missed: 0 },
  { id: 6, name: "John Ade", group: "Unassigned", gender: "Male", guardian: "Ruth Ade", phone: "0810••••230", service: "First Service", time: "10:02 AM", visit: "First Visit", weeks: ["–", "–", "–", "Present"], last: "27 Sep 2026", missed: 0 },
  { id: 7, name: "Mabel James", group: "Tribe A", gender: "Female", guardian: "Tosin James", phone: "0703••••920", service: "First Service", time: "9:51 AM", visit: "Returning", weeks: ["Present", "Absent", "Absent", "Absent"], last: "6 Sep 2026", missed: 3 },
];
const defaultCoordinators = [
  { label: "Uncle Courage", phone: "2349023232606" },
  { label: "Aunty Mafo", phone: "2348098666128" },
];

function Select({ value, setValue, options, label }: { value: string; setValue: (value: string) => void; options: string[]; label: string }) {
  return <label className="monitor-select"><span className="sr-only">{label}</span><AppSelect value={value} onChange={(event) => setValue(event.target.value)}>{options.map((option) => <option key={option}>{option}</option>)}</AppSelect><FiChevronDown /></label>;
}

export function CheckInMonitor() {
  const [tab, setTab] = useState("today");
  const [service, setService] = useState("Second Service · 10:30 AM");
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("All Classes");
  const [gender, setGender] = useState("All Genders");
  const [visit, setVisit] = useState("All Visits");
  const [sort, setSort] = useState("Latest Check-In");
  const [qr, setQr] = useState(false);
  const [noteFor, setNoteFor] = useState<number | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [contacted, setContacted] = useState<number[]>([]);
  const [coordinators, setCoordinators] = useState(defaultCoordinators);
  const [coordinator, setCoordinator] = useState(defaultCoordinators[0].phone);
  const session = readTeacherSession();
  useEffect(() => {
    if (!session) return;
    fetch(`${apiBase}/api/v1/follow-ups/recipients`, { headers: authHeaders(session) })
      .then((response) => response.json())
      .then((body) => {
        const people = Array.isArray(body.data) ? body.data.filter((person: { name?: string; phone?: string }) => person.name && person.phone) : [];
        if (people.length) { setCoordinators(people); setCoordinator(people[0].phone); }
      })
      .catch(() => undefined);
  }, [session?.staffUserId, session?.sessionToken]);
  const selectedService = service.startsWith("First") ? "First Service" : "Second Service";
  const follow = rows.filter((row) => row.missed >= 2 || row.group === "Unassigned");
  const list = useMemo(() => rows.filter((row) => {
    const matchingSearch = `${row.name} ${row.guardian}`.toLowerCase().includes(query.toLowerCase());
    return (tab !== "today" || row.service === selectedService) && (group === "All Classes" || row.group === group) && (gender === "All Genders" || row.gender === gender) && (visit === "All Visits" || row.visit === visit) && matchingSearch;
  }).sort((a, b) => sort === "Name A–Z" ? a.name.localeCompare(b.name) : sort === "Name Z–A" ? b.name.localeCompare(a.name) : sort === "Class" ? a.group.localeCompare(b.group) : sort === "Earliest Check-In" ? a.time.localeCompare(b.time) : sort === "Most Present" ? b.weeks.filter((week) => week === "Present").length - a.weeks.filter((week) => week === "Present").length : sort === "Most Absent" ? b.missed - a.missed : b.time.localeCompare(a.time)), [tab, selectedService, query, group, gender, visit, sort]);

  const submitReason = (row: Row) => {
    const reason = notes[row.id]?.trim();
    if (!reason) return;
    const recipient = coordinators.find((person) => person.phone === coordinator) ?? coordinators[0];
    const message = `TribePetra Kids Mabushi follow-up\n\nChild: ${row.name}\nClass: ${row.group === "Unassigned" ? "Needs assignment" : row.group}\nGuardian: ${row.guardian}\nReason for absence: ${reason}`;
    setContacted((current) => [...new Set([...current, row.id])]);
    setNoteFor(null);
    window.open(`https://wa.me/${recipient.phone}?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
  };

  return <div className="checkin-page">
    <header className="checkin-header"><div><p className="eyebrow">Sunday</p><h1>Check-In</h1><p>Monitor today&apos;s arrivals and attendance across TribePetra Kids.</p></div><div className="checkin-actions"><Select label="Current service" value={service} setValue={setService} options={["First Service · 8:30 AM", "Second Service · 10:30 AM"]} /><span className="open-status"><i />Check-in open</span><button className="solid-button" onClick={() => setQr(true)}><FiGrid />View Check-In QR</button></div></header>
    <section className="checkin-stats"><Stat n="186" t="Checked In" d="This service" /><Stat n="24" t="First Visits" d="New children today" /><Stat n="162" t="Returning" d="Returning children today" /><Stat n="5" t="Classes Active" d="Receiving children" /></section>
    <nav className="checkin-tabs"><button className={tab === "today" ? "active" : ""} onClick={() => setTab("today")}>Today&apos;s Check-Ins</button><button className={tab === "records" ? "active" : ""} onClick={() => setTab("records")}>Attendance Records</button><button className={tab === "follow" ? "active" : ""} onClick={() => setTab("follow")}>Follow-Up <b>{follow.length}</b></button></nav>
    {tab !== "follow" ? <section className="monitor-card"><Title title={tab === "today" ? "Today’s Check-Ins" : "Attendance Records"} sub={tab === "today" ? "Children checked in for the selected service." : "Long-term participation for all registered children."} /><Filters query={query} setQuery={setQuery} group={group} setGroup={setGroup} gender={gender} setGender={setGender} visit={visit} setVisit={setVisit} sort={sort} setSort={setSort} today={tab === "today"} />{tab === "today" ? <Live items={list} /> : <Records items={list} />}{!list.length && <Empty title={tab === "today" ? "No children checked in yet." : "No children match these filters."} text={tab === "today" ? "Today’s arrivals will appear here as parents complete check-in." : "Try changing the class, gender or month."} />}</section> : <section className="monitor-card"><div className="report-ready"><div><span>First Service Attendance Report</span><h2>8 regularly attending children were absent today.</h2><p>TribePetra Teens — 1 · Tribe A — 3 · Tribe B — 2 · Tribe C — 1 · Tribe D — 1</p></div></div><Title title="Follow-Up List" sub="Children who may need a caring check-in." /><div className="table-scroll"><DataTable aria-label="Follow-up list" className="followup-table"><thead><tr><th>Child</th><th>Class</th><th>Last Attended</th><th>Missed</th><th>Guardian</th><th>Phone</th><th>Action</th></tr></thead><tbody>{follow.map((row) => <Fragment key={row.id}><tr><td><b>{row.name}</b></td><td>{row.group === "Unassigned" ? "Needs assignment" : row.group}</td><td>{row.last}</td><td>{row.group === "Unassigned" ? "—" : `${row.missed} Sundays`}</td><td>{row.guardian}</td><td>{row.phone}</td><td><a className="call-link" href={`tel:${row.phone.replace(/•/g, "")}`}><FiPhone />Call</a><button className="text-action" onClick={() => setNoteFor(noteFor === row.id ? null : row.id)}>{contacted.includes(row.id) ? "Edit follow-up" : "Mark followed up"}</button></td></tr>{noteFor === row.id && <tr className="followup-detail"><td colSpan={7}><b>What happened?</b><textarea value={notes[row.id] ?? ""} onChange={(event) => setNotes({ ...notes, [row.id]: event.target.value })} placeholder="e.g. Spoke with mum — family travelled." /><div className="followup-submit"><label>Send update to<AppSelect value={coordinator} onChange={(event) => setCoordinator(event.target.value)}>{coordinators.map((person) => <option key={person.phone} value={person.phone}>{person.label}</option>)}</AppSelect></label><button className="solid-button" disabled={!notes[row.id]?.trim()} onClick={() => submitReason(row)}><FaWhatsapp aria-hidden="true" />Submit reason to WhatsApp</button></div>{contacted.includes(row.id) && <small>Last note: {notes[row.id]}</small>}</td></tr>}</Fragment>)}</tbody></DataTable></div>{!follow.length && <Empty title="Everyone is accounted for." text="No children currently need attendance follow-up." />}</section>}
    {qr && <Qr close={() => setQr(false)} />}
  </div>;
}

function Stat({ n, t, d }: { n: string; t: string; d: string }) { return <article className="checkin-stat"><strong>{n}</strong><div><b>{t}</b><span>{d}</span></div></article>; }
function Title({ title, sub }: { title: string; sub: string }) { return <div className="monitor-title"><div><h2>{title}</h2><p>{sub}</p></div></div>; }
function Filters(props: { query: string; setQuery: (value: string) => void; group: string; setGroup: (value: string) => void; gender: string; setGender: (value: string) => void; visit: string; setVisit: (value: string) => void; sort: string; setSort: (value: string) => void; today: boolean }) { return <div className="monitor-filters"><label className="search-field"><FiSearch /><input value={props.query} onChange={(event) => props.setQuery(event.target.value)} placeholder={props.today ? "Search child or guardian..." : "Search children..."} /></label><Select label="Class" value={props.group} setValue={props.setGroup} options={groups} /><Select label="Gender" value={props.gender} setValue={props.setGender} options={["All Genders", "Male", "Female"]} />{props.today && <Select label="Visit" value={props.visit} setValue={props.setVisit} options={["All Visits", "First Visit", "Returning"]} />}<Select label="Sort" value={props.sort} setValue={props.setSort} options={props.today ? ["Latest Check-In", "Earliest Check-In", "Name A–Z", "Name Z–A", "Class"] : ["Name A–Z", "Name Z–A", "Class", "Most Present", "Most Absent"]} /></div>; }
function Live({ items }: { items: Row[] }) { return <div className="table-scroll"><DataTable aria-label="Live check-ins" className="live-table"><thead><tr><th>Child</th><th>Class</th><th>Gender</th><th>Guardian</th><th>Phone</th><th>Service</th><th>Check-In Time</th><th>Visit</th><th>Status</th></tr></thead><tbody>{items.map((row) => <tr key={row.id}><td><b>{row.name}</b></td><td>{row.group}</td><td>{row.gender}</td><td>{row.guardian}</td><td>{row.phone}</td><td>{row.service}</td><td>{row.time}</td><td><span className={`visit ${row.visit === "First Visit" ? "first" : "returning"}`}>{row.visit}</span></td><td><span className="present">Present</span></td></tr>)}</tbody></DataTable></div>; }
function Records({ items }: { items: Row[] }) { return <div className="attendance-grid-scroll"><DataTable aria-label="Attendance by service" className="attendance-grid"><thead><tr><th>Child</th><th>Class</th>{["6 Sep", "13 Sep", "20 Sep", "27 Sep"].map((date, index) => <th key={date}>Week {index + 1}<small>{date}</small></th>)}</tr></thead><tbody>{items.map((row) => <tr key={row.id}><td><b>{row.name}</b></td><td>{row.group}</td>{row.weeks.map((week, index) => <td key={index}><span className={`attendance-status ${week.toLowerCase()}`}>{week}</span></td>)}</tr>)}</tbody></DataTable></div>; }
function Empty({ title, text }: { title: string; text: string }) { return <div className="monitor-empty"><b>{title}</b><span>{text}</span></div>; }
function Qr({ close }: { close: () => void }) { const [copied, setCopied] = useState(false); const link = typeof window === "undefined" ? "/check-in/parent" : `${window.location.origin}/check-in/parent`; return <div className="modal-backdrop"><div className="qr-modal"><button className="close-modal" onClick={close}><FiX /></button><p className="eyebrow">Parent Check-In</p><h2>Scan to check in</h2><p>Place this QR on the entrance poster. It opens the public, password-free check-in form.</p><img className="qr-image" src="/brand/TribePetra_Kids_CheckIn_QR.png" alt="TribePetra Kids parent check-in QR code"/><code>{link}</code><div className="modal-actions"><button className="quiet-button" onClick={async () => { await navigator.clipboard?.writeText(link); setCopied(true); }}><FiCopy />{copied ? "Link copied" : "Copy link"}</button><Link className="solid-button" href="/check-in/parent"><FiExternalLink />Open parent form</Link></div></div></div>; }
