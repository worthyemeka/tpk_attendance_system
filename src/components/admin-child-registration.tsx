"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FiArrowLeft, FiArrowRight, FiCheckCircle, FiInfo, FiPlus, FiTrash2, FiUserPlus, FiUsers } from "react-icons/fi";
import { AppSelect } from "./app-dropdown";
import { RelationshipField, validRelationship } from "./relationship-field";
import { apiBase, authHeaders, readTeacherSession, type TeacherSession } from "@/lib/session";
import { classForBirthDate } from "@/lib/automatic-class";
import { registrationIssues } from "@/lib/admin-registration-validation";
import { campusToday, registrationEligibility, underThreeMessage } from "@/lib/registration-eligibility";
import "./admin-child-registration.css";
import {SiblingRegistration} from "./sibling-registration";

type Child = { key:number;firstName:string;lastName:string;dateOfBirth:string;gender:string;classId:string;careInformation:string };
type Guardian = { firstName:string;lastName:string;phone:string;secondaryPhone:string;email:string;relationship:string;address:string };
type ClassOption = { id:number;name:string;ageLabel?:string;minAge:number;maxAge:number;displayOrder?:number };
type CampusOption = { id:number;name:string;code:string };
type PhoneCampusMatch = { campusId:number;campusName:string;campusCode:string;familyName:string };
type Saved = { familyId:number;children:Array<{id:number;firstName:string;lastName:string;classId:number}> };
const blankChild = (key:number):Child => ({key,firstName:"",lastName:"",dateOfBirth:"",gender:"",classId:"",careInformation:""});
const blankGuardian:Guardian = {firstName:"",lastName:"",phone:"",secondaryPhone:"",email:"",relationship:"",address:""};

export function AdminChildRegistration() {
  const[existing,setExisting]=useState(false);const[allowed,setAllowed]=useState(false);
  const[existingPhone,setExistingPhone]=useState("");
  useEffect(()=>setAllowed(readTeacherSession()?.accessLevel==="TPK_SUPER_ADMIN"),[]);
  return <>{allowed&&<nav className="registration-kind-tabs" aria-label="Registration type"><button type="button" aria-pressed={!existing} onClick={()=>setExisting(false)}>New family</button><button type="button" aria-pressed={existing} onClick={()=>setExisting(true)}>Add sibling to existing family</button></nav>}{existing&&allowed?<SiblingRegistration staff initialPhone={existingPhone}/>:<NewFamilyRegistration onAddSibling={phone=>{setExistingPhone(phone);setExisting(true);}}/>}</>;
}
function NewFamilyRegistration({onAddSibling}:{onAddSibling:(phone:string)=>void}) {
  const [session,setSession] = useState<TeacherSession|null>(null);
  const [sessionReady,setSessionReady] = useState(false);
  const isSuper = session?.accessLevel === "TPK_SUPER_ADMIN";
  const [guardian,setGuardian] = useState<Guardian>(blankGuardian);
  const [children,setChildren] = useState<Child[]>([blankChild(1)]);
  const nextKey = useRef(2);
  const [classes,setClasses] = useState<ClassOption[]>([]);
  const [classesReady,setClassesReady] = useState(false);
  const [campuses,setCampuses] = useState<CampusOption[]>([]);
  const [campusId,setCampusId] = useState(0);
  const [phoneCampusMatch,setPhoneCampusMatch] = useState<PhoneCampusMatch|null>(null);
  const [phoneCampusLoading,setPhoneCampusLoading] = useState(false);
  const [review,setReview] = useState(false);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState("");
  const [saved,setSaved] = useState<Saved|null>(null);
  const [attempted,setAttempted] = useState(false);
  const [loadAttempt,setLoadAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const today = campusToday();

  useEffect(()=>{setSession(readTeacherSession());setSessionReady(true);},[]);

  useEffect(() => {
    if (!isSuper || !session) return;
    const controller = new AbortController();
    fetch(`${apiBase}/api/v1/transfers/campuses`,{headers:authHeaders(session),signal:controller.signal})
      .then(async response=>{const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error?.message||"We couldn’t load the campus list.");return body.data;})
      .then(data=>{if(!controller.signal.aborted){const items=(data.allItems||[]) as CampusOption[];setCampuses(items);setCampusId(current=>current||Number(data.campusId)||Number(items[0]?.id)||0);}})
      .catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:"Campuses unavailable. Please reload this page.");});
    return()=>controller.abort();
  },[isSuper,session,loadAttempt]);

  useEffect(() => {
    if (!isSuper || !session || !campusId) return;
    const controller = new AbortController();
    setClassesReady(false);
    fetch(`${apiBase}/api/v1/classes?campusId=${campusId}`,{headers:authHeaders(session),signal:controller.signal})
      .then(async response=>{const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error?.message||"We couldn’t load the classes.");return body.data;})
      .then(data=>{if(!controller.signal.aborted){setClasses(data||[]);setClassesReady(true);}})
      .catch(reason=>{if(!controller.signal.aborted)setError(reason instanceof Error?reason.message:"Classes unavailable. Please reload this page.");});
    return()=>controller.abort();
  },[isSuper,session,campusId,loadAttempt]);
  useEffect(()=>{
    if(!isSuper||!session||guardian.phone.replace(/\D/g,"").length<10){setPhoneCampusMatch(null);setPhoneCampusLoading(false);return;}
    const controller=new AbortController();
    const timer=window.setTimeout(()=>{
      setPhoneCampusLoading(true);
      fetch(`${apiBase}/api/v1/children/registrations/family?phone=${encodeURIComponent(guardian.phone)}&allCampuses=1`,{headers:authHeaders(session),signal:controller.signal})
        .then(async response=>{const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error?.message||"Phone lookup unavailable.");return body.data;})
        .then((items:PhoneCampusMatch[])=>{if(!controller.signal.aborted)setPhoneCampusMatch(items.find(item=>Number(item.campusId)===campusId)||items[0]||null);})
        .catch(()=>{if(!controller.signal.aborted)setPhoneCampusMatch(null);})
        .finally(()=>{if(!controller.signal.aborted)setPhoneCampusLoading(false);});
    },350);
    return()=>{window.clearTimeout(timer);controller.abort();};
  },[guardian.phone,isSuper,session,campusId]);
  const updateGuardian=(field:keyof Guardian,value:string)=>{
    if(field==="phone"){setPhoneCampusMatch(null);setPhoneCampusLoading(false);}
    setGuardian(current=>({...current,[field]:value}));
  };
  const updateChild=(key:number,field:keyof Child,value:string)=>setChildren(current=>current.map(child=>child.key===key?{...child,[field]:value}:child));
  const issues=registrationIssues({guardian,children,campusId,classesReady,classes,today});
  const ready=issues.length===0;
  function focusField(field:string){
    const container=formRef.current?.querySelector<HTMLElement>(`[data-registration-field="${field}"]`);
    const target=container?.matches("input,textarea,button")?container:container?.querySelector<HTMLElement>("button.app-dropdown-trigger,input:not([data-app-dropdown]),textarea,button");
    target?.scrollIntoView({block:"center",behavior:"smooth"});
    target?.focus({preventScroll:true});
  }
  function reviewRegistration(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    setAttempted(true);
    if(!ready){requestAnimationFrame(()=>summaryRef.current?.focus());return;}
    setError("");setReview(true);
  }
  function retryLoading(){setError("");setClassesReady(false);setLoadAttempt(current=>current+1);}
  async function submit() {
    if(!session||!isSuper||!ready||saving)return;
    setSaving(true);setError("");
    try {
      const payload={campusId,guardian,children:children.map(({key,...child})=>({...child,classId:null}))};
      const response=await fetch(`${apiBase}/api/v1/children/registrations`,{method:"POST",headers:{...authHeaders(session),"Content-Type":"application/json"},body:JSON.stringify(payload)});
      const body=await response.json();if(!response.ok||!body.success)throw new Error(body.error?.message||"We couldn’t save this registration.");
      setSaved(body.data);setReview(false);
    } catch(reason){setError(reason instanceof Error?reason.message:"Registration could not be saved.");}
    finally{setSaving(false);}
  }
  function restart(){setSaved(null);setReview(false);setChildren([blankChild(nextKey.current++)]);setGuardian(blankGuardian);setError("");setAttempted(false);setPhoneCampusMatch(null);}

  if(!sessionReady)return <section className="admin-registration" aria-busy="true"><h1>Child registration</h1><p role="status">Loading your registration workspace…</p></section>;
  if(!isSuper)return <section className="admin-registration"><h1>Child registration</h1><p>Only TPK Super Admins can register children here.</p><Link href="/account/children">Back to children</Link></section>;
  return <section className="admin-registration">
    <Link className="registration-back" href="/account/children"><FiArrowLeft/>Back to children</Link>
    <header><p className="eyebrow">Super admin · People</p><h1>Register children</h1><p>Add children to the TPK directory any day of the week, including records from your existing database.</p></header>
    <div className="registration-notice"><FiInfo/><p><b>Registration only — not a check-in</b><span>This saves child, guardian and family profiles. No attendance, pickup code or check-in PDF will be created.</span></p></div>
    {error&&<p className="registration-error" role="alert">{error} {!campusId&&<button type="button" onClick={retryLoading}>Retry loading campuses</button>}</p>}
    {saved?<section className="registration-success" role="status"><FiCheckCircle/><h2>{saved.children.length===1?"Child registered":"Children registered"}</h2><p>Their profiles are ready for a future Sunday check-in.</p><ul>{saved.children.map(child=><li key={child.id}><b>{child.firstName} {child.lastName}</b><span>{classes.find(item=>Number(item.id)===Number(child.classId))?.name||"Class assigned"}</span><Link href={`/account/children?childId=${child.id}`}>View profile <FiArrowRight/></Link></li>)}</ul><div className="registration-actions"><button type="button" onClick={restart}>Register more children</button><Link href="/account/children">Go to children <FiArrowRight/></Link></div></section>:review?<section className="registration-review"><h2>Review registration</h2><p>Check these records before adding them to the directory.</p><div className="registration-review-contact"><FiUsers/><div><small>New family · guardian · {campuses.find(campus=>campus.id===campusId)?.name||"Campus not selected"}</small><b>{guardian.firstName} {guardian.lastName}</b><span>{guardian.relationship} · {guardian.phone}</span></div></div><div className="registration-review-children">{children.map(child=><article key={child.key}><h3>{child.firstName} {child.lastName}</h3><p>Born {new Intl.DateTimeFormat("en-NG",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(`${child.dateOfBirth}T12:00:00Z`))} · {child.gender==="MALE"?"Male":"Female"}</p><b>{classForBirthDate(classes,child.dateOfBirth,today)?.name || "No matching class"}</b>{child.careInformation&&<p>Care information added</p>}</article>)}</div><div className="registration-actions"><button type="button" disabled={saving} onClick={()=>{setReview(false);setError("");}}>Edit details</button><button type="button" className="solid-button" disabled={saving||!ready} onClick={()=>void submit()}>{saving?"Saving…":"Save registration"}<FiCheckCircle/></button></div></section>:<form ref={formRef} noValidate onSubmit={reviewRegistration}>
      <section className="registration-section"><header><i>1</i><div><h2>Parent or guardian</h2><p>These details link the children to their family and help the team contact them.</p></div></header>
        <label className="registration-campus" data-registration-field="campus">Campus for this family<AppSelect value={String(campusId||"")} required onChange={event=>{setCampusId(Number(event.target.value));setClasses([]);setError("");}}><option value="">Choose a campus</option>{campuses.map(campus=><option key={campus.id} value={campus.id}>{campus.code==="PETRA-LEKKI"?"TPK Lekki":campus.code==="PETRA-MABUSHI"?"TPK Abuja":campus.name}</option>)}</AppSelect><small>Children will be added to this campus and placed in its age-appropriate Tribe.</small></label>
        <div className="registration-fields"><label data-registration-field="guardian-first">First name<input required maxLength={100} autoComplete="given-name" value={guardian.firstName} onChange={event=>updateGuardian("firstName",event.target.value)}/></label><label data-registration-field="guardian-last">Last name<input required maxLength={100} autoComplete="family-name" value={guardian.lastName} onChange={event=>updateGuardian("lastName",event.target.value)}/></label><label data-registration-field="guardian-phone">Phone number<input required type="tel" autoComplete="tel" placeholder="0803 123 4567" value={guardian.phone} onChange={event=>updateGuardian("phone",event.target.value)}/>{phoneCampusLoading&&<small>Checking existing campus registration…</small>}{phoneCampusMatch&&<small className="registration-phone-campus">This number is registered with {phoneCampusMatch.campusName}. {phoneCampusMatch.campusCode===session?.campusCode?<button type="button" className="registration-sibling-link" onClick={()=>onAddSibling(guardian.phone)}>Add a sibling to this family</button>:"Switch to that campus to add a sibling, or use Transfers if an existing child is moving."}</small>}</label><div data-registration-field="guardian-relationship"><RelationshipField value={guardian.relationship} onChange={value=>updateGuardian("relationship",value)}/></div><label data-registration-field="guardian-secondary">Second phone <small>Optional</small><input type="tel" value={guardian.secondaryPhone} onChange={event=>updateGuardian("secondaryPhone",event.target.value)}/></label><label data-registration-field="guardian-email">Email <small>Optional</small><input type="email" value={guardian.email} onChange={event=>updateGuardian("email",event.target.value)}/></label><label className="registration-wide" data-registration-field="guardian-address">Home address<textarea required rows={2} maxLength={1000} value={guardian.address} onChange={event=>updateGuardian("address",event.target.value)}/></label></div>
      </section>
      <section className="registration-section"><header><i>2</i><div><h2>Children to register</h2><p>Only add children who are not already in the directory. Children must be at least 2 years old.</p></div><button type="button" disabled={children.length>=20} onClick={()=>setChildren(current=>[...current,blankChild(nextKey.current++)])}><FiPlus/>Add child</button></header>
        {children.map((child,index)=><article className="registration-child" key={child.key}><header><h3>Child {index+1}</h3>{children.length>1&&<button type="button" aria-label={`Remove child ${index+1}`} onClick={()=>setChildren(current=>current.filter(item=>item.key!==child.key))}><FiTrash2/>Remove</button>}</header><div className="registration-fields"><label data-registration-field={`child-${index}-first`}>First name<input required maxLength={100} value={child.firstName} onChange={event=>updateChild(child.key,"firstName",event.target.value)}/></label><label data-registration-field={`child-${index}-last`}>Last name<input required maxLength={100} value={child.lastName} onChange={event=>updateChild(child.key,"lastName",event.target.value)}/></label><label data-registration-field={`child-${index}-dob`}>Date of birth<input required type="date" max={today} value={child.dateOfBirth} onChange={event=>updateChild(child.key,"dateOfBirth",event.target.value)}/></label><label data-registration-field={`child-${index}-gender`}>Gender<AppSelect aria-label={`Child ${index+1} gender`} value={child.gender} required onChange={event=>updateChild(child.key,"gender",event.target.value)}><option value="">Choose gender</option><option value="MALE">Male</option><option value="FEMALE">Female</option></AppSelect></label><div className="registration-auto-class"><small>Automatically assigned class</small><b>{!classesReady?"Loading classes…":!child.dateOfBirth?"Enter a birth date to see the class":classForBirthDate(classes,child.dateOfBirth,today)?.name || "No class matches this age"}</b><span>Based on their age today. No manual selection needed.</span></div><label className="registration-wide">Care information <small>Optional — allergies or needs the team should know</small><textarea rows={2} maxLength={4000} value={child.careInformation} onChange={event=>updateChild(child.key,"careInformation",event.target.value)}/></label></div>{child.dateOfBirth&&registrationEligibility(child.dateOfBirth,today)!=="ELIGIBLE"&&<p role="alert" className="registration-error">{registrationEligibility(child.dateOfBirth,today)==="UNDER_THREE"?underThreeMessage:"Enter a valid date of birth that is not in the future."}</p>}</article>)}
      </section>
      {attempted&&issues.length>0&&<div className="registration-validation" role="alert" ref={summaryRef} tabIndex={-1}>
        <h2>Check these details before continuing</h2>
        <p>Your entries are still here. Select a detail to return to it.</p>
        <ul>{issues.map((issue,index)=><li key={issue.field+"-"+index}><button type="button" onClick={()=>focusField(issue.field)}>{issue.message}</button></li>)}</ul>
      </div>}
      {!classesReady&&campusId>0&&<p className="registration-load-note" role="status">Classes are not ready yet. <button type="button" onClick={retryLoading}>Retry loading</button></p>}
      <div className="registration-actions"><Link href="/account/children">Cancel</Link><button className="solid-button" type="submit">Review registration <FiArrowRight/></button></div>
    </form>}
  </section>;
}
