"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FiArrowLeft, FiCalendar, FiChevronRight, FiShield, FiMail, FiPhone, FiSearch, FiUsers, FiX } from "react-icons/fi";
import { FaWhatsapp } from "react-icons/fa";
import { apiBase, authHeaders, mediaUrl, readTeacherSession } from "@/lib/session";
import { useProfileDialog } from "./use-profile-dialog";
import "./dashboard-quick-views.css";

export function QuickDialog({ title, close, children, wide = false, heading }: { heading?: React.ReactNode; title: string; close: () => void; children: React.ReactNode; wide?: boolean }) {
  useProfileDialog(close, ".dashboard-quick-dialog");
  return createPortal(<div className="dashboard-quick-backdrop" onMouseDown={close}>
    <section role="dialog" aria-modal="true" aria-label={title} className={`dashboard-quick-dialog${wide ? " dashboard-quick-dialog--wide" : ""}`} onMouseDown={event => event.stopPropagation()}>
      <header>{heading ?? <div><small>TRIBEPETRA KIDS</small><h2>{title}</h2></div>}<button type="button" aria-label={`Close ${title}`} onClick={close}><FiX /></button></header>
      {children}
    </section>
  </div>, document.body);
}

type FoundChild = { id: number; firstName: string; lastName: string; className?: string; age?: number; guardianNames?: string; guardianPhones?: string; authorisedPickupNames?: string };
function ChildIdentity({child}:{child:FoundChild}) {
  const name = [child.firstName,child.lastName].filter(Boolean).join(" ");
  const initials = name.split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
  return <span className="match-identity">
    <span className="match-initials" aria-hidden>{initials}</span>
    <span className="match-copy"><b>{name}</b>
      <span>{child.className || "Class not assigned"}{child.age != null && ` · Age ${child.age}`}</span>
    </span>
  </span>;
}

function ChildDetails({child, showContacts}:{child:FoundChild;showContacts:boolean}) {
  const phones = child.guardianPhones?.split("·").map(value=>value.trim()).filter(value=>value && value!=="—");
  const pickup = child.authorisedPickupNames;
  return <div className="match-details">
    <ChildIdentity child={child}/>
    <section>
      <span className="match-symbol"><FiUsers aria-hidden/></span>
      <div><h3>Parent or guardian</h3>
        <p>{child.guardianNames && child.guardianNames!=="—" ? child.guardianNames : "No guardian recorded"}</p>
        {showContacts && (phones?.length ? phones.map(phone=>
          <a key={phone} href={`tel:${phone.replace(/[^+\d]/g,"")}`} aria-label={`Call ${phone}`}>
            <FiPhone aria-hidden/> {phone}
          </a>) : <span>No phone number recorded</span>)}
      </div>
    </section>
    {showContacts && <section>
      <span className="match-symbol"><FiShield aria-hidden/></span>
      <div><h3>Authorised pickup</h3>
        {!pickup || pickup==="—" ? <span>Confirm with the guardian at pickup.</span> :
          pickup==="No additional authorised pickup" ? <span>No additional pickup person listed.</span> : <p>{pickup}</p>}
      </div>
    </section>}
  </div>;
}

export function FindChildDialog({ close }: { close: () => void }) {
  const session = useMemo(readTeacherSession, []);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const lastMatch = useRef<number|null>(null);
  const showContacts = !!session && session.accessLevel !== "TPK_ADMIN";
  const searchLabel = showContacts ? "Child, guardian or phone number" : "Child or guardian name";
  const [items, setItems] = useState<FoundChild[]>([]);
  const [selected, setSelected] = useState<FoundChild | null>(null);
  useEffect(()=>{
    if (selected) back.current?.focus({preventScroll:true});
    else if (lastMatch.current!==null) {
      document.getElementById(`child-match-${lastMatch.current}`)?.focus();
      lastMatch.current=null;
    } else input.current?.focus();
  },[selected]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setItems([]); setError(""); setLoading(Boolean(query.trim()));
    if (!query.trim() || !session) { setLoading(false); return; }
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`${apiBase}/api/v1/children?search=${encodeURIComponent(query.trim())}&limit=30`, { headers: authHeaders(session), cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error?.message || "We couldn’t search the child records. Please try again.");
        if (!controller.signal.aborted) setItems(Array.isArray(result.data) ? result.data.map((child:FoundChild & {name?:string;homeCampus?:string;guardianName?:string})=>child.name?{...child,firstName:child.name,lastName:"",className:child.homeCampus,guardianNames:child.guardianName}:child) : []);
      } catch (reason) { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Search unavailable."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, 180);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [query, session]);
  const heading = selected ?
    <button type="button" className="match-back" ref={back} onClick={()=>setSelected(null)}>
      <FiArrowLeft aria-hidden/> Back to results
    </button> : <h2>Find a child</h2>;
  return <QuickDialog title="Find a child" close={close} heading={heading}>
    <div className="child-finder">
      {selected ? <ChildDetails child={selected} showContacts={showContacts}/> : <>
        <div className="finder-bar">
          <div>
            <FiSearch aria-hidden/>
            <input ref={input} aria-label={`Search ${searchLabel.toLowerCase()}`} autoComplete="off"
              placeholder={showContacts ? "Child, guardian or phone" : "Child or guardian"} value={query} onChange={event => setQuery(event.target.value)}/>
            {query && <button type="button" aria-label="Clear search" onClick={()=>{setQuery("");input.current?.focus();}}><FiX/></button>}
          </div>
        </div>
        <div className="finder-list" aria-live="polite" aria-busy={loading}>
          {error ? <p role="alert" className="quick-error">{error}</p> :
            loading ? <p>Looking for matches…</p> :
            !query.trim() ? <p>Start typing to find a child in your campus directory.</p> :
            !items.length ? <p>No matches. Check the spelling or try another name.</p> :
            <>
              <p>{items.length === 30 ? "First 30 matches · refine your search for more" : `${items.length} child${items.length === 1 ? "" : "ren"} found`}</p>
              {items.map(child => <button type="button" key={child.id} id={`child-match-${child.id}`}
                onClick={()=>{lastMatch.current=child.id;setSelected(child);}}>
                <ChildIdentity child={child}/>
                <span className="match-guardian"><FiUsers aria-hidden/>{child.guardianNames && child.guardianNames!=="—" ? child.guardianNames : "No guardian recorded"}</span>
                <FiChevronRight aria-hidden/>
              </button>)}
            </>}
        </div>
      </>}
    </div>
  </QuickDialog>;
}

export type TeacherQuickTarget = { userId: number; name: string; image?: string | null; date?: string; roles?: string[] };
type Contact = { id: number; name: string; email?: string; whatsappNumber?: string; mobileNumber?: string; emergencyContact?: string; emergencyPhone?: string };
type SundayContact = Omit<Contact, "id" | "name"> & { userId: number; assignmentDate: string; dutyName: string; className?: string; serviceName?: string };
export function TeacherQuickView({ teacher, close }: { teacher: TeacherQuickTarget; close: () => void }) {
  const session = useMemo(readTeacherSession, []);
  const [contact, setContact] = useState<Contact | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sundayRoles, setSundayRoles] = useState<string[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    if (!session) { setLoading(false); setError("Please sign in to view teacher contact details."); return; }
    setContact(null); setSundayRoles([]); setLoading(true); setError("");
    const month = teacher.date?.slice(0, 7) || new Date().toISOString().slice(0, 7);
    // Use the existing Sunday roster contact data. The general team directory
    // deliberately omits email addresses for non-admin viewers.
    fetch(`${apiBase}/api/v1/roster/management?month=${Number(month.slice(5, 7))}&year=${month.slice(0, 4)}`, { headers: authHeaders(session), signal: controller.signal, cache: "no-store" })
      .then(async response => { const result = await response.json(); if (!response.ok || !result.success) throw new Error(result.error?.message || "Teacher contact details are unavailable."); return result.data as { teachers: Contact[]; assignments: SundayContact[] }; })
      .then(roster => {
        if (controller.signal.aborted) return;
        const member = roster.teachers.find(item => Number(item.id) === Number(teacher.userId));
        const duties = roster.assignments.filter(item => Number(item.userId) === Number(teacher.userId) && item.assignmentDate === teacher.date);
        if (!member && !duties.length) throw new Error("This teacher is not available in the selected Sunday’s roster.");
        setContact({ ...member, ...duties[0], id: teacher.userId, name: teacher.name });
        setSundayRoles(duties.map(item => [item.dutyName, item.className].filter(Boolean).join(" · ")));
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Contact details unavailable."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [session, teacher.userId, teacher.date, teacher.name]);
  const phone = contact?.mobileNumber || contact?.whatsappNumber;
  const whatsapp = contact?.whatsappNumber || contact?.mobileNumber;
  const whatsappDigits = whatsapp?.replace(/\D/g, "").replace(/^0(?=\d{10}$)/, "234");
  const roles = sundayRoles.length ? sundayRoles : teacher.roles || [];
  const date = teacher.date ? new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${teacher.date}T12:00:00Z`)) : "Selected Sunday";
  return <QuickDialog title="Teacher contact" close={close}><div className="contact-person">{teacher.image ? <img src={mediaUrl(teacher.image)} alt="" /> : <i><FiUsers /></i>}<div><h3>{teacher.name}</h3><p>TribePetra Kids</p></div></div>
    <div className="contact-date"><small><FiCalendar />{date}</small><div className="quick-role-list">{loading ? <span>Loading duties…</span> : roles.length ? [...new Set(roles)].map(role => <b key={role}>{role}</b>) : <span>No role recorded for this Sunday</span>}</div></div>
    <div className="contact-ways" aria-busy={loading}>
      {loading ? <p>Loading contact details…</p> : <>
        {phone&&<a href={`tel:${phone.replace(/[^+\d]/g,"")}`}><FiPhone/> Call <span>{phone}</span></a>}
        {whatsappDigits&&<a href={`https://wa.me/${whatsappDigits}`} target="_blank" rel="noreferrer"><FaWhatsapp/> WhatsApp <span>{whatsapp}</span></a>}
        {contact?.email&&<a href={`mailto:${contact.email}`}><FiMail/> Email <span>{contact.email}</span></a>}
        {!phone&&!contact?.email&&!error&&<p>No contact details available.</p>}
        {(contact?.emergencyContact||contact?.emergencyPhone)&&<section>
          <small>Emergency contact</small><b>{contact.emergencyContact}</b>
          {contact.emergencyPhone&&<a href={`tel:${contact.emergencyPhone.replace(/[^+\d]/g,"")}`}>{contact.emergencyPhone}</a>}
        </section>}
      </>}
    </div>{error && <p className="quick-error" role="alert">{error}</p>}
  </QuickDialog>;
}
