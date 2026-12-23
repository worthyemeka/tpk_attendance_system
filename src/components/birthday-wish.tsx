"use client";
import { useEffect, useRef, useState } from "react";
import { apiBase, authHeaders, readTeacherSession } from "@/lib/session";

export function BirthdayWish(){
  const dialog = useRef<HTMLDialogElement>(null);
  const [name,setName] = useState("");
  useEffect(()=>{
    const person=readTeacherSession();
    if(!person) return;
    const date=new Intl.DateTimeFormat("sv-SE",{timeZone:"Africa/Lagos"}).format(new Date());
    const key=`tpk-birthday-${person.staffUserId}`;
    try { if(localStorage.getItem(key)===date) return; } catch {}
    const controller=new AbortController();
    fetch(`${apiBase}/api/v1/me/profile`,{headers:authHeaders(person),signal:controller.signal,cache:"no-store"})
      .then(response=>response.ok?response.json():null)
      .then(result=>{
        if(controller.signal.aborted || result?.data?.birthDate?.slice(5,10)!==date.slice(5) || !dialog.current) return;
        setName([person.title,person.firstName].filter(Boolean).join(" "));
        dialog.current.showModal();
        try { localStorage.setItem(key,date); } catch {}
      }).catch(()=>{});
    return ()=>controller.abort();
  },[]);
  return <dialog className="birthday-wish" ref={dialog} aria-labelledby="birthday-title">
    <svg aria-hidden="true" viewBox="0 0 360 150" fill="none">
      <circle cx="180" cy="118" r="94" fill="#ffefba"/>
      <g strokeWidth="6" strokeLinecap="round">
        <path stroke="#ff7554" d="M50 76l9 8M280 34l-5 11M232 73l5-7M100 111l-8 6"/>
        <path stroke="#6350ae" d="M81 35q-9 9 3 12t2 14M300 105q14-15 17-4M201 29l7-8"/>
        <path stroke="#26a38f" d="M40 113l-5 8M298 66l10 3M115 24l6 12"/>
      </g>
      <g stroke="#26214b" strokeWidth="3" strokeLinejoin="round">
        <path fill="#ffbd37" d="M181 13q-23 25-1 29 20-5 1-29Z"/>
        <path fill="#b7a3fc" d="M174 47h12v38h-12z"/>
        <rect fill="#ff9176" x="128" y="75" width="104" height="60" rx="10"/>
        <path fill="#fff" d="M128 97q-2 23 17 11l8-9q4-4 8 4 8 24 21 2 8-20 15 1 8 16 16-3 4-11 10-1 13 12 11-12 0-17-17-17h-75q-17 0-14 24Z"/>
        <path d="M111 135h138l-11 9H122Z" fill="#82d9bf"/>
      </g>
      <path fill="#ffca40" d="m250 87 6 13 12 4-12 5-6 13-5-13-13-5 13-4ZM111 46l5 11 11 4-11 4-5 11-4-11-11-4 11-4Z"/>
    </svg>
    <h2 id="birthday-title">Happy birthday,<br/>{name}!</h2>
    <p>May God renew your strength, fill your home with laughter and surprise you with the same joy you bring to our children.</p>
    <strong>With love from your TPK family</strong>
    <button type="button" onClick={()=>dialog.current?.close()}>Thank you!</button>
  </dialog>;
}
