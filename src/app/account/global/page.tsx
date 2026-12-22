"use client";

import { useEffect, useState } from "react";
import { FiArrowRight, FiBookOpen, FiHome, FiUsers, FiSmile, FiGlobe } from "react-icons/fi";
import { TitleFlower } from "@/components/person-record";
import { RoleBadge } from "@/components/role-badge";
import { apiBase, authHeaders, mediaUrl, openCampus, readTeacherSession, type TeacherSession } from "@/lib/session";
import { teacherCampusName } from "@/lib/teacher-campuses";
import "./workspace.css";

type Lead = { id:number; name:string; title?:string; globalAdmin:boolean; badge:TeacherSession["badge"]; photo?:string };
type Campus = { code:string; children:number; families:number; teachers:number; classrooms:number; admins:Lead[] };
const metrics = [
  ["children","Children",FiSmile],["families","Families",FiHome],["teachers","Teachers",FiUsers],["classrooms","Classrooms",FiBookOpen],
] as const;

function Landmark({lekki}:{lekki:boolean}) {
  return <svg className="gw-art" viewBox="0 0 190 76" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <circle cx={lekki?136:60} cy={28} r={16} fill="#ffcd42" stroke="none"/>
    {lekki ? <>
      <path d="M0 57H190M70 56L84 4L87 56M75 56L84 19M38 57L83 10L153 57M51 57L81 23L131 57M61 57L79 34L111 57M25 57L83 6L172 57M14 64H57M75 65H124M140 68H180M40 71H88M29 57V62M145 57V64"/>
    </> : <>
      <path d="M4 63H183M14 62Q25 48 43 48Q57 34 72 37Q98 1 129 30Q138 39 151 42L179 63Z" fill="#b3ddcf"/>
      <path d="M55 62Q67 40 91 39Q114 16 139 49Q150 50 159 62M95 62Q108 44 123 53M26 32H43M150 19H171"/>
    </>}
  </svg>;
}

export default function GlobalOverview(){
  const [campuses,setCampuses]=useState<Campus[]>([]);
  const [error,setError]=useState("");
  const [user,setUser]=useState<TeacherSession|null>(null);
  useEffect(()=>{
    const session=readTeacherSession();
    if(!session?.globalAdmin){setError("This overview is available to Global Admins.");return;}
    setUser(session);
    const controller=new AbortController();
    fetch(apiBase+"/api/v1/global/overview",{headers:authHeaders(session),cache:"no-store",signal:controller.signal})
      .then(async res=>{
        const payload=await res.json();
        if(!res.ok || !Array.isArray(payload.data?.campuses)) throw Error();
        setCampuses(payload.data.campuses);
      }).catch(()=>{if(!controller.signal.aborted)setError("Couldn’t load the campus overview. Please refresh the page.");});
    return ()=>controller.abort();
  },[]);
  if(error)return <p role="alert">{error}</p>;
  if(!user || !campuses.length)return <p role="status">Loading campuses…</p>;
  return <section className="gw">
    <div className="gw-top"><span><FiGlobe/>Global Workspace</span><b>{user.title} {user.firstName} {user.lastName}<RoleBadge person={user}/></b></div>
    <h1>Global overview <TitleFlower colour="#ffca40"/></h1>
    <p>Children, families and teachers across {campuses.length===2?"both":campuses.length} campuses.</p>
    <div className="gw-totals">{metrics.map(([key,label,Icon])=>
      <div key={key}><Icon/><strong>{campuses.reduce((sum,c)=>sum+c[key],0).toLocaleString()}</strong><span>{label}</span></div>)}
    </div>
    <h2>Campuses</h2>
    <div className="gw-grid">{campuses.map(c=>
      <article key={c.code}>
        <div className="gw-place"><h3>{teacherCampusName(c.code)}</h3><Landmark lekki={c.code==="PETRA-LEKKI"}/></div>
        <dl>{metrics.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{c[key]}</dd></div>)}</dl>
        <h4>Campus leadership</h4>
        {c.admins.map(person=><div className="gw-lead" key={person.id}>
          <span>{person.name.split(" ").map(n=>n[0]).slice(0,2).join("")}
            {person.photo && <img src={mediaUrl(person.photo)} alt="" onError={e=>e.currentTarget.hidden=true}/>}</span>
          <div><b>{person.title ? person.title+" " : ""}{person.name}<RoleBadge person={person}/></b><small>{person.globalAdmin ? "Global Admin":"Super Admin"}</small></div>
        </div>)}
        {!c.admins.length && <p>No admins assigned</p>}
        <footer><button onClick={()=>openCampus(c.code)}>Open {teacherCampusName(c.code)} <FiArrowRight/></button></footer>
      </article>)}</div>
  </section>;
}
