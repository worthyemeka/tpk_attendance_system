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
 const [confirming,setConfirming]=useState(false);
 const [verified,setVerified]=useState<{incomplete:number[];skipped:number[];review:number[]}|null>(null);
 const names=new Set<string>();
 const summary=rows.reduce((counts,row)=>{
   const name=(row.child||row.guardian||"").trim();
   const contact=(row.phone||row.email||"").trim();
   const key=[name.toLowerCase(),(row.guardian||"").trim().toLowerCase(),contact.toLowerCase()].join("|");
   if(names.has(key)){counts.duplicate++;return counts}
   names.add(key);
   if(!name){counts.missing++;return counts}
   const incomplete=kind==="child"? !row.guardian||!contact||!row.dob : !contact;
   if(incomplete)counts.missing++;else counts.complete++;
   return counts;
 },{complete:0,missing:0,duplicate:0});
 const session=readTeacherSession();
 if(!session||!isSuperAdmin(session))return null;
 async function load(file:File){
   setRows([]);setMessage("");setConfirming(false);setDone(false);setBusy(true);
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
     setDone(true);setConfirming(false);
   }catch(e){setMessage(e instanceof Error?e.message:"Check the directory before retrying.")}
   finally{setBusy(false)}
 }
 async function review(){
   setBusy(true);setMessage("");setVerified(null);
   try{
     const res=await fetch(apiBase+"/api/v1/directory/import/preview",{method:"POST",headers:{...authHeaders(session),"Content-Type":"application/json"},body:JSON.stringify({rows})});
     // Older deployments do not have the preview endpoint yet.
     if(res.status!==404){
       const payload=await res.json();
       if(!res.ok||!payload.success)throw Error(payload.error?.message||"Could not review these records.");
       setVerified(payload.data);
     }
     setConfirming(true);
   }catch(e){setMessage(e instanceof Error?e.message:"Could not review these records.")}
   finally{setBusy(false)}
 }
 const counts=verified?{
   complete:rows.length-verified.incomplete.length-verified.skipped.length-verified.review.length,
   missing:verified.incomplete.length,
   duplicate:verified.skipped.length+verified.review.length
 }:summary;
 return <div className="bulk">
 <button onClick={()=>dialog.current?.showModal()}><FiUploadCloud/> Import {kind==="child"?"children":"guardians"}</button>
 <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault()}} onClose={()=>{if(done)location.reload()}} aria-label="Directory import">
 <h2>Import to {session.campusCode==="PETRA-MABUSHI"?"TPK Abuja":session.campusCode==="PETRA-LEKKI"?"TPK Lekki":session.campusCode}</h2>
 {!done&&<><p>Choose a CSV, Excel file, text PDF or Word table. Use the first sheet with {kind==="child"?"Child’s Full Name, Date of Birth, Parent/Guardian":"Guardian Name"}, Phone and Email headings.</p>
 <input type="file" disabled={busy} accept=".csv,.xls,.xlsx,.docx,.pdf" onChange={e=>{const f=e.target.files?.[0];if(f)void load(f);e.target.value=""}}/>
 {rows.length>0&&<p>Check all {rows.length} parsed rows below. Matching contacts link families. Use YYYY-MM-DD for class assignment. Pickup permissions need separate confirmation.</p>}</>}
 {confirming&&!done&&<div className="import-confirm-backdrop"><section className="import-confirm" role="alertdialog" aria-modal="true" aria-labelledby="import-confirm-title" aria-describedby="import-confirm-description"><p className="import-confirm-label">Ready to import</p><h3 id="import-confirm-title">Review these records</h3><p id="import-confirm-description">{rows.length} records were parsed from this file. {verified?"Existing records and contact conflicts have been checked.":"Counts are estimated. Existing records and contact conflicts are checked when you import."}</p><div className="import-counts"><span><strong>{counts.complete}</strong> Complete</span><span><strong>{counts.missing}</strong> Missing details</span><span><strong>{counts.duplicate}</strong> {verified?"Skipped or needs review":"Possible duplicates"}</span></div><p className="import-help" role="note">You can always change incomplete records later from the child or guardian profile.</p><div className="import-confirm-actions"><button type="button" disabled={busy} onClick={()=>setConfirming(false)}>Go back</button><button type="button" disabled={busy} onClick={()=>void save()}>{busy?"Importing…":"Yes, import records"}</button></div></section></div>}
 <p role="status">{busy?"Working…":message}</p>
 {rows.length>0&&<section>{rows.map((r,i)=><article key={i}><strong>{i+1}. {r.child||r.guardian}</strong><span>{[r.guardian,r.phone,r.second,r.email,r.dob,r.gender,r.relationship,r.needs,r.notes].filter(Boolean).join(" · ")||"Details missing"}</span>
 {!done&&<button disabled={busy} onClick={()=>setRows(rows.filter((_,j)=>j!==i))}>Remove</button>}</article>)}</section>}
 <footer><button disabled={busy} onClick={()=>dialog.current?.close()}>{done?"Refresh directory":"Cancel"}</button>
 {!done&&rows.length>0&&<button disabled={busy} onClick={()=>void review()}>Review import</button>}</footer>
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
 .import-confirm-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:16px;background:#17133499}
 .import-confirm{width:min(100%,480px);padding:26px;border:1px solid #ddd8ed;border-radius:22px;background:#fffdf9;box-shadow:0 24px 70px #17133438}
 .import-confirm-label{margin:0;color:#ba4b2d;font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.08em}
 .import-confirm h3{margin:6px 0 8px;font:800 26px var(--font-display),var(--font-body)}
 .import-counts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:18px 0}
 .import-counts span{grid-column:auto;display:grid;gap:4px;margin:0;padding:14px 10px;border:1px solid #e8e2ef;border-radius:12px;background:#f8f6fc;color:#4a4565;font-size:12px}
 .import-counts strong{color:#251f4b;font-size:24px}
 .import-help{padding:11px 13px;border-radius:10px;background:#fff1df;color:#6d4b1f;font-size:13px}
 .import-confirm-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}
 .import-confirm-actions button:last-child{background:#251f4b;color:white}
 @media(max-width:480px){.import-counts{grid-template-columns:1fr}.import-counts span{grid-template-columns:auto 1fr;align-items:center}.import-confirm{padding:20px}}
 `}</style></div>
}
