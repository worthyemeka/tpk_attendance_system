"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FiArrowLeft, FiChevronRight, FiSearch } from "react-icons/fi";
import { RoleBadge } from "@/components/role-badge";
import { AppSelect } from "@/components/app-dropdown";
import { TitleFlower } from "@/components/person-record";
import { teacherCampuses, teacherCampusName } from "@/lib/teacher-campuses";
import { apiBase, authHeaders, mediaUrl, openCampus, readTeacherSession, type TeacherSession } from "@/lib/session";
import "../workspace.css";

type Member = {id:number;name:string;title?:string;badge:TeacherSession["badge"];globalAdmin?:boolean;
  profileImageUrl?:string;onboardingStatus:string;probationWeek?:number;probationTargetWeeks?:number;accountActive?:boolean};
type Row = {code:string;id:number;name:string;photo?:string;badge:Member["badge"];role:string;probation:boolean;week:string};

export default function Teachers(){
  const [list,setList]=useState<Row[]|null>(null);
  const [campus,setCampus]=useState("");
  const [status,setStatus]=useState("");
  const [query,setQuery]=useState("");
  const [error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const user=readTeacherSession();
    if(!user?.globalAdmin || user.accessLevel!=="TPK_SUPER_ADMIN"){setError("Global Admin access required.");return;}
    const controller=new AbortController();
    setError("");
    // Use each campus's existing authorised directory without switching the active workspace.
    Promise.all(Object.keys(teacherCampuses).map(async code=>{
      const response=await fetch(apiBase+"/api/v1/team",{headers:authHeaders({...user,campusCode:code}),signal:controller.signal,cache:"no-store"});
      const result=await response.json();
      if(!response.ok || !result.success || !result.data?.permissions?.isSuperAdmin || !Array.isArray(result.data.members)) throw Error();
      return (result.data.members as Member[]).filter(m=>m.accountActive!==false).map(m=>({
        code,id:Number(m.id),name:[m.badge==="minister"?"Min.":m.title,m.name.replace(/^(Auntie|Uncle|Min\.?)\s+/i,"")].filter(Boolean).join(" "),
        photo:mediaUrl(m.profileImageUrl),badge:m.badge,role:m.globalAdmin?"Global Admin":m.badge==="admin"?"Super Admin":"Teacher",
        probation:m.onboardingStatus==="PROBATION",week:m.probationWeek?"Week "+m.probationWeek+" of "+(m.probationTargetWeeks||4):""
      }));
    })).then(groups=>{
      const rows=groups.flat();
      if(new Set(rows.map(row=>row.id)).size!==rows.length) throw Error();
      if(!controller.signal.aborted)setList(rows.sort((a,b)=>a.name.replace(/^\S+ /,"").localeCompare(b.name.replace(/^\S+ /,""))));
    }).catch(()=>{if(!controller.signal.aborted)setError("Couldn’t load all campuses. Please try again.");});
    return ()=>controller.abort();
  },[retry]);
  const matches=(list||[]).filter(row=>(!campus||campus===row.code)&&row.name.toLowerCase().includes(query.trim().toLowerCase()));
  const shown=matches.filter(row=>!status || row.probation===(status==="probation"));
  const probation=matches.filter(r=>r.probation).length;
  return <section className="gw gw-teachers">
    <Link className="gw-back" href="/account/global"><FiArrowLeft/>Global overview</Link>
    <h1>All teachers <TitleFlower colour="#b8a5ff"/></h1>
    <p>Open a teacher’s profile to work in their campus.</p>
    {error?<div role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Retry</button></div>:!list?<p role="status">Loading teachers…</p>:<>
      <div className="gw-filters">
        <label><FiSearch/><input type="search" placeholder="Search teachers" aria-label="Search teachers" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <AppSelect aria-label="Filter teachers by campus" value={campus} onChange={e=>setCampus(e.target.value)}>
          <option value="">All campuses</option>
          {Object.entries(teacherCampuses).map(([code,name])=><option key={code} value={code}>{name}</option>)}
        </AppSelect>
      </div>
      <div className="gw-choices" role="group" aria-label="Onboarding status">
        {([["","All",matches.length],["onboarded","Onboarded",matches.length-probation],["probation","Probation",probation]] as const).map(([key,label,n])=>
          <button key={key} aria-pressed={status===key} onClick={()=>setStatus(key)}>{label}<b>{n}</b></button>)}
      </div>
      <div className="gw-list">
        <span className="gw-count" role="status">{shown.length} {shown.length===1?"teacher":"teachers"}</span>
        {shown.map(row=><button className="gw-row" key={row.id} onClick={()=>openCampus(row.code,row.id)}>
          <span className="gw-id"><span>{row.name.split(" ").slice(-2).map(n=>n[0]).join("")}{row.photo&&<img src={row.photo} alt="" onError={e=>e.currentTarget.hidden=true}/>}</span>
          <span><b>{row.name}<RoleBadge person={row}/></b><small>{row.role}</small></span></span>
          <span className="gw-campus">{teacherCampusName(row.code)}</span>
          <span className={row.probation?"gw-prob":"gw-done"}>{row.probation?"Probation":"Onboarded"}{row.probation&&row.week?" · "+row.week:""}</span>
          <FiChevronRight/>
        </button>)}
        {!shown.length&&<div className="gw-empty">No teachers match these filters. <button onClick={()=>{setCampus("");setQuery("");setStatus("")}}>Clear filters</button></div>}
      </div>
    </>}
  </section>;
}
