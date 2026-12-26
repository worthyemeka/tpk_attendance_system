"use client";
import {useState} from "react";
import {apiBase,authHeaders,readTeacherSession,isSuperAdmin} from "@/lib/session";
import {teacherCampuses,teacherCampusName} from "@/lib/teacher-campuses";
import {AppSelect} from "./app-dropdown";
export function AdminInvite(){
 const [message,setMessage]=useState("");
 const [busy,setBusy]=useState(false);
 const session=readTeacherSession();
 if(!session||!isSuperAdmin(session))return null;
 return <details style={{background:"white",border:"1px solid #e3e1ed",padding:16,borderRadius:16,margin:"14px 0"}}>
 <summary style={{fontWeight:700,cursor:"pointer"}}>Invite an administrator</summary>
 <form style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:12,marginTop:16}} onSubmit={async e=>{
 e.preventDefault();if(busy)return;
 const values=new FormData(e.currentTarget);setBusy(true);setMessage("");
 const headers=new Headers(authHeaders(session));headers.set("Content-Type","application/json");
 if(session.globalAdmin)headers.set("X-TPK-Campus",String(values.get("campus")));
 try{
 const res=await fetch(apiBase+"/api/v1/admin-invites",{method:"POST",headers,body:JSON.stringify({email:values.get("email"),global:values.get("level")==="global"})});
 const data=await res.json();
 setMessage(data.success?"Invitation sent. Register with this address and the code within one hour.":data.error?.message||"Could not send invitation.");
 }catch{setMessage("Could not confirm delivery. Check your connection.")}
 finally{setBusy(false)}
 }}>
 <input required type="email" name="email" aria-label="Invite email" placeholder="Email address" style={{padding:12,borderRadius:10,border:"1px solid #dedbe7",maxWidth:"100%"}}/>
 {session.globalAdmin?<><AppSelect name="campus" aria-label="Invitation campus" defaultValue={session.campusCode}>{Object.entries(teacherCampuses).map(([k,v])=><option value={k} key={k}>{v}</option>)}</AppSelect>
 <AppSelect name="level" aria-label="Invitation role"><option value="campus">Campus Super Admin</option><option value="global">Global Super Admin</option></AppSelect></>:<span>{teacherCampusName(session.campusCode)} · Super Admin</span>}
 <button disabled={busy} style={{padding:"12px 18px",borderRadius:12,background:"#28234d",color:"white"}}>{busy?"Sending…":"Send invitation"}</button>
 </form><p role="status">{message}</p></details>
}
