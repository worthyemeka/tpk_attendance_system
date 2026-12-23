"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { apiBase, authHeaders, readTeacherSession } from "@/lib/session";
import { AdminTopbar } from "./admin-topbar";
import { FriendshipWelcome } from "./friendship-welcome";
import { Sidebar } from "./sidebar";

const groups = {
  Sunday: {"check-in":"Check-In", "pick-up":"Pick-Up", classrooms:"Classrooms"},
  People: {children:"Children", guardians:"Guardians", families:"Families", team:"Team", relations:"Follow-up"},
  Ministry: {friendship:"Friendship Sunday", events:"Events & Conferences", "teacher-check-in":"Teacher Check-In", roster:"Team & Roster", classes:"Classes & Curriculum", reports:"Reports"},
  Discussions: {"discussions/classrooms":"Classrooms", "discussions/assembly":"Assembly", "discussions/head-of-service":"Head of Service", "discussions/attendance":"Door & Attendance"},
};
const known = Object.values(groups).flatMap(group => Object.keys(group));
const Visibility = createContext<{
  hidden:string[];
  busy:string;
  error:string;
  ready:boolean;
  update:(module?:string, visible?:boolean)=>void;
} | null>(null);

export function ModuleSettings() {
  const state = useContext(Visibility);
  if (!state) return null;
  const {hidden, busy, error, ready, update} = state;
  return <section className="module-settings">
    <h2>Module visibility</h2>
    <p>Choose which pages appear for staff at this campus. Hiding a page keeps its records, permissions and scheduled tasks intact.</p>
    {error && <p role="alert">{error} <button onClick={()=>update()}>Retry</button></p>}
    <div>{Object.entries(groups).map(([group, modules])=><section key={group}>
      <h3>{group}</h3>
      {Object.entries(modules).map(([key, name])=>{
        const visible = !hidden.includes(key);
        return <button type="button" role="switch" key={key} aria-checked={visible} aria-label={group+" · "+name}
          disabled={!!busy || !ready} onClick={()=>update(key,!visible)}>
          {name}<small>{busy===key ? "Saving…" : !ready ? "—" : visible ? "Shown" : "Hidden"}</small><i/>
        </button>;
      })}
    </section>)}</div>
  </section>;
}

export function StaffWorkspace({children}:{children:ReactNode}) {
  const pathname = usePathname();
  const [hidden,setHidden] = useState<string[]>(["friendship"]);
  const [busy,setBusy] = useState("");
  const [error,setError] = useState("");
  const [loaded,setLoaded] = useState(false);
  const [ready,setReady] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const update = useCallback(async (module?:string,visible?:boolean)=>{
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const timer = setTimeout(()=>controller.abort(),8000);
    if(module) setBusy(module);
    try {
      const res = await fetch(apiBase+"/api/v1/system/modules",{
        headers:{...authHeaders(),"Content-Type":"application/json"},cache:"no-store",signal:controller.signal,
        method:module?"PATCH":"GET", body:module?JSON.stringify({module,visible}):undefined
      });
      const result = await res.json();
      if(!res.ok || !result.success || !Array.isArray(result.data?.hidden)) throw new Error();
      if(pending.current!==controller) return;
      setHidden(result.data.hidden.filter((key:string)=>known.includes(key)));
      setReady(true);
      setError("");
    } catch {
      if(pending.current===controller) setError(module?"Couldn’t confirm the change. Refresh the settings.":"Couldn’t load module settings.");
    } finally {
      clearTimeout(timer);
      if(pending.current===controller) {
        pending.current=null;
        setLoaded(true);
        setBusy("");
      }
    }
  },[]);
  useEffect(()=>{
    const refresh = ()=>{if(!document.hidden) void update();};
    void update();
    window.addEventListener("focus",refresh);
    const timer = setInterval(refresh,60000);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);pending.current?.abort();pending.current=null;};
  },[update]);
  if(!loaded) return <main className="route-loading" aria-label="Loading workspace"/>;
  const blocked=hidden.some(key=>pathname==="/account/"+key || pathname.startsWith("/account/"+key+"/"));
  return <Visibility.Provider value={{hidden, busy, error, ready, update}}>
    <Sidebar hidden={hidden}/>
    {!hidden.includes("friendship") && <FriendshipWelcome/>}
    <main className="content">
      {/* Omit shortcuts to hidden pages, including links with filters or nested routes. */}
      {hidden.length>0 && <style>{hidden.map(key=>'main.content a:is([href="/account/'+key+'"],[href^="/account/'+key+'/"],[href^="/account/'+key+'?"],[href^="/account/'+key+'#"]){display:none!important}').join("\n")}</style>}
      {!pathname.startsWith("/account/global") && <AdminTopbar/>}
      {blocked ? <section className="module-settings"><h1>This page is hidden at your campus</h1>
        <Link href="/account/overview">Back to overview</Link>
        {readTeacherSession()?.accessLevel==="TPK_SUPER_ADMIN" && <Link href="/account/settings">Manage modules</Link>}
      </section> : children}
    </main>
  </Visibility.Provider>;
}
