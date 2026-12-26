"use client";

import {AdminInvite} from "@/components/admin-invite";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FiArrowLeft, FiCheck, FiGlobe, FiLock, FiSearch, FiShield, FiUsers } from "react-icons/fi";
import { AppSelect } from "@/components/app-dropdown";
import { DataTable } from "@/components/data-table";
import { RecordBadge } from "@/components/record-badge";
import { TitleFlower } from "@/components/person-record";
import { teacherCampuses, teacherCampusName } from "@/lib/teacher-campuses";
import { apiBase, authHeaders, mediaUrl, readTeacherSession, type TeacherSession } from "@/lib/session";
import "./global-admin-control.css";

type CampusAccess = "TPK_ADMIN" | "TPK_FOLLOW_UP_ADMIN" | "TPK_SUPER_ADMIN";
type Member = {
  id:number;name:string;email:string;campusId:number;campusCode:string;campusName:string;accessLevel:CampusAccess;
  accountStatus:string;teamStatus:string;active:boolean;globalAdmin:boolean;minister:boolean;canManage:boolean;profileImageUrl?:string|null;
};
type Campus = {id:number;name:string;code:string};
type Payload = {items:Member[];campuses:Campus[]};
type Draft = {accessLevel:CampusAccess;globalAdmin:boolean};
const roleName=(level:CampusAccess)=>level==="TPK_SUPER_ADMIN"?"Campus Super Admin":level==="TPK_FOLLOW_UP_ADMIN"?"Follow-Up Lead":"Teacher";
const initials=(name:string)=>name.split(/\s+/).filter(Boolean).slice(-2).map(part=>part[0]).join("").toUpperCase()||"TP";

export function GlobalAdminControl(){
  const [session,setSession]=useState<TeacherSession|null>(null);
  const [data,setData]=useState<Payload|null>(null);
  const [campus,setCampus]=useState("");
  const [scope,setScope]=useState<"ALL"|"GLOBAL">("ALL");
  const [query,setQuery]=useState("");
  const [drafts,setDrafts]=useState<Record<number,Draft>>({});
  const [saving,setSaving]=useState(0);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [reload,setReload]=useState(0);

  useEffect(()=>setSession(readTeacherSession()),[]);
  const load=useCallback(async()=>{
    if(!session)return;
    setError("");
    try{
      const suffix=campus?`?campus=${encodeURIComponent(campus)}`:"";
      const response=await fetch(`${apiBase}/api/v1/global/admin-control${suffix}`,{headers:authHeaders(session),cache:"no-store"});
      const body=await response.json();
      if(!response.ok||!body.success)throw new Error(body.error?.message||"Admin access could not be loaded.");
      const payload=body.data as Payload;
      setData(payload);
      setDrafts(Object.fromEntries(payload.items.map(member=>[member.id,{accessLevel:member.accessLevel,globalAdmin:member.globalAdmin}])));
    }catch(reason){setError(reason instanceof Error?reason.message:"Admin access could not be loaded.");}
  },[session,campus]);
  useEffect(()=>{void load();},[load,reload]);
  const rows=useMemo(()=>{
    const needle=query.trim().toLocaleLowerCase();
    return (data?.items||[]).filter(member=>(scope==="ALL"||member.globalAdmin)&&(!needle||`${member.name} ${member.email} ${member.campusName}`.toLocaleLowerCase().includes(needle)));
  },[data,query,scope]);
  const globalCount=rows.filter(member=>member.globalAdmin).length;
  const campusSuperCount=rows.filter(member=>member.accessLevel==="TPK_SUPER_ADMIN").length;
  async function save(member:Member){
    if(!session||!member.canManage||member.id===session.staffUserId)return;
    const draft=drafts[member.id]||{accessLevel:member.accessLevel,globalAdmin:member.globalAdmin};
    setSaving(member.id);setError("");setNotice("");
    try{
      const response=await fetch(`${apiBase}/api/v1/global/admin-control/${member.id}`,{method:"PATCH",headers:{...authHeaders(session),"Content-Type":"application/json"},body:JSON.stringify(draft)});
      const body=await response.json();
      if(!response.ok||!body.success)throw new Error(body.error?.message||"Access could not be saved.");
      setNotice(`${member.name}’s access was updated.`);
      await load();
    }catch(reason){setError(reason instanceof Error?reason.message:"Access could not be saved.");}
    finally{setSaving(0);}
  }
  if(!session)return <main className="global-admin-control gw" aria-busy="true"><p>Loading Admin Control…</p></main>;
  if(!session.globalAdmin||session.accessLevel!=="TPK_SUPER_ADMIN")return <main className="global-admin-control gw"><p className="eyebrow">Global Workspace</p><h1>Admin Control</h1><p>Global Admin access is required to manage campus roles.</p></main>;

  return <main className="global-admin-control gw">
    <Link className="gw-back" href="/account/global"><FiArrowLeft/>Global overview</Link>
    <header className="gac-heading"><div><p className="eyebrow"><FiGlobe/> Global Workspace</p><h1>Admin Control <TitleFlower colour="#ffca40"/></h1><p>Manage campus Super Admins and people with Global Workspace access.</p></div><span className="gac-secure"><FiLock/> Global Admin only</span></header>
    <AdminInvite/>
    <div className="gac-summary">
      <article><i><FiGlobe/></i><strong>{globalCount}</strong><b>Global Super Admins</b><small>{campus?teacherCampusName(campus):"Across the selected campuses"}</small></article>
      <article><i><FiShield/></i><strong>{campusSuperCount}</strong><b>Campus Super Admins</b><small>Includes Global Super Admins</small></article>
      <article><i><FiUsers/></i><strong>{rows.length}</strong><b>Team accounts</b><small>Active and former campus members</small></article>
    </div>
    {error&&<p className="gac-message error" role="alert">{error}</p>}{notice&&<p className="gac-message success" role="status">{notice}</p>}
    <section className="gac-panel">
      <header><div><h2>People and access</h2><p>Global Admins receive a campus Super Admin role and access to the global workspace.</p></div><button type="button" className="gac-refresh" onClick={()=>setReload(value=>value+1)}>Refresh</button></header>
      <div className="gac-filters">
        <label className="gac-search"><FiSearch/><input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search people or email" aria-label="Search people or email"/></label>
        <AppSelect aria-label="Filter by campus" value={campus} onChange={event=>setCampus(event.target.value)}><option value="">All campuses</option>{Object.entries(teacherCampuses).map(([code,name])=><option key={code} value={code}>{name}</option>)}</AppSelect>
      </div>
      <nav className="gac-tabs" aria-label="Access filter"><button type="button" aria-pressed={scope==="ALL"} onClick={()=>setScope("ALL")}>All team <span>{(data?.items||[]).length}</span></button><button type="button" aria-pressed={scope==="GLOBAL"} onClick={()=>setScope("GLOBAL")}>Global Super Admins <span>{(data?.items||[]).filter(member=>member.globalAdmin).length}</span></button></nav>
      {!data&&!error?<p className="gac-loading" role="status">Loading team access…</p>:<>
        <div className="gac-count" role="status">{rows.length} {rows.length===1?"person":"people"}{campus?` · ${teacherCampusName(campus)}`:""}</div>
        <div className="gac-table-wrap"><DataTable layout="stack" aria-label="Campus admin access" className="gac-table">
          <thead><tr><th>Team member</th><th>Campus</th><th>Campus role</th><th>Global access</th><th>Account</th><th>Save</th></tr></thead>
          <tbody>{rows.map(member=>{
            const draft=drafts[member.id]||{accessLevel:member.accessLevel,globalAdmin:member.globalAdmin};
            const dirty=draft.accessLevel!==member.accessLevel||draft.globalAdmin!==member.globalAdmin;
            const self=member.id===session.staffUserId;
            return <tr key={member.id}>
              <td data-label="Team member"><div className="gac-person"><span className="gac-avatar">{member.profileImageUrl&&<img src={mediaUrl(member.profileImageUrl)} alt="" onError={event=>event.currentTarget.hidden=true}/>}<span>{initials(member.name)}</span></span><div><b>{member.minister?`Min. ${member.name.replace(/^Min\.\s*/i,"")}`:member.name}</b><small>{member.email}</small>{self&&<em>Your account</em>}</div></div></td>
              <td data-label="Campus"><span className="gac-campus">{teacherCampusName(member.campusCode)}</span></td>
              <td data-label="Campus role"><AppSelect aria-label={`Campus role for ${member.name}`} disabled={!member.canManage||self||draft.globalAdmin} value={draft.accessLevel} onChange={event=>setDrafts(current=>({...current,[member.id]:{...draft,accessLevel:event.target.value as CampusAccess}}))}><option value="TPK_ADMIN">Teacher</option><option value="TPK_FOLLOW_UP_ADMIN">Follow-Up Lead</option><option value="TPK_SUPER_ADMIN">Super Admin</option></AppSelect></td>
              <td data-label="Global access"><label className={`gac-global-toggle${draft.globalAdmin?" on":""}`}><input type="checkbox" checked={draft.globalAdmin} disabled={!member.canManage||self} onChange={event=>setDrafts(current=>({...current,[member.id]:{accessLevel:event.target.checked?"TPK_SUPER_ADMIN":draft.accessLevel,globalAdmin:event.target.checked}}))}/><span><b>{draft.globalAdmin?"Global Super Admin":"Campus only"}</b><small>{draft.globalAdmin?"Can open both campus workspaces":"No global workspace access"}</small></span></label></td>
              <td data-label="Account"><RecordBadge tone={member.canManage?"green":"neutral"}>{member.canManage?"Active":member.accountStatus==="PENDING"?"Pending":"Inactive"}</RecordBadge></td>
              <td data-label="Save"><div className="gac-save-cell">{self?<span className="gac-self-note">Use another Global Admin</span>:<button type="button" className="gac-save" disabled={!dirty||!member.canManage||saving===member.id} onClick={()=>void save(member)}>{saving===member.id?"Saving…":<><FiCheck/> Save access</>}</button>}{!member.canManage&&!self&&<small>Only active, verified members can receive access.</small>}</div></td>
            </tr>;
          })}</tbody>
        </DataTable></div>
        {!rows.length&&<div className="gac-empty"><i><FiUsers/></i><h3>No team members match these filters</h3><p>Change the campus, access filter or search.</p></div>}
      </>}
    </section>
  </main>;
}
