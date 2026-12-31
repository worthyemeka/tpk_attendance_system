"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {AppSelect} from "./app-dropdown";
import {apiBase,authHeaders} from "@/lib/session";
import {campusToday,registrationEligibility,underThreeMessage} from "@/lib/registration-eligibility";
import "./sibling-registration.css";
type Match={familyId:number;guardianId:number;familyName:string;firstName:string;lastName:string};
const blank={firstName:"",lastName:"",dateOfBirth:"",gender:"",careInformation:""};
export function SiblingRegistration({staff=false,initialPhone=""}:{staff?:boolean;initialPhone?:string}){
 const[phone,setPhone]=useState(initialPhone),[proof,setProof]=useState({firstName:"",lastName:"",dateOfBirth:""}),[matches,setMatches]=useState<Match[]>([]),[match,setMatch]=useState<Match|null>(null),[token,setToken]=useState("");
 const[child,setChild]=useState(blank),[busy,setBusy]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState(false);
 const verified=staff?Boolean(match):Boolean(token);
 const panel=useRef<HTMLElement>(null);
 const errorBox=useRef<HTMLParagraphElement>(null);
 useEffect(()=>{if(error) errorBox.current?.focus();},[error]);
 useEffect(()=>{if(verified||saved)panel.current?.scrollIntoView({block:"start"});},[verified,saved]);

 async function request(path:string,body?:object){
   const response=await fetch(`${apiBase}${path}`,{method:body?"POST":"GET",headers:{...(staff?authHeaders():{}),"Content-Type":"application/json"},cache:"no-store",...(body?{body:JSON.stringify(body)}:{})});
   const json=await response.json().catch(()=>null);
   if(!response.ok||!json?.success){
     if(["FAMILY_ACCESS_EXPIRED","FAMILY_ACCESS_USED"].includes(json?.error?.code)) setToken("");
     throw Error(json?.error?.message||"We couldn’t confirm your request. Please try again.");
   }
   return json.data;
 }
 async function confirmParent(){
   const data=await request('/api/v1/public/families/verify',{phone,...proof});
   if(!/^[a-f0-9]{64}$/.test(data?.familyToken))throw Error("We couldn’t confirm your family. Please try again.");
   setToken(data.familyToken);
 }
 async function verify(event:React.FormEvent){
   event.preventDefault();if(busy)return;
   setBusy(true);setError("");setMatches([]);
   try{
     if(staff){
       const found=await request(`/api/v1/children/registrations/family?phone=${encodeURIComponent(phone)}`);
       setMatches(found);
       if(!found.length)setError("No saved family matches this number. Check the number or register a new family.");
     }else await confirmParent();
   }catch(e){setError(e instanceof Error?e.message:"Please try again.");}
   finally{setBusy(false);}
 }
 async function another(){
   setChild(blank);setSaved(false);setError("");
   if(staff)return;
   // Use a fresh one-use token. Keep verification details only while this form is open.
   setBusy(true);
   try{await confirmParent();}
   catch(e){setError(e instanceof Error?e.message:"Please confirm your family again.");}
   finally{setBusy(false);}
 }
 async function save(event:React.FormEvent){
   event.preventDefault();if(busy)return;
   const eligibility=registrationEligibility(child.dateOfBirth,campusToday());
   if(eligibility!=="ELIGIBLE"){setError(eligibility==="UNDER_THREE"?underThreeMessage:"Enter a valid date of birth.");return;}
   setBusy(true);setError("");
   try{
     const data=staff
       ?await request('/api/v1/children/registrations',{familyId:match!.familyId,guardianId:match!.guardianId,guardian:{},children:[child]})
       :await request('/api/v1/public/families/children',{familyToken:token,child});
     const record=staff?data?.children?.[0]:data;
     if(data?.registrationOnly!==true||!Number.isSafeInteger(record?.id)||record.id<1||
        (staff&&(Number(data.familyId)!==Number(match!.familyId)||Number(data.guardianId)!==Number(match!.guardianId)))){
       throw Error("We couldn’t confirm that the sibling was saved. Please retry or ask the TPK team to check.");
     }
     setSaved(true);setToken("");
   }catch(e){setError(e instanceof Error?e.message:"Please try again.");}
   finally{setBusy(false);}
 }
 return <section ref={panel} className="sibling-registration panel"><header><p className="eyebrow">{staff?"Super Admin · Existing family":"Your TPK family"}</p><h1>Add a sibling</h1><p>Add another child to an existing family. Their family and guardian details stay exactly as saved.</p></header>
 <aside>Register each sibling here. On Sunday, use the same guardian phone number at check-in to select everyone attending.</aside>
 {error&&<p ref={errorBox} tabIndex={-1} role="alert" className="sibling-error">{error}</p>}
 {saved?<div role="status"><h2>{child.firstName} is now registered</h2><p>You can now find this child with the rest of the family at check-in.</p><div className="sibling-next"><button className="solid-button" type="button" onClick={another}>Add another sibling</button><Link href={staff?'/account/children':'/check-in/parent'} className="text-action">{staff?'Go to children':'Go to Sunday check-in'}</Link></div></div>:!verified?<form onSubmit={verify}><h2>{staff?"Find the saved family":"Confirm your family"}</h2><p>{staff?"Use a saved guardian’s phone number, then choose the correct family.":"Use a saved guardian number and the name and birth date of a child already registered with TPK. Include any middle names on their record."}</p><label>Registered guardian phone number<input required type="tel" autoComplete="tel" value={phone} disabled={busy} onChange={event=>{setPhone(event.target.value);setMatches([]);}} placeholder="0803 123 4567"/></label>
 {!staff&&<fieldset disabled={busy}><legend>Child already registered with TPK</legend><div className="sibling-fields"><label>Existing child’s first name<input required autoComplete="off" value={proof.firstName} onChange={e=>setProof({...proof,firstName:e.target.value})}/></label><label>Existing child’s last name<input required autoComplete="off" value={proof.lastName} onChange={e=>setProof({...proof,lastName:e.target.value})}/></label><label>Existing child’s date of birth<input required type="date" max={campusToday()} value={proof.dateOfBirth} onChange={e=>setProof({...proof,dateOfBirth:e.target.value})}/></label></div></fieldset>}
 <button className="solid-button" type="submit" disabled={busy}>{busy?'Checking…':staff?'Find family':'Confirm family'}</button>{matches.map(item=><button className="outline-button sibling-match" type="button" key={`${item.familyId}:${item.guardianId}`} onClick={()=>{setMatch(item);setChild(blank);setError("");}}><b>{item.familyName} Family</b><span>{item.firstName} {item.lastName} · Choose this guardian</span></button>)}</form>:<form onSubmit={save}><div className="sibling-confirmed"><b>{staff?`${match!.familyName} Family · ${match!.firstName} ${match!.lastName}`:'Family confirmed'}</b><button type="button" className="text-action" disabled={busy} onClick={()=>{setMatch(null);setToken("");setError("");setChild(blank);setMatches([]);}}>Choose another family</button></div><h2>New sibling’s details</h2><p>Enter the new child’s own first and last names, even if the surname differs from the guardian’s.</p><div className="sibling-fields"><label>First name<input required maxLength={100} value={child.firstName} onChange={e=>setChild({...child,firstName:e.target.value})}/></label><label>Last name<input required maxLength={100} value={child.lastName} onChange={e=>setChild({...child,lastName:e.target.value})}/></label><label>Date of birth<input required type="date" max={campusToday()} value={child.dateOfBirth} onChange={e=>setChild({...child,dateOfBirth:e.target.value})}/></label><label>Gender<AppSelect required aria-label="New sibling gender" value={child.gender} onChange={e=>setChild({...child,gender:e.target.value})}><option value="">Choose gender</option><option value="FEMALE">Female</option><option value="MALE">Male</option></AppSelect></label></div><p>Children must be at least 2 years old. Their class is assigned automatically from their birth date.</p><label>Care information <small>Optional—any allergies or needs the team should know</small><textarea maxLength={4000} rows={3} value={child.careInformation} onChange={e=>setChild({...child,careInformation:e.target.value})}/></label><button className="solid-button" type="submit" disabled={busy}>{busy?'Saving sibling…':'Save sibling'}</button></form>}
 </section>;
}
