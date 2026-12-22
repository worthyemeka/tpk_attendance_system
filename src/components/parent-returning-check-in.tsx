"use client";

import { RelationshipField, validRelationship } from "@/components/relationship-field";
import { FamilyProgress } from "@/components/family-progress";
import { ParentPhotoSlider } from "@/components/parent-photo-slider";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FiArrowLeft, FiArrowRight, FiCheck, FiCheckCircle, FiChevronRight, FiCalendar, FiPhone, FiUserPlus, FiClipboard, FiInfo, FiRefreshCw, FiUser, FiUsers } from "react-icons/fi";
import { loadPublicServices } from "@/lib/public-registration";
import { apiBase } from "@/lib/session";
type Step = "find" | "children" | "pickup" | "waiting" | "done";
type Child = { id: number; firstName: string; lastInitial: string; className: string | null; alreadyCheckedIn: boolean; checkedInAt?: string | null };
function checkedInValue(value: unknown) { return value === true || value === 1 || value === "1"; }
type Service = string;
type AvailableService = { id:number; name:string; serviceType:string };
const labels = ["Find your family", "Who’s here?", "Pickup", "Approval", "Done"];

export function ParentReturningCheckIn() {
  const [step, setStep] = useState<Step>("find");
  const [phone, setPhone] = useState("");
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [children, setChildren] = useState<Child[]>([]);
  const [guardianName, setGuardianName] = useState("");
  const [selected, setSelected] = useState<number[]>([]);
  const [pickup, setPickup] = useState<"SELF" | "OTHER">("SELF");
  const [picker, setPicker] = useState({ fullName: "", relationship: "", phone: "" });
  const [service, setService] = useState<Service>("");
  const [availability, setAvailability] = useState<"checking" | "closed" | "open" | "error">("checking");
  const [services,setServices] = useState<AvailableService[]>([]);
  const chooseService = (type:Service) => { const item=services.find(item=>item.serviceType===type); if(item){setService(type);setSessionId(Number(item.id));} };
  const [time, setTime] = useState<Date | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [receipt, setReceipt] = useState<{ pickupCode?: string; pickupTicketUrl?: string; requestToken?: string; checked: Child[]; pending: Child[] } | null>(null);
  const onApproved = useCallback((approved: { pickupCode: string; pickupTicketUrl?: string }) => {
    setReceipt((current) => current ? { ...current, pickupCode: approved.pickupCode, pickupTicketUrl: approved.pickupTicketUrl } : current);
    setStep("done");
  }, []);

  useEffect(() => { setTime(new Date()); const timer=window.setInterval(()=>setTime(new Date()),30_000); return()=>window.clearInterval(timer); }, []);
  const refreshServices = useCallback(async () => {
    const available = await loadPublicServices().catch(reason => {
      setAvailability("error");
      throw reason;
    });
    setAvailability(available.length ? "open" : "closed");
    setServices(available);
    setSessionId(current => available.some(item=>item.id===current) ? current : available[0]?.id ?? null);
    setService(current => available.some(item=>item.serviceType===current) ? current : available[0]?.serviceType ?? "");
    return available;
  }, []);
  const checkAvailability = useCallback(() => {
    setError("");
    setAvailability("checking");
    void refreshServices().catch(reason => setError(reason.message));
  }, [refreshServices]);
  useEffect(checkAvailability, [checkAvailability]);
  const activeIndex = { find: 0, children: 1, pickup: 2, waiting: 3, done: 4 }[step];
  const picked = useMemo(() => children.filter((child) => selected.includes(child.id)), [children,selected]);
  const back = () => setStep(step === "children" ? "find" : step === "pickup" ? "children" : "find");
  const restart = () => { setPhone(""); setChildren([]); setSelected([]); setPickup("SELF"); setPicker({fullName:"",relationship:"",phone:""}); setReceipt(null); setError(""); setStep("find"); };
  const lookup = async () => { setLoading(true);setError("");try{const available=await refreshServices();if (!available.length) return;const active=available.find(item=>item.id===sessionId)||available[0];const response=await fetch(`${apiBase}/api/v1/public/check-in/lookup`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({phone,serviceSessionId:active.id})});const result=await response.json();if(!response.ok||!result.success)throw new Error(result.error?.message||"We could not find that registration.");if(!result.data.children?.length){setError("We could not find a registration for this phone number. You can register a new child below.");return;}setGuardianName(result.data.guardianFirstName||"");setChildren(result.data.children.map((child: Child & { alreadyCheckedIn?: unknown })=>({...child,alreadyCheckedIn:checkedInValue(child.alreadyCheckedIn)})));setSelected([]);setStep("children");}catch(reason){setError(reason instanceof Error?reason.message:"We could not find that registration.");}finally{setLoading(false);}};
  const checkIn = async () => { if(!sessionId){setError("Go back to Find your family and check the current service.");return;}setLoading(true);setError("");try{const response=await fetch(`${apiBase}/api/v1/public/check-ins`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({phone,serviceSessionId:sessionId,childIds:selected,pickup:pickup==="OTHER"?{mode:"OTHER",...picker}:{mode:"SELF"},serviceStay:service})});const result=await response.json();if(!response.ok||!result.success)throw new Error(result.error?.message||"We could not submit check-in.");if(!/^[a-f0-9]{64}$/.test(result.data?.requestToken||""))throw new Error("We could not confirm your request. Please ask the check-in desk for help.");/* Keep the privacy-safe lookup details: childrenRequested has lastName, not lastInitial or className. */setReceipt({requestToken:result.data.requestToken,checked:picked,pending:[]});setStep("waiting");}catch(reason){setError(reason instanceof Error?reason.message:"We could not submit check-in.");}finally{setLoading(false);}};

return <div className="pc-page"><ParentPhotoSlider /><main className="pc-workspace"><div className="pc-topline">{step!=="find"&&step!=="waiting"?<button onClick={back}><FiArrowLeft/> Back</button>:<Link href="/"><FiArrowLeft/> Home</Link>}<time>{time?new Intl.DateTimeFormat("en-NG",{timeZone:"Africa/Lagos",weekday:"short",day:"numeric",month:"short",year:"numeric",hour:"numeric",minute:"2-digit"}).format(time):""}</time></div>
    {availability !== "closed" && <FamilyProgress title="Check-in progress" labels={labels} step={activeIndex}/>}
    <section className="pc-card">
      {error && <p className="pc-error" role="alert">{error}</p>}
      {step === "find" && <>
        <h1>Family check-in</h1>
        {availability !== "closed" && <p className="pc-subtitle">Use your registered phone number to find your children.</p>}
        {availability === "open" && services.length > 1 &&
          <fieldset className="family-services">
            <legend>Choose a service</legend>
            <div>{services.map(item => (
              <button type="button" key={item.id} aria-pressed={Number(item.id) === sessionId}
                onClick={() => chooseService(item.serviceType)}>{item.name}</button>
            ))}</div>
          </fieldset>}
        {availability === "open" && services.length === 1 &&
          <p className="family-session"><FiCalendar aria-hidden />{services[0].name}</p>}
        {availability === "checking" && <p className="family-session" role="status">Checking service times…</p>}
        {availability === "closed" && <section className="family-rest" role="status">
          <span className="rest-icon"><FiCalendar aria-hidden /></span>
          <div><h2>Check-in is closed</h2>
            <p>Sundays, <strong>6 am – 2 pm</strong> WAT</p></div>
          <footer><span>You can still register a child.</span>
            <button type="button" onClick={checkAvailability} disabled={loading}><FiRefreshCw aria-hidden />Check again</button>
          </footer>
        </section>}
        {availability === "error" && <button className="family-retry" onClick={checkAvailability}>Check again</button>}
        <Find phone={phone} setPhone={setPhone} lookup={lookup} loading={loading}
          available={availability === "open"} closed={availability === "closed"}/>
      </>}
      {step==="children"&&<Children guardianName={guardianName} children={children} selected={selected} setSelected={setSelected} next={()=>setStep("pickup")}/>} {step==="pickup"&&<Pickup pickup={pickup} setPickup={setPickup} picker={picker} setPicker={setPicker} serviceName={services.find(item => item.id === sessionId)?.name || service} picked={picked} back={back} submit={checkIn} loading={loading}/>} {step==="waiting"&&<Waiting requestToken={receipt?.requestToken} onApproved={onApproved}/>} {step==="done"&&<Done receipt={receipt} restart={restart}/>}</section></main><style jsx global>{`
  .pc-page{min-height:100vh;display:grid;grid-template-columns:minmax(360px,44vw) 1fr;background:#fffdf9;color:#081936;font-family:var(--font-body,Arial,sans-serif)}.pc-page .parent-photo-slider{position:fixed;inset:0 auto 0 0;width:min(44vw,710px);overflow:hidden;background:#11241c;color:#fff}.pc-workspace{grid-column:2;min-height:100vh;padding:36px clamp(34px,8vw,126px) 46px;background:radial-gradient(circle at 98% 29%,#ffdf8c 0 52px,transparent 53px),radial-gradient(circle at 13% 91%,#d7f5de 0 47px,transparent 48px),#fffdf9}.pc-topline{height:34px;display:flex;align-items:center;justify-content:space-between;color:#566b91;font-size:13px}.pc-topline button,.pc-topline a{display:flex;align-items:center;gap:7px;border:0;padding:0;background:transparent;color:inherit;text-decoration:none;font:700 13px var(--font-body);cursor:pointer}.pc-card{width:min(100%,720px);margin:66px auto 0}.pc-card h1{margin:0;color:#071730;font-size:clamp(33px,3.1vw,45px);line-height:1.08;letter-spacing:-.045em;font-weight:900}.pc-subtitle{margin:10px 0 34px;color:#5c7197;font-size:18px;line-height:1.42}.pc-error{margin:0 0 22px;border:1px solid #ffb7aa;border-radius:10px;padding:13px;background:#fff2ef;color:#bb331d;font-size:13px}.pc-label{display:grid;gap:11px;color:#0d1b36;font-size:14px;font-weight:800}.pc-phone{height:68px;display:flex;align-items:stretch;overflow:hidden;border:1px solid #bcc7d8;border-radius:12px;background:#fff}.pc-phone input{min-width:0;flex:1;border:0;outline:0;padding:0 19px;color:#122343;font:20px var(--font-body)}.pc-primary{width:100%;height:64px;display:flex;align-items:center;justify-content:center;gap:13px;border:0;border-radius:11px;margin-top:29px;background:#ff4b28;color:#fff;font:800 17px var(--font-body);cursor:pointer}.pc-primary:disabled{opacity:.58;cursor:not-allowed}.pc-divider:before,.pc-divider:after{content:"";height:1px;background:#d6d9dc}.pc-children{display:grid;gap:12px}.pc-child{width:100%;min-height:94px;display:flex;align-items:center;gap:18px;border:1px solid #dce1e9;border-radius:12px;padding:17px 20px;background:#fff;color:#071730;text-align:left;cursor:pointer}.pc-child.selected{border-color:#ff4b28;background:#fffdfa}.pc-child.disabled{opacity:.56;cursor:not-allowed}.pc-avatar{width:60px;height:60px;display:grid;place-items:center;border-radius:50%;background:#dff0ff;color:#0074d9;font-style:normal;font-weight:900;font-size:17px}.pc-child>span{flex:1;display:grid;gap:5px}.pc-child b{font-size:17px}.pc-child small{color:#597097;font-size:14px}.pc-checkbox{width:30px;height:30px;display:grid;place-items:center;border:2px solid #7f91b0;border-radius:5px;color:transparent}.selected .pc-checkbox{border-color:#ff4b28;background:#ff4b28;color:#fff}.pc-summary,.pc-picker-fields,.pc-picked-list,.pc-service-stay{margin-top:19px;padding:18px 20px;border:0;border-radius:12px;background:#f5f7fa}.pc-summary{display:flex;align-items:center;gap:14px}.pc-summary b,.pc-summary span{display:block}.pc-summary span{margin-top:4px;color:#607394;font-size:12px}.pc-pickup-options{display:grid;grid-template-columns:1fr 1fr;gap:17px}.pc-pickup-option{position:relative;min-height:150px;border:1px solid #d8dee8;border-radius:11px;padding:21px;background:#fff;color:#081936;text-align:left;cursor:pointer}.pc-pickup-option.selected{border-color:#ff4b28;background:#fffaf6}.pc-pickup-option b,.pc-pickup-option small{display:block}.pc-pickup-option b{margin-top:10px;font-size:16px}.pc-pickup-option small{margin-top:5px;color:#607494;font-size:13px}.pc-pickup-option svg{font-size:25px;color:#f04b28}.pc-radio{position:absolute;top:20px;right:18px;width:22px;height:22px;border:2px solid #7184a3;border-radius:50%}.selected .pc-radio{border:6px solid #ff4b28}.pc-grid{display:grid;grid-template-columns:1fr 1fr;gap:13px}.pc-grid label{display:grid;gap:7px;font-size:12px;font-weight:800}.pc-grid input,.pc-grid select{height:44px;border:1px solid #cfd7e3;border-radius:8px;padding:0 11px;background:#fff;font:13px var(--font-body)}.pc-full{grid-column:1/-1}.pc-picker-note{display:flex;gap:8px;margin:14px 0 0;color:#607494;font-size:11px}.pc-service-stay legend{padding:0;color:#10213d;font-size:15px;font-weight:900}.pc-service-options{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;margin-top:13px}.pc-service-options button{height:46px;border:1px solid #cad5e3;border-radius:8px;background:#fff;color:#486082;font:800 13px var(--font-body);cursor:pointer}.pc-service-options button.selected{border-color:#ff4b28;background:#fff4ef;color:#ef4b28}.pc-service-stay small{display:block;margin-top:11px;color:#607494;font-size:11px}.pc-picked-head{display:flex;justify-content:space-between}.pc-picked-row{display:flex;align-items:center;gap:10px;margin-top:7px;padding:10px 12px;border-radius:8px;background:#fff}.pc-picked-row .pc-avatar{width:43px;height:43px;font-size:12px}.pc-picked-row b,.pc-picked-row small{display:block}.pc-picked-row small{margin-top:3px;color:#617494;font-size:11px}.pc-success-mark{width:74px;height:74px;display:grid;place-items:center;margin-bottom:19px;border-radius:50%;background:#e0f7e8;color:#078957;font-size:37px}.pc-code{margin:23px 0 19px;padding:24px 28px;border:1px solid #ffd2c8;border-radius:13px;background:#fffafa}.pc-code>span{display:block;font-size:13px;font-weight:900}.pc-code b{display:block;color:#f44a25;font-size:50px;letter-spacing:2px}.pc-code small{color:#607494;font-size:13px}.pc-outline{height:60px;border:1px solid #ccd5e1;border-radius:10px;background:#fff;color:#10203b;font:800 14px var(--font-body);cursor:pointer}.pc-done-actions{display:grid;grid-template-columns:1fr 1fr;gap:15px}.pc-done-actions .pc-primary{height:60px;margin-top:0}@media(max-width:920px){.pc-page{display:block;padding:12px 12px 0}.pc-page .parent-photo-slider{position:relative;width:100%;min-height:210px;border-radius:20px}.pc-workspace{min-height:auto;padding:25px 28px 42px;background:transparent}.pc-card{margin-top:50px}}@media(max-width:560px){.pc-page{padding:9px 9px 0}.pc-page .parent-photo-slider{min-height:185px;border-radius:18px}.pc-workspace{padding:19px 9px 32px}.pc-topline,.pc-topline button,.pc-topline a{font-size:11px}.pc-card{margin-top:38px}.pc-card h1{font-size:31px}.pc-subtitle{margin-bottom:26px;font-size:16px}.pc-phone{height:59px}.pc-phone input{padding:0 12px;font-size:17px}.pc-primary{height:57px;margin-top:22px;font-size:15px}.pc-pickup-options,.pc-grid,.pc-done-actions{grid-template-columns:1fr}.pc-service-options{grid-template-columns:1fr}.pc-full{grid-column:auto}}
 `}</style></div>;
}
function Find({ phone, setPhone, lookup, loading, available, closed }: {
  phone: string; setPhone: (value: string) => void; lookup: () => void; loading: boolean; available: boolean; closed: boolean;
}) {
  const canSearch = available && !loading && phone.replace(/\D/g, "").length >= 10;
  return <>
    {!closed && <form className="family-lookup" onSubmit={event => { event.preventDefault(); if (canSearch) lookup(); }}>
      <label className="pc-label">Parent or guardian phone number
        <span className="pc-phone">
          <FiPhone aria-hidden />
          <input type="tel" autoComplete="tel" inputMode="tel" onChange={event => setPhone(event.target.value)}
            placeholder="0803 123 4567" value={phone} />
        </span>
      </label>
      <button className="pc-primary" type="submit" disabled={!canSearch}>
        {loading ? "Searching…" : "Find my children"}<FiArrowRight aria-hidden />
      </button>
    </form>}
    <nav className="family-links" aria-label="Family registration">
      <Link href="/check-in/parent?flow=new"><FiUserPlus aria-hidden />Register a new child<FiChevronRight aria-hidden /></Link>
      <Link href="/families/add-child"><FiUsers aria-hidden />Add a sibling<FiChevronRight aria-hidden /></Link>
    </nav>
  </>;
}
function Children({guardianName,children,selected,setSelected,next}:{guardianName:string;children:Child[];selected:number[];setSelected:(items:number[])=>void;next:()=>void}){const toggle=(id:number)=>setSelected(selected.includes(id)?selected.filter((item)=>item!==id):[...selected,id]);return <><h1>{guardianName?`Welcome back, ${guardianName}`:"Who’s here today?"}</h1><p className="pc-subtitle">Select the child or children you’re checking in.</p><div className="pc-children">{children.map((child)=>{const isCheckedIn=checkedInValue(child.alreadyCheckedIn);return <button aria-pressed={selected.includes(child.id)} className={`pc-child ${selected.includes(child.id)?"selected":""} ${isCheckedIn?"disabled":""}`} disabled={isCheckedIn} key={child.id} onClick={()=>toggle(child.id)}><i className="pc-avatar">{child.firstName.slice(0,1)}{child.lastInitial.slice(0,1)}</i><span><b>{child.firstName} {child.lastInitial}</b><small>{child.className||"Class assignment pending"}{isCheckedIn&&" · Already checked in"}</small></span><i className="pc-checkbox"><FiCheck/></i></button>})}</div><p className="pc-register"><Link href="/families/add-child">Missing a sibling? Add another child <FiArrowRight/></Link></p><div className="pc-summary"><FiUsers/><div><b>{selected.length} {selected.length===1?"child":"children"} selected</b><span>You can select one or more children.</span></div></div><button className="pc-primary" disabled={!selected.length} onClick={next}>Continue <FiArrowRight/></button></>}
function Pickup({pickup,setPickup,picker,setPicker,serviceName,picked,back,submit,loading}:{pickup:"SELF"|"OTHER";setPickup:(value:"SELF"|"OTHER")=>void;picker:{fullName:string;relationship:string;phone:string};setPicker:(value:{fullName:string;relationship:string;phone:string})=>void;serviceName:string;picked:Child[];back:()=>void;submit:()=>void;loading:boolean}){const ready=pickup==="SELF"||Boolean(picker.fullName&&validRelationship(picker.relationship)&&picker.phone);return <><h1>Pickup and service</h1><p className="pc-subtitle">Let us know who to expect after service.</p><div className="pc-pickup-options"><button aria-pressed={pickup==="SELF"} className={`pc-pickup-option ${pickup==="SELF"?"selected":""}`} onClick={()=>setPickup("SELF")}><FiUser/><span className="pc-radio"/><b>I will be picking up</b><small>I’ll collect my child(ren) after service.</small></button><button aria-pressed={pickup==="OTHER"} className={`pc-pickup-option ${pickup==="OTHER"?"selected":""}`} onClick={()=>setPickup("OTHER")}><FiUsers/><span className="pc-radio"/><b>Someone else will pick up</b><small>Another authorised person will collect my child(ren).</small></button></div>{pickup==="OTHER"&&<div className="pc-picker-fields"><b>Picker’s Details</b><div className="pc-grid"><label>Full Name<input onChange={(event)=>setPicker({...picker,fullName:event.target.value})} value={picker.fullName}/></label><RelationshipField value={picker.relationship} onChange={value=>setPicker({...picker,relationship:value})} /><label className="pc-full">Phone Number<input inputMode="tel" onChange={(event)=>setPicker({...picker,phone:event.target.value})} value={picker.phone}/></label></div><p className="pc-picker-note"><FiInfo/>This person must be an authorised guardian. We’ll verify their details at pickup.</p></div>}<div className="pc-picked-list"><b>{serviceName} · {picked.length} {picked.length === 1 ? "child" : "children"}</b>{picked.map((child)=><div className="pc-picked-row" key={child.id}><i className="pc-avatar">{child.firstName.slice(0,1)}{child.lastInitial.slice(0,1)}</i><span><b>{child.firstName} {child.lastInitial}</b><small>{child.className||"Class assignment pending"}</small></span></div>)}</div><div className="pc-done-actions"><button className="pc-outline" onClick={back}>Back</button><button className="pc-primary" disabled={!ready||loading} onClick={submit}>{loading?"Checking in…":"Confirm check-in"}<FiArrowRight/></button></div></>}
function Waiting({requestToken,onApproved}:{requestToken?:string;onApproved:(value:{pickupCode:string;pickupTicketUrl?:string})=>void}) {
  const [message,setMessage]=useState("Your request is with today’s Head of Service.");
  const [checking,setChecking]=useState(false);
  useEffect(()=>{
    if(!requestToken)return;
    const controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined;
    const check=async()=>{
      if(controller.signal.aborted)return;
      setChecking(true);
      let finished=false;
      try {
        const response=await fetch(`${apiBase}/api/v1/public/check-in-requests/${requestToken}`,{cache:"no-store",signal:controller.signal});
        const result=await response.json();
        if(controller.signal.aborted)return;
        if(!response.ok||!result.success||!result.data)throw new Error(result.error?.message||"We could not check the approval status.");
        if(result.data.status==="APPROVED"){
          if(!result.data.pickupCode)throw new Error("Your approval is being finalised. Please wait.");
          finished=true;
          onApproved(result.data);
        }else if(result.data.status==="DECLINED"){
          finished=true;
          setMessage(result.data.decisionNote||"Please see the check-in desk for help.");
        }else{
          setMessage("Your request is waiting for the Head of Service to confirm check-in.");
        }
      }catch(reason){
        if(!controller.signal.aborted)setMessage(reason instanceof Error?reason.message:"We could not check the approval status. Trying again…");
      }finally{
        if(!controller.signal.aborted){
          setChecking(false);
          if(!finished)timer=setTimeout(check,4_000);
        }
      }
    };
    void check();
    return()=>{controller.abort();if(timer)clearTimeout(timer);};
  },[requestToken,onApproved]);
  return <><div className="pc-success-mark pc-wait-mark"><FiClipboard/></div><h1>Check-in request sent</h1><p className="pc-subtitle">Please wait while today’s Head of Service confirms your child(ren)’s arrival.</p><div className="pc-code pc-wait-card"><span>AWAITING APPROVAL</span><b>{checking?"Checking…":"Please wait"}</b><small>{message}</small></div><p className="pc-subtitle">Your pickup code and QR ticket will appear here immediately after approval.</p></>;
}
function Done({receipt,restart}:{receipt:{pickupCode?:string;pickupTicketUrl?:string;checked:Child[];pending:Child[]}|null;restart:()=>void}){return <><div className="pc-success-mark"><FiCheck/></div><h1>All set!</h1><p className="pc-subtitle">Your child(ren) are checked in.</p>{receipt?.pending.length?<p className="pc-subtitle">Some records need a TPK team member to confirm their class before check-in.</p>:null}<div className="pc-code"><span>PICKUP CODE</span><b>{receipt?.pickupCode||"—"}</b><small>Show this code at the pickup station.</small></div>{receipt?.pickupTicketUrl&&<a className="pc-outline" href={receipt.pickupTicketUrl}>Open QR pickup ticket / save PDF</a>}<div className="pc-picked-list"><b>Children Checked In ({receipt?.checked.length||0})</b>{receipt?.checked.map((child)=><div className="pc-picked-row" key={child.id}><i className="pc-avatar">{child.firstName.slice(0,1)}{child.lastInitial.slice(0,1)}</i><span><b>{child.firstName} {child.lastInitial}</b><small>{child.className}</small></span><FiCheckCircle/></div>)}</div><div className="pc-done-actions"><button className="pc-outline" onClick={restart}>Check In Another Child</button><button className="pc-primary" onClick={()=>window.location.assign("/")}>Done</button></div></>}
