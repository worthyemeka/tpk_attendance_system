"use client";

import { PersonRecord } from "./person-record";
import { RecordCard } from "./record-card";
import { DataTable } from "./data-table";
import Link from "next/link";
import { FiCalendar, FiChevronDown, FiChevronRight, FiPhone, FiUser } from "react-icons/fi";
import "./children-records.css";
import { ClassBadge, GenderBadge } from "./record-badge";

export type ChildRecord = {
  id: number;
  firstName: string;
  lastName: string;
  age?: number;
  gender?: string;
  className?: string;
  guardianId?: number;
  guardianName?: string;
  guardianPhone?: string;
  lastAttended?: string;
  name?: string;
  homeCampus?: string;
};
type Props = { rows: ChildRecord[]; onOpen: (id: number) => void; restricted?:boolean };
const nameOf = (child: ChildRecord) => child.name||`${child.firstName} ${child.lastName}`.trim();
const ageOf = (child: ChildRecord) => child.age == null ? "Age not recorded" : child.age === 0 ? "Under 1 year" : `${child.age} ${child.age === 1 ? "year" : "years"} old`;
const lastSeen = (child: ChildRecord) => {
  if (!child.lastAttended) return "No attendance yet";
  const value = new Date(`${child.lastAttended.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(value.getTime()) ? "Date not recorded" : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(value);
};

function ChildAvatar({ child }: { child: ChildRecord }) {
  const initials = [child.firstName, child.lastName].map(name => name[0]).join("").toUpperCase();
  return <span className="record-child-avatar" aria-hidden="true">{initials}</span>;
}

function ChildName({ child, onOpen, restricted=false }: { child: ChildRecord; onOpen: Props["onOpen"]; restricted?:boolean }) {
  return <button type="button" className="record-child-name" onClick={() => onOpen(child.id)} aria-label={`View ${nameOf(child)}’s profile`}>
    <ChildAvatar child={child} />
    <span className="record-child-title"><strong>{nameOf(child)}</strong>{!restricted&&<small>{ageOf(child)}</small>}</span>
  </button>;
}

function GuardianContact({ child,restricted=false }: { child: ChildRecord;restricted?:boolean }) {
  if(restricted)return <div className="record-guardian-contact"><span>{child.guardianName||"Guardian not recorded"}</span></div>;
  return <div className="record-guardian-contact">
    {child.guardianId && child.guardianName ? <Link href={`/account/guardians?guardianId=${child.guardianId}`} onClick={(event) => event.stopPropagation()}>{child.guardianName}</Link> : <span className={child.guardianName ? "" : "record-muted"}>{child.guardianName || "Guardian not recorded"}</span>}
    <small><FiPhone aria-hidden="true" />{child.guardianPhone || "Phone not provided"}</small>
  </div>;
}

function childDetails(child: ChildRecord) {
  const gender = child.gender?.toUpperCase();
  return [child.className || "No class assigned", ageOf(child),
    gender === "FEMALE" ? "Female" : gender === "MALE" ? "Male" : null].filter(Boolean).join(" · ");
}

export function ChildrenGrid({ rows, onOpen, restricted = false }: Props) {
  return <div className="children-records-grid">
    {rows.map(child => <RecordCard className="child-directory-card" key={child.id}
      heading={<button type="button" className="child-profile-heading record-profile-action"
        data-theme-control="surface" onClick={() => onOpen(child.id)}
        aria-label={`View ${nameOf(child)}’s profile`}>
        <ChildAvatar child={child} />
        <span className="child-profile-title">
          <strong>{nameOf(child)}</strong>
          {!restricted && <span>{childDetails(child)}</span>}
        </span>
        <FiChevronRight aria-hidden="true" />
      </button>}>
      <div className="child-contact">
        <FiUser aria-hidden="true" />
        <span>Guardian</span>
        {child.guardianId && child.guardianName && !restricted
          ? <Link href={`/account/guardians?guardianId=${child.guardianId}`}>{child.guardianName}</Link>
          : <strong>{child.guardianName || "Not recorded"}</strong>}
      </div>
      {!restricted && child.guardianPhone && <div className="child-contact">
        <FiPhone aria-hidden="true" /><span>Phone</span>
        <a href={`tel:${child.guardianPhone.replace(/[^+0-9]/g, "")}`}>{child.guardianPhone}</a>
      </div>}
      {!restricted && <div className="child-contact">
        <FiCalendar aria-hidden="true" /><span>Last visit</span>
        <span>{child.lastAttended ? lastSeen(child) : "No visits yet"}</span>
      </div>}
    </RecordCard>)}
  </div>;
}

export function ChildrenList({ rows, onOpen, sort, order, onSort, rowOffset = 0,restricted=false }: Props & { rowOffset?: number; sort: string; order: string; onSort: (field: string) => void }) {
  const heading = (label: string, field: string) => <th scope="col" aria-sort={sort === field ? order === "asc" ? "ascending" : "descending" : "none"}><button type="button" className={`record-sort ${sort === field ? "active" : ""}`} onClick={() => onSort(field)}>{label}<FiChevronDown className={sort === field && order === "desc" ? "descending" : ""} aria-hidden="true" /></button></th>;
  return <div className={`children-records-list ${restricted?"children-records-safe":""}`}><DataTable layout="stack" numbered actions aria-label="Children directory"
    compact={rows.length ? <div className="person-list">{rows.map(child=>
      <PersonRecord key={child.id} name={nameOf(child)} onOpen={()=>onOpen(child.id)}
        avatar={<i>{(child.firstName[0]||"")+(child.lastName[0]||"")}</i>}
        detail={restricted?undefined:[ageOf(child),child.className,child.gender].filter(Boolean).join(" · ")}>
        <span className="person-fact">{child.guardianName||"Guardian not recorded"}</span>
        {!restricted && <span className="person-fact">{child.guardianPhone && <><FiPhone/>{child.guardianPhone}</>}<span>Last visit · {lastSeen(child)}</span></span>}
      </PersonRecord>)}</div> : undefined}><caption className="record-sr-only">{restricted?"Children and their parent or guardian names":"Children, their class, guardian contact and last attendance"}</caption><thead><tr><th scope="col">S/N</th>{heading("Child", "name")}{restricted?<th scope="col">Parent or guardian</th>:<>{heading("Class", "class")}{heading("Age", "age")}{heading("Gender", "gender")}{heading("Parent or guardian", "guardian")}{heading("Last attended", "lastAttended")}</>}<th scope="col"><span className="record-sr-only">Profile</span></th></tr></thead><tbody>
    {rows.map((child, index) => <tr key={child.id}>
      <td className="record-list-serial" data-label="S/N">{rowOffset + index + 1}</td>
      <td className="record-list-child"><ChildName child={child} onOpen={onOpen} restricted={restricted}/></td>
      {restricted?<td className="record-list-guardian" data-label="Parent or guardian"><GuardianContact child={child} restricted/></td>:<><td className="record-list-class" data-label="Class"><ClassBadge name={child.className} /></td>
      <td className="record-list-age" data-label="Age">{child.age == null ? "Not recorded" : child.age === 0 ? "Under 1" : child.age}</td>
      <td className="record-list-gender" data-label="Gender"><GenderBadge gender={child.gender} /></td>
      <td className="record-list-guardian" data-label="Parent or guardian"><GuardianContact child={child} /></td>
      <td className="record-list-attendance" data-label="Last attended">{lastSeen(child)}</td></>}
      <td className="record-list-action"><button type="button" className="record-profile-action" onClick={() => onOpen(child.id)} aria-label={`Open ${nameOf(child)}’s profile`}>View <FiChevronRight aria-hidden="true" /></button></td>
    </tr>)}
  </tbody></DataTable></div>;
}
