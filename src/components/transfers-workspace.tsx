"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FiArrowRight, FiCheck, FiRefreshCw, FiShield, FiUsers, FiUser } from "react-icons/fi";
import { DataTable } from "@/components/data-table";
import { RecordBadge } from "@/components/record-badge";
import { apiBase, authHeaders, readTeacherSession, type TeacherSession } from "@/lib/session";
import "./transfers-workspace.css";

type Transfer = {
  id:number;entityType:"CHILD"|"TEACHER";personName:string;sourceCampusId:number;destinationCampusId:number;
  sourceCampusName:string;destinationCampusName:string;reason:string;notes?:string|null;status:string;
  createdAt:string;requestedBy:string;canDecide:boolean;isIncoming:boolean;
};
type Payload = {items:Transfer[];campuses:{id:number;name:string;code:string}[];campusId:number};
const statusLabel=(value:string)=>({PENDING_SOURCE:"Awaiting source approval",PENDING_DESTINATION:"Awaiting destination approval",COMPLETED:"Transfer complete",DECLINED_SOURCE:"Declined by source campus",DECLINED_DESTINATION:"Declined by destination campus"}[value]||value.replaceAll("_"," "));
const when=(value:string)=>new Intl.DateTimeFormat("en-NG",{day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit",timeZone:"Africa/Lagos"}).format(new Date(value.replace(" ","T")+"Z"));

export function TransfersWorkspace(){
  const[session,setSession]=useState<TeacherSession|null>(null);
  const[data,setData]=useState<Payload|null>(null);
  const[tab,setTab]=useState<"CHILD"|"TEACHER">("CHILD");
  const[filter,setFilter]=useState("ACTIVE");
  const[busy,setBusy]=useState(0);
  const[error,setError]=useState("");
  const[notice,setNotice]=useState("");
  useEffect(()=>setSession(readTeacherSession()),[]);
  const load=useCallback(async()=>{
    if(!session)return;
    setError("");
    try{const response=await fetch(`${apiBase}/api/v1/transfers`,{headers:authHeaders(session),cache:"no-store"});const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error?.message||"Transfers could not be loaded.");setData(body.data);}
    catch(reason){setError(reason instanceof Error?reason.message:"Transfers could not be loaded.");}
  },[session]);
  useEffect(()=>{void load();},[load]);
  const rows=useMemo(()=>data?.items.filter(item=>item.entityType===tab&&(filter==="ALL"||(filter==="ACTIVE"?item.status.startsWith("PENDING"):item.status===filter)))||[],[data,tab,filter]);
  async function decide(item:Transfer,decision:"APPROVE"|"DECLINE"){
    if(!session)return;
    setBusy(item.id);setError("");setNotice("");
    try{const response=await fetch(`${apiBase}/api/v1/transfers/${item.id}/decision`,{method:"POST",headers:{...authHeaders(session),"Content-Type":"application/json"},body:JSON.stringify({decision})});const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error?.message||"The transfer decision could not be saved.");setNotice(decision==="DECLINE"?"Transfer request declined.":body.data.status==="COMPLETED"?"Transfer approved and campus records updated.":"Approved by the source campus. It is now waiting for destination approval.");await load();}
    catch(reason){setError(reason instanceof Error?reason.message:"The transfer decision could not be saved.");}
    finally{setBusy(0);}
  }
  if(!session)return <main className="transfers-page" aria-busy="true"><p>Loading transfers…</p></main>;
  if(session.accessLevel!=="TPK_SUPER_ADMIN")return <main className="transfers-page"><p className="eyebrow">Campus administration</p><h1>Transfers</h1><p>Only a TPK Super Admin can review campus transfer requests.</p></main>;
  return <main className="transfers-page">
    <header className="transfers-heading"><div><p className="eyebrow">Campus administration</p><h1>Transfers</h1><p>Review teacher and child moves between Petra campuses. The source record stays in its original campus archive.</p></div><button className="transfers-refresh" type="button" onClick={()=>void load()}><FiRefreshCw/>Refresh</button></header>
    <section className="transfers-summary" aria-label="Transfer review guidance"><i><FiShield/></i><div><b>Two-campus approval</b><p>The sending campus approves first. The receiving campus reviews next; records move only after that approval.</p></div></section>
    {error&&<p className="transfers-message error" role="alert">{error}</p>}{notice&&<p className="transfers-message success" role="status">{notice}</p>}
    <nav className="transfers-tabs" aria-label="Transfer type"><button type="button" aria-pressed={tab==="CHILD"} onClick={()=>setTab("CHILD")}><FiUser/>Children <span>{data?.items.filter(item=>item.entityType==="CHILD").length||0}</span></button><button type="button" aria-pressed={tab==="TEACHER"} onClick={()=>setTab("TEACHER")}><FiUsers/>Teachers <span>{data?.items.filter(item=>item.entityType==="TEACHER").length||0}</span></button></nav>
    <div className="transfers-filter"><label htmlFor="transfer-status">Show</label><select id="transfer-status" value={filter} onChange={event=>setFilter(event.target.value)}><option value="ACTIVE">Awaiting approval</option><option value="ALL">All transfers</option><option value="COMPLETED">Completed</option><option value="DECLINED_SOURCE">Declined by source</option><option value="DECLINED_DESTINATION">Declined by destination</option></select><span>{rows.length} {tab==="CHILD"?"child":"teacher"} transfer{rows.length===1?"":"s"}</span></div>
    <section className="transfers-list">
      <DataTable layout="stack" aria-label={`${tab===`CHILD`?"Child":"Teacher"} campus transfers`} className="transfers-table">
        <thead><tr><th>S/N</th><th>Person</th><th>From</th><th>To</th><th>Requested</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{rows.map((item,index)=><tr key={item.id}><td data-label="S/N">{index+1}</td><td data-label="Person"><b>{item.personName||"Name unavailable"}</b><small>Request by {item.requestedBy} · {when(item.createdAt)}</small>{item.notes&&<p className="transfers-note">{item.notes}</p>}</td><td data-label="From">{item.sourceCampusName}</td><td data-label="To"><span className="transfer-destination">{item.destinationCampusName}<FiArrowRight/></span></td><td data-label="Requested">{when(item.createdAt)}</td><td data-label="Status"><RecordBadge tone={item.status==="COMPLETED"?"green":item.status.startsWith("DECLINED")?"orange":"neutral"}>{statusLabel(item.status)}</RecordBadge></td><td data-label="Action">{item.canDecide?<div className="transfer-actions"><button type="button" disabled={busy===item.id} onClick={()=>void decide(item,"APPROVE")}><FiCheck/>{item.status==="PENDING_SOURCE"?"Approve & send":"Approve transfer"}</button><button type="button" className="transfer-decline" disabled={busy===item.id} onClick={()=>void decide(item,"DECLINE")}>Decline</button></div>:<span className="transfer-wait">{item.status==="PENDING_SOURCE"?"Waiting for source campus":"Waiting for destination campus"}</span>}</td></tr>)}</tbody>
      </DataTable>
      {!rows.length&&!error&&<div className="transfers-empty"><i>{tab==="CHILD"?<FiUser/>:<FiUsers/>}</i><h2>No {filter==="ACTIVE"?"pending ":""}{tab===`CHILD`?"child":"teacher"} transfers</h2><p>New requests will appear here after a missed-service follow-up is recorded.</p></div>}
    </section>
  </main>;
}
