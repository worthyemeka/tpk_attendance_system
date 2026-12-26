"use client";
import {useRef,useState} from "react";
import {apiBase,authHeaders,isSuperAdmin,readTeacherSession} from "@/lib/session";
import type {Entry} from "@/lib/directory-file";
import {FiUploadCloud} from "react-icons/fi";

export default function DirectoryImport({kind}:{kind:"child"|"guardian"}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [rows,setRows]=useState<Entry[]>([]);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [done,setDone]=useState(false);
 const session=readTeacherSession();
 if(!session||!isSuperAdmin(session))return null;
 async function load(file:File){
   setRows([]);setMessage("");setBusy(true);
   try{setRows(await (await import("@/lib/directory-file")).readDirectory(file,kind))}
   catch(e){setMessage(e instanceof Error?e.message:"Unable to read this file.")}
   finally{setBusy(false)}
 }
 async function save(){
   setBusy(true);setMessage("");
   try{
     const res=await fetch(apiBase+"/api/v1/directory/import",{method:"POST",headers:{...authHeaders(session),"Content-Type":"application/json"},body:JSON.stringify({rows})});
     const payload=await res.json();
     if(!res.ok||!payload.success)throw Error(payload.error?.message||"Could not import this file.");
     const r=payload.data;
     setMessage(r.created+" children and "+r.guardians+" guardians added. "+r.skipped.length+" skipped."+(r.review.length?" Conflicting contacts left out on rows "+r.review.join(", ")+".":""));
     setDone(true);
   }catch(e){setMessage(e instanceof Error?e.message:"Check the directory before retrying.")}
   finally{setBusy(false)}
 }
 return <div className="bulk">
 <button onClick={()=>dialog.current?.showModal()}><FiUploadCloud/> Import {kind==="child"?"children":"guardians"}</button>
 <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{if(done)location.reload()}} aria-label="Directory import">
 <h2>Import to {session.campusCode==="PETRA-MABUSHI"?"TPK Abuja":session.campusCode==="PETRA-LEKKI"?"TPK Lekki":session.campusCode}</h2>
 {!done&&<><p>Choose a CSV, Excel file, text PDF or Word table. Use the first sheet with {kind==="child"?"Child’s Full Name, Date of Birth, Parent/Guardian":"Guardian Name"}, Phone and Email headings.</p>
 <input type="file" disabled={busy} accept=".csv,.xls,.xlsx,.docx,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=""}}/>
 {rows.length>0&&<p>Check all {rows.length} rows. Matching contacts link families. Missing details can be edited later. Use YYYY-MM-DD for class assignment. Confirm pickup permissions separately.</p>}</>}
 <p role="status">{busy?"Working…":message}</p>
 {rows.length>0&&<section>{rows.map((r,i)=><article key={i}><strong>{i+1}. {r.child||r.guardian}</strong><span>{[r.guardian,r.phone,r.second,r.email,r.dob,r.gender,r.relationship,r.needs,r.notes].filter(Boolean).join(" · ")||"Details missing"}</span>
 {!done&&<button disabled={busy} onClick={()=>setRows(rows.filter((_,j)=>j!==i))}>Remove</button>}</article>)}</section>}
 <footer><button disabled={busy} onClick={()=>dialog.current?.close()}>{done?"Refresh directory":"Cancel"}</button>
 {!done&&rows.length>0&&<button disabled={busy} onClick={save}>Import {rows.length} rows</button>}</footer>
 </dialog>
 <style jsx>{`
 .bulk{margin:12px 0;color:#241f49}
 button{display:inline-flex;gap:8px;align-items:center;border:1px solid #dcd9ec;background:white;color:#29234e;padding:11px 16px;border-radius:12px;font:600 14px var(--font-body);cursor:pointer}
 dialog{margin:auto;border:0;border-radius:22px;padding:22px;width:min(94vw,590px);max-height:90dvh;color:inherit}
 dialog::backdrop{background:#17133480}
 p,span{font:14px/1.5 var(--font-body);color:#595673;margin:10px 0}
 input{max-width:100%}section{max-height:38dvh;overflow:auto}
 article{display:grid;grid-template-columns:1fr auto;align-items:center;padding:12px 0;border-bottom:1px solid #eee;overflow-wrap:anywhere}
 span{grid-column:1;margin:2px 0}article button{grid-column:2;grid-row:1/3;border:none;color:#96392c}
 footer{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}footer button:last-child{background:#251f4b;color:white}
 `}</style></div>
}
