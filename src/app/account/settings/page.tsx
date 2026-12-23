"use client";

import { TeacherPassword } from "@/components/teacher-password";
import { ModuleSettings } from "@/components/module-visibility";
import { teacherCampusName } from "@/lib/teacher-campuses";
import { RoleBadge } from "@/components/role-badge";
import { TitleFlower } from "@/components/person-record";
import "./settings.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { FiLock, FiCalendar, FiUserPlus, FiCheckCircle, FiChevronRight, FiLogOut, FiSettings, FiBell, FiSliders, FiGrid, FiUser, FiUsers } from "react-icons/fi";
import { apiBase, authHeaders, clearTeacherSession, readTeacherSession, type TeacherSession } from "@/lib/session";
import { AppearancePreference } from "@/components/dashboard-appearance";
import { NotificationSettings } from "@/components/notification-settings";

type SystemStatus = { connected: boolean; checkedAt: string; campus?: { name?: string }; serviceSession?: { id: number; name: string; serviceDate: string } | null; accessLevel: string; teamStatus: string };

export default function SettingsPage() {
  const router = useRouter();
  const [session, setSession] = useState<TeacherSession | null>(null);
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const current = readTeacherSession();
    if (!current) { router.replace("/teacher/login"); return; }
    setSession(current);
    fetch(`${apiBase}/api/v1/system/status`, { headers: authHeaders(current) })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error?.message || "The live data connection is unavailable.");
        setStatus(result.data);
      })
      .catch((reason) => setError(reason instanceof Error ? reason.message : "The live data connection is unavailable."));
  }, [router]);

  const signOut = async () => { if (session) await fetch(`${apiBase}/api/teachers/logout`, { method: "POST", headers: authHeaders(session) }).catch(() => undefined); clearTeacherSession(); router.replace("/teacher/login"); };
  const superAdmin = session?.accessLevel === "TPK_SUPER_ADMIN";

  const [active, setActive] = useState("General");
  const options = [
    {name:"General", Icon:FiSettings}, {name:"Passwords",Icon:FiLock}, {name:"Notifications",Icon:FiBell},
    ...(superAdmin ? [{name:"Page visibility",Icon:FiGrid}] : []), {name:"Appearance",Icon:FiSliders}
  ];
  const links = [
    {title:"My profile",detail:"Personal details, photo and account access",Icon:FiUser,path:"profile",color:"#eae2ff"},
    ...(superAdmin ? [
      {title:"Sunday schedule",detail:"Themes, service times and number of services",Icon:FiCalendar,path:"settings/sunday-schedule",color:"#ffedb3"},
      {title:"Team access",detail:"Teacher profiles, roles and onboarding",Icon:FiUsers,path:"team",color:"#d9f3ec"},
      {title:"Child registration",detail:"Add children without checking them in",Icon:FiUserPlus,path:"children/register",color:"#ffded0"}
    ] : []),
    {title:"Sunday overview",detail:"Service activity, check-in and pickup",Icon:FiGrid,path:"overview",color:"#dfeeff"}
  ];
  return <section className="prefs">
    <header><h1>Settings <TitleFlower colour="#ffca40"/></h1>
      {session && <span className={status?.connected?"connected":""} role="status">
      {status?.connected&&<FiCheckCircle/>}{teacherCampusName(session.campusCode)} · {status?.connected?"Connected":error||status?"Offline":"Connecting…"}</span>}
    </header>
    {error && <p role="alert">{error}</p>}
    <div className="prefs-layout">
      <div className="prefs-index">
        {session&&<div className="prefs-person">
          <b>{session.title} {session.firstName} {session.lastName}<RoleBadge person={session}/></b>
          <small>{session.globalAdmin?"Global Admin":superAdmin?"Super Admin":session.role} · {session.teamStatus==="PROBATION"?"On probation":session.teamStatus==="INACTIVE"?"Inactive":"Active"}</small>
        </div>}
        <nav aria-label="Settings">{options.map(({name,Icon})=>
          <button key={name} onClick={()=>setActive(name)} aria-pressed={name===active}><Icon/>{name}</button>)}</nav>
      </div>
      <div className="prefs-body">
        <section hidden={active!=="General"}>
          <h2>{superAdmin?"Profile & campus":"My account"}</h2>
          {status?.serviceSession&&<p>{status.serviceSession.name} · {status.serviceSession.serviceDate}</p>}
          {links.map(({title,detail,Icon,path,color})=><Link key={path} href={"/account/"+path} className="prefs-row">
            <span style={{background:color}}><Icon/></span><div><b>{title}</b><small>{detail}</small></div><FiChevronRight/>
          </Link>)}
          <button className="prefs-exit" onClick={signOut}><FiLogOut/>Sign out of this device</button>
        </section>
        {active==="Passwords"&&<div className="keys-panel">
          <TeacherPassword mode="change-password"/>
          {superAdmin&&<TeacherPassword mode="issue-reset"/>}
        </div>}
        <div hidden={active!=="Notifications"}><NotificationSettings/></div>
        {superAdmin&&<div hidden={active!=="Page visibility"}><ModuleSettings/></div>}
        <div hidden={active!=="Appearance"}><AppearancePreference/></div>
      </div>
    </div>
  </section>;
}
