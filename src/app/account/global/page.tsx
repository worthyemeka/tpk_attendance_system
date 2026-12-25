"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FiArrowRight, FiBookOpen, FiHome, FiUsers, FiSmile, FiGlobe, FiShield } from "react-icons/fi";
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
    <div className="gw-links"><h2>Campuses</h2><div className="gw-actions"><Link href="/account/global/teachers">View all teachers <FiArrowRight/></Link><Link href="/account/global/admin-control"><FiShield/>Admin Control</Link></div></div>
    <div className="gw-grid">{campuses.map(c=>
      <article key={c.code}>
        <div className="gw-place"><h3>{teacherCampusName(c.code)}</h3></div>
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
