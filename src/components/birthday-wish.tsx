"use client";
import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { FiDownload } from "react-icons/fi";
import { birthdayImage, cake, prayer, signature } from "@/lib/birthday-image";
import { apiBase, authHeaders, readTeacherSession } from "@/lib/session";

function lagosDate(){
  return new Intl.DateTimeFormat("sv-SE",{timeZone:"Africa/Lagos"}).format(new Date());
}

export function BirthdayDownload({name, birthDate}:{name:string;birthDate?:string}){
  const [url,setUrl]=useState("");
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  const available=Boolean(name) && (!birthDate || birthDate.slice(5,10)===lagosDate().slice(5));
  useEffect(()=>{
    if(!available) return;
    let cancelled=false;
    let link="";
    setFailed(false);
    setUrl("");
    birthdayImage(name).then(blob=>{
      if(cancelled) return;
      link=URL.createObjectURL(blob);
      setUrl(link);
    }).catch(()=>{if(!cancelled) setFailed(true);});
    return ()=>{
      cancelled=true;
      if(link) URL.revokeObjectURL(link);
    };
  },[name,available,attempt]);
  if(!available) return null;
  if(failed) return <button type="button" className="birthday-download" onClick={()=>setAttempt(n=>n+1)}>Try download again</button>;
  return <a className="birthday-download" href={url||undefined} aria-disabled={!url} download="TPK-birthday.png">
    <FiDownload aria-hidden/>{!url?"Preparing image…":birthDate?"Download birthday image":"Download image"}
  </a>;
}

export function BirthdayWish(){
  const dialog = useRef<HTMLDialogElement>(null);
  const [name,setName] = useState("");
  useEffect(()=>{
    const person=readTeacherSession();
    if(!person) return;
    const date=lagosDate();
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
    <Image alt="" src={cake} width={360} height={150} unoptimized/>
    <h2 id="birthday-title">Happy birthday,<br/>{name}!</h2>
    <p>{prayer}</p>
    <strong>{signature}</strong>
    <BirthdayDownload name={name}/>
    <button type="button" onClick={()=>dialog.current?.close()}>Thank you!</button>
  </dialog>;
}
