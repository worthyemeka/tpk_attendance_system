"use client";

import { FamilyProgress } from "@/components/family-progress";
import { ParentPhotoSlider } from "@/components/parent-photo-slider";
import { AppSelect } from "@/components/app-dropdown";
import { useCallback, useEffect, useRef, useState } from "react";
import { FiArrowLeft, FiArrowRight, FiCheck, FiCheckCircle, FiHome, FiInfo, FiPlus, FiTrash2, FiUser, FiUsers } from "react-icons/fi";
import { loadPublicCampuses, loadPublicServices, validRegistrationReceipt, type PublicCampus } from "@/lib/public-registration";
import { apiBase } from "@/lib/session";
import { RelationshipField, validRelationship } from "@/components/relationship-field";
import { registrationEligibility, underThreeMessage } from "@/lib/registration-eligibility";
import "@/components/registration-eligibility.css";
const steps = ["Your Child", "Parent/Guardian", "Pickup", "Review", "Done"];
type Service = string;
type AvailableService = { id:number; name:string; serviceType:string };
type ChildDraft = { id: number; firstName: string; lastName: string; dateOfBirth: string; gender: "" | "MALE" | "FEMALE"; careInformation: string };
type Guardian = { firstName: string; lastName: string; primaryPhone: string; secondaryPhone: string; relationship: string; email: string; address: string };
type Picker = { fullName: string; relationship: string; phone: string };
const blankChild = (id = Date.now() + Math.random()): ChildDraft => ({ id, firstName: "", lastName: "", dateOfBirth: "", gender: "", careInformation: "" });
const blankGuardian: Guardian = { firstName: "", lastName: "", primaryPhone: "", secondaryPhone: "", relationship: "", email: "", address: "" };

export function NewChildRegistration() {
  const [step, setStep] = useState(0);
  const [children, setChildren] = useState<ChildDraft[]>([blankChild(1)]);
  const [guardian, setGuardian] = useState<Guardian>(blankGuardian);
  const [pickupMode, setPickupMode] = useState<"SELF" | "OTHER">("SELF");
  const [picker, setPicker] = useState<Picker>({ fullName: "", relationship: "", phone: "" });
  const [service, setService] = useState<Service>("");
  const [services,setServices] = useState<AvailableService[]>([]);
  const [campuses,setCampuses] = useState<PublicCampus[]>([]);
  const [campusId,setCampusId] = useState<number|null>(null);
  const serviceRequest = useRef(0);
  const chooseService = (type:Service) => { const item=services.find(item=>item.serviceType===type); if(item){setService(type);setServiceSessionId(Number(item.id));} };
  const [serviceSessionId, setServiceSessionId] = useState<number | null>(null);
  const [availability, setAvailability] = useState<"loading"|"open"|"closed"|"error">("loading");
  const submission = useRef<{ body: string; key: string } | null>(null);
  const registrationOnly = availability === "closed";
  const refreshServices = useCallback(async (forCampusId: number|null) => {
    if (!forCampusId) return [];
    const requestId = ++serviceRequest.current;
    try {
      const available = await loadPublicServices(forCampusId);
      if (requestId !== serviceRequest.current) return [];
      setServices(available); setAvailability(available.length ? "open" : "closed");
      setServiceSessionId(available[0]?.id ?? null);
      setService(available[0]?.serviceType ?? "");
      return available;
    } catch (reason) { if (requestId === serviceRequest.current) setAvailability("error"); throw reason; }
  }, []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<{ status?: string; requestToken?: string; pickupCode?: string; pickupTicketUrl?: string; checkedIn: number; pending: number } | null>(null);
  const [currentTime, setCurrentTime] = useState("");

  useEffect(() => {
    const updateTime = () => setCurrentTime(new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }).format(new Date()));
    updateTime();
    const time = window.setInterval(updateTime, 30_000);
    let active = true;
    void loadPublicCampuses().then(async items => {
      if (!active) return;
      setCampuses(items);
      const initial = items[0]?.id;
      if (!initial) return;
      setCampusId(initial);
      await refreshServices(initial);
    }).catch(reason => { if (active) { setAvailability("error"); setError(reason instanceof Error ? reason.message : "Campuses are unavailable."); } });
    return () => { active = false; window.clearInterval(time); };
  }, [refreshServices]);
  useEffect(() => {
    const retryOnFocus = () => { void refreshServices(campusId).catch(reason => setError(reason.message)); };
    window.addEventListener("focus", retryOnFocus);
    return () => window.removeEventListener("focus", retryOnFocus);
  }, [campusId,refreshServices]);

  const childSummary = children.map(child=>`${child.firstName || "New"} ${child.lastName || "child"}`).join(", ");
  const updateChild = (id: number, field: keyof ChildDraft, value: string) => setChildren((items) => items.map((child) => child.id === id ? { ...child, [field]: value } : child));
  const addChild = () => setChildren((items) => [...items, blankChild()]);
  const removeChild = (id: number) => setChildren((items) => items.length > 1 ? items.filter((child) => child.id !== id) : items);
  const changeCampus = (nextId:number) => {
    if (!nextId || nextId === campusId) return;
    setCampusId(nextId); setAvailability("loading"); setServices([]); setService(""); setServiceSessionId(null); setError("");
    void refreshServices(nextId).catch(reason=>setError(reason instanceof Error?reason.message:"We could not check this campus’s service."));
  };
  const goNext = () => setStep((current) => current === 1 && registrationOnly ? 3 : Math.min(4, current + 1));
  const goBack = () => step === 0 ? window.location.assign("/") : setStep((current) => current === 3 && registrationOnly ? 1 : current - 1);

  const submit = async () => {
    const blocked = children.find((child) => registrationEligibility(child.dateOfBirth) !== "ELIGIBLE");
    if (blocked) { setError(registrationEligibility(blocked.dateOfBirth) === "UNDER_THREE" ? underThreeMessage : "Please enter a valid date of birth that is not in the future."); return; }
    if (saving) return;
    if (!campusId) { setError("Choose the campus where this family attends."); return; }
    if (availability === "loading" || availability === "error") { setError("Please retry the service check before submitting. Your details are still here."); return; }
    setSaving(true); setError("");
    try {
      const body = JSON.stringify({ campusId, guardian, children, registrationOnly, pickup: pickupMode === "OTHER" ? { mode: "OTHER", ...picker } : { mode: "SELF" }, serviceStay: service, serviceSessionId });
      if (!submission.current || submission.current.body !== body) submission.current = { body, key: crypto.randomUUID().replaceAll("-", "") };
      const response = await fetch(`${apiBase}/api/v1/public/registrations`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...JSON.parse(body), submissionKey: submission.current.key }) });
      const result = await response.json();
      if (!response.ok || !result.success) {
        if (result.error?.code === "SERVICE_SESSION_NOT_OPEN") await refreshServices(campusId);
        throw new Error(result.error?.message || "We could not complete registration. Please retry; your details are still here.");
      }
      if (!validRegistrationReceipt(result.data, children.length)) throw new Error("We could not confirm that registration was saved. Please retry this submission; it will not create a duplicate.");
      const saved = result.data.children;
      setReceipt({ status: result.data.status, requestToken: result.data.requestToken, checkedIn: 0, pending: saved.filter((child: { classAssignmentRequired: boolean }) => child.classAssignmentRequired).length });
      setStep(4);
    } catch (reason) { setError(reason instanceof TypeError || reason instanceof SyntaxError ? "We could not confirm the save. Please try again; repeating this submission will not create a duplicate." : reason instanceof Error ? reason.message : "We could not complete registration."); }
    finally { setSaving(false); }
  };

  return <div className="new-reg-page"><ParentPhotoSlider /><main className="new-reg-main">
    <header className="new-reg-top"><button onClick={goBack} type="button"><FiArrowLeft /> Back</button><time>{currentTime}</time></header>
    <FamilyProgress labels={steps} step={step} title="Registration progress" />
    <section className="new-reg-card">
      {error && <p className="new-reg-error" role="alert" tabIndex={-1} ref={element=>element?.scrollIntoView({block:"center",behavior:"smooth"})}>{error}</p>}
      {step<4 && <div className="new-info" role="status"><FiInfo/><span>{availability==="loading" ? "Checking service availability…" : registrationOnly ? "Register now and check in on Sunday." : availability==="error" ? "Service availability could not be checked." : "Register your children and request check-in for today."} <button type="button" onClick={()=>{setError("");void refreshServices(campusId).catch(reason=>setError(reason.message));}}>Check again</button></span></div>}
      {step<4&&<p><a href="/families/add-child">Already registered? Add a sibling →</a></p>}
      {step===0&&<label className="new-campus-choice">Campus<AppSelect aria-label="Campus" value={String(campusId??"")} disabled={!campuses.length||availability==="loading"} onChange={event=>changeCampus(Number(event.target.value))} style={{height:42,minHeight:42,border:"1px solid #d8dee8",borderRadius:10,padding:"0 12px",background:"#fff",color:"#26354d",font:"600 12px/1.4 var(--font-body),sans-serif"}}><option value="">Choose a campus</option>{campuses.map(item=><option value={item.id} key={item.id}>{item.code==="PETRA-LEKKI"?"TPK Lekki":item.code==="PETRA-MABUSHI"?"TPK Abuja":item.name}</option>)}</AppSelect><small>Choose the campus where your family attends.</small></label>}
      {step === 0 && <ChildStep children={children} updateChild={updateChild} addChild={addChild} removeChild={removeChild} next={goNext} />}
      {step === 1 && <GuardianStep guardian={guardian} setGuardian={setGuardian} back={goBack} next={goNext} childSummary={childSummary} />}
      {step === 2 && <PickupStep pickupMode={pickupMode} setPickupMode={setPickupMode} picker={picker} setPicker={setPicker} service={service} services={services} setService={chooseService} back={goBack} next={goNext} />}
      {step === 3 && <ReviewStep registrationOnly={registrationOnly} unavailable={availability==="loading"||availability==="error"} children={children} guardian={guardian} pickupMode={pickupMode} picker={picker} campusName={campuses.find(item=>item.id===campusId)?.code==="PETRA-LEKKI"?"TPK Lekki":campuses.find(item=>item.id===campusId)?.code==="PETRA-MABUSHI"?"TPK Abuja":campuses.find(item=>item.id===campusId)?.name||"Campus"} service={services.find(item=>Number(item.id)===serviceSessionId)?.name||"Service"} back={goBack} editChildren={() => { setError(""); setStep(0); }} submit={submit} saving={saving} />}
      {step === 4 && <CompleteStep receipt={receipt} onApproved={(approved) => setReceipt((current) => current ? { ...current, pickupCode: approved.pickupCode, pickupTicketUrl: approved.pickupTicketUrl, checkedIn: approved.children?.length || children.length } : current)} restart={() => { setChildren([blankChild()]); setGuardian(blankGuardian); setPicker({ fullName: "", relationship: "", phone: "" }); setPickupMode("SELF"); setService(services[0]?.serviceType||""); setServiceSessionId(services[0]?Number(services[0].id):null); setReceipt(null); setStep(0); }} />}
    </section>
  </main><style jsx global>{`
    .new-reg-page{min-height:100vh;display:grid;grid-template-columns:minmax(360px,44vw) 1fr;background:#fffdf9;color:#091936;font-family:var(--font-body,Arial,sans-serif)}.new-reg-page .parent-photo-slider{position:fixed;inset:0 auto 0 0;width:min(44vw,710px);overflow:hidden;background:#11241c;color:#fff}.new-reg-page .parent-photo-slider-image{object-fit:cover}.new-reg-page .parent-photo-slider-shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(1,12,8,.55),rgba(2,14,9,.08) 65%),linear-gradient(0deg,rgba(0,0,0,.53),transparent 54%)}.new-reg-page .parent-photo-slider-brand{position:absolute;z-index:1;top:42px;left:48px;display:grid;gap:4px}.new-reg-page .parent-photo-slider-logo{width:175px;height:51px;object-fit:contain;object-position:left}.new-reg-page .parent-photo-slider-brand span{margin-left:5px;text-transform:uppercase;letter-spacing:.15em;font-size:12px;font-weight:800}.new-reg-page .parent-photo-slider-copy{position:absolute;z-index:1;left:52px;bottom:136px;max-width:345px}.new-reg-page .parent-photo-slider-copy h2{margin:0;color:#fff;font:700 clamp(36px,4vw,56px)/1.02 Georgia,serif;letter-spacing:-.045em}.new-reg-page .parent-photo-slider-copy i{display:block;width:70px;height:5px;margin:22px 0;border-radius:99px;background:#ffd26d}.new-reg-page .parent-photo-slider-copy p{max-width:255px;margin:0;font-size:17px;line-height:1.42}.new-reg-page .parent-photo-slider-footer{position:absolute;z-index:1;left:52px;bottom:42px;text-transform:uppercase;letter-spacing:.2em;font-size:10px;font-weight:900}.new-reg-main{grid-column:2;padding:33px clamp(28px,7vw,106px) 46px}.new-reg-top{display:flex;justify-content:space-between;color:#566b91;font-size:13px}.new-reg-top button{display:flex;align-items:center;gap:7px;border:0;background:none;color:inherit;font:700 13px var(--font-body);cursor:pointer}.new-reg-card{width:min(100%,780px);margin:54px auto 0}.new-reg-card h1{margin:0;font-size:clamp(32px,3.5vw,47px);letter-spacing:-.055em;line-height:1.08}.new-reg-card>p{margin:10px 0 29px;color:#5c7197;font-size:18px;line-height:1.42}.new-reg-error{border:1px solid #ffb7aa;border-radius:10px;padding:13px 15px;background:#fff2ef!important;color:#bb331d!important;font-size:14px!important}.new-campus-choice{display:grid;gap:7px;margin:0 0 18px;padding:15px 16px;border:1px solid #e4e0d7;border-radius:12px;background:#fff;color:#273653;font-size:13px;font-weight:800}.new-campus-choice select{min-height:46px;border:1px solid #cfd7e3;border-radius:8px;padding:0 12px;background:#fff;color:#10213d;font:14px var(--font-body);outline-color:#ff4b28}.new-campus-choice small{color:#667792;font-size:11px;font-weight:500}
.new-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:15px}.new-form-grid label{display:grid;gap:7px;font-size:13px;font-weight:800}.new-form-grid input,.new-form-grid select,.new-form-grid textarea{box-sizing:border-box;width:100%;min-height:46px;border:1px solid #cfd7e3;border-radius:8px;padding:12px;background:#fff;color:#10213d;font:14px var(--font-body);outline-color:#ff4b28}.new-form-grid textarea{resize:vertical}.new-full{grid-column:1/-1}.new-gender{display:grid;grid-template-columns:1fr 1fr;gap:10px}.new-gender button,.new-pickup button{border:1px solid #d3dbe7;border-radius:8px;background:#fff;color:#193356;font:700 14px var(--font-body);cursor:pointer}.new-gender button{height:46px}.new-gender button.selected,.new-pickup button.selected{border-color:#ff4b28;background:#fff4ef;color:#eb4927}.new-info{display:flex;gap:14px;align-items:center;margin:18px 0;padding:16px;border-radius:10px;background:#f4f7fb;color:#50678d;font-size:12px}.new-info svg{font-size:25px}.new-actions{display:grid;grid-template-columns:1fr 1.25fr;gap:15px;margin-top:22px}.new-actions button{height:58px;border-radius:9px;font:800 15px var(--font-body);cursor:pointer}.new-back{border:1px solid #ff4b28;background:#fff;color:#f04b28}.new-next{border:0;background:#ff4b28;color:#fff}.new-next:disabled{opacity:.55;cursor:not-allowed}.new-pickup{display:grid;grid-template-columns:1fr 1fr;gap:15px}.new-pickup button{min-height:136px;padding:20px;text-align:left}.new-pickup svg{font-size:29px;color:#f04b28}.new-pickup b,.new-pickup small{display:block}.new-pickup b{margin-top:14px;font-size:16px}.new-pickup small{margin-top:5px;color:#607494;font-weight:400}.new-extra-child{margin-top:16px;border:1px solid #ffd3c8;border-radius:11px;padding:17px;background:#fffaf8}.new-extra-child header{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px}.new-extra-child header button{display:flex;align-items:center;gap:6px;border:0;background:none;color:#c63b2a;font:800 12px var(--font-body);cursor:pointer}.new-add-child{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:54px;margin-top:16px;border:1px solid #ff4b28;border-radius:9px;background:#fff;color:#ef4b28;font:800 14px var(--font-body);cursor:pointer}.new-picker{margin-top:16px;padding:17px;border-radius:11px;background:#f4f7fb}.new-picker h3{margin:0 0 6px;font-size:16px}.new-picker p{margin:0 0 13px;color:#607494;font-size:12px}.new-services{margin-top:18px;border:0;border-radius:12px;padding:17px;background:#f4f6fa}.new-services legend{padding:0;color:#10213d;font-size:16px;font-weight:900}.new-service-options{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:13px}.new-service-options button{height:49px;border:1px solid #cbd6e5;border-radius:9px;background:#fff;color:#405b80;font:800 14px var(--font-body);cursor:pointer}.new-service-options button.selected{border-color:#ff4b28;background:#fff4ef;color:#ef4b28}.new-services small{display:block;margin-top:12px;color:#607494;font-size:12px}.new-review{display:grid;gap:11px}.new-review-item{display:flex;gap:15px;align-items:flex-start;border:1px solid #e0e5ec;border-radius:10px;padding:16px;background:#fff}.new-review-item>svg{width:38px;height:38px;padding:9px;box-sizing:border-box;border-radius:50%;background:#eef3fa;color:#315681}.new-review-item b,.new-review-item small{display:block}.new-review-item small{margin-top:4px;color:#627596;font-size:13px}.new-success{width:72px;height:72px;display:grid;place-items:center;border-radius:50%;background:#e0f7e8;color:#078957;font-size:36px}.new-code{margin:25px 0;padding:22px 27px;border:1px solid #ffd2c8;border-radius:12px;background:#fffafa}.new-code small{display:block;font-weight:800}.new-code b{display:block;margin:8px 0;color:#f44a25;font-size:46px;letter-spacing:2px}.new-code span{color:#607494;font-size:13px}@media(max-width:920px){.new-reg-page{display:block;padding:12px 12px 0}.new-reg-page .parent-photo-slider{position:relative;width:100%;min-height:210px;border-radius:20px}.new-reg-page .parent-photo-slider-brand{top:20px;left:22px}.new-reg-page .parent-photo-slider-logo{width:150px;height:42px}.new-reg-page .parent-photo-slider-copy{left:23px;bottom:24px}.new-reg-page .parent-photo-slider-copy h2{font-size:31px}.new-reg-page .parent-photo-slider-copy i,.new-reg-page .parent-photo-slider-copy p,.new-reg-page .parent-photo-slider-footer{display:none}.new-reg-main{padding:26px 18px 42px}.new-reg-card{margin-top:43px}}@media(max-width:560px){.new-reg-page{padding:9px 9px 0}.new-reg-page .parent-photo-slider{min-height:185px;border-radius:18px}.new-reg-page .parent-photo-slider-brand{top:16px;left:17px}.new-reg-page .parent-photo-slider-logo{width:130px;height:37px}.new-reg-page .parent-photo-slider-brand span{font-size:9px}.new-reg-page .parent-photo-slider-copy{left:18px;bottom:18px}.new-reg-page .parent-photo-slider-copy h2{font-size:27px}.new-reg-main{padding:20px 8px 34px}.new-reg-top{font-size:11px}.new-reg-card{margin-top:36px}.new-reg-card h1{font-size:30px}.new-reg-card>p{font-size:16px}.new-form-grid,.new-pickup{grid-template-columns:1fr;gap:12px}.new-full{grid-column:auto}.new-actions{grid-template-columns:1fr}.new-actions button{height:55px}.new-service-options{grid-template-columns:1fr}.new-code b{font-size:38px}}
  `}</style></div>;
}

function ChildFields({ child, update }: { child: ChildDraft; update: (field: keyof ChildDraft, value: string) => void }) { return <div className="new-form-grid"><label>Child’s First Name *<input onChange={(event) => update("firstName", event.target.value)} placeholder="e.g. David" value={child.firstName} /></label><label>Child’s Last Name *<input onChange={(event) => update("lastName", event.target.value)} placeholder="e.g. Adebayo" value={child.lastName} /></label><label>Date of Birth *<input onChange={(event) => update("dateOfBirth", event.target.value)} type="date" value={child.dateOfBirth} /></label><label>Gender *<span className="new-gender"><button className={child.gender === "MALE" ? "selected" : ""} onClick={() => update("gender", "MALE")} type="button">Male</button><button className={child.gender === "FEMALE" ? "selected" : ""} onClick={() => update("gender", "FEMALE")} type="button">Female</button></span></label><label className="new-full">Anything we should know?<textarea maxLength={500} onChange={(event) => update("careInformation", event.target.value)} placeholder="Important care information — allergies, medical needs or accessibility needs (optional)" rows={4} value={child.careInformation} /></label></div>; }
function ChildStep({ children, updateChild, addChild, removeChild, next }: { children: ChildDraft[]; updateChild: (id: number, field: keyof ChildDraft, value: string) => void; addChild: () => void; removeChild: (id: number) => void; next: () => void }) {
  const valid=children.every((child) => child.firstName && child.lastName && child.dateOfBirth && child.gender);
  return <><h1>Tell us about your child</h1><p>A few details will help us place them in the right Tribe and care for them well.</p>{children.map((child,index) => <section className={children.length > 1 ? "new-extra-child" : undefined} key={child.id}>{children.length > 1 && <header><b>Child {index + 1}</b><button aria-label={`Remove ${child.firstName || `child ${index + 1}`}`} onClick={() => removeChild(child.id)} type="button"><FiTrash2 /> Remove</button></header>}<ChildFields child={child} update={(field,value) => updateChild(child.id,field,value)} /></section>)}<button className="new-add-child" onClick={addChild} type="button"><FiPlus /> Add another child</button><div className="new-info"><FiInfo />This information is only visible to authorised TribePetra Kids team members.</div><div className="new-actions"><button className="new-back" onClick={() => window.location.assign("/")}>Back</button><button className="new-next" disabled={!valid} onClick={next}>Continue <FiArrowRight /></button></div></>;
}
function GuardianStep({ guardian, setGuardian, back, next, childSummary }: { guardian: Guardian; setGuardian: (guardian: Guardian) => void; back: () => void; next: () => void; childSummary: string }) { const update=(key:keyof Guardian,value:string)=>setGuardian({...guardian,[key]:value}); const valid=guardian.firstName&&guardian.lastName&&guardian.primaryPhone&&validRelationship(guardian.relationship)&&guardian.address; return <><div className="new-info"><FiUsers /><span>Registering <b>{childSummary}</b></span></div><h1>Tell us about you</h1><p>We’ll use these details for check-in, pickup and important communication about your child.</p><div className="new-form-grid"><label>First Name *<input onChange={(event)=>update("firstName",event.target.value)} value={guardian.firstName}/></label><label>Last Name *<input onChange={(event)=>update("lastName",event.target.value)} value={guardian.lastName}/></label><label>Primary Phone Number *<input inputMode="tel" onChange={(event)=>update("primaryPhone",event.target.value)} placeholder="0803 123 4567" value={guardian.primaryPhone}/></label><RelationshipField value={guardian.relationship} onChange={value=>update("relationship",value)} /><label>Secondary Phone (optional)<input inputMode="tel" onChange={(event)=>update("secondaryPhone",event.target.value)} placeholder="0805 123 4567" value={guardian.secondaryPhone}/></label><label>Email Address (optional)<input onChange={(event)=>update("email",event.target.value)} type="email" value={guardian.email}/></label><label className="new-full">Home Address *<textarea onChange={(event)=>update("address",event.target.value)} placeholder="e.g. 12 Crescent Road, Wuse 2, Abuja" rows={3} value={guardian.address}/></label></div><div className="new-actions"><button className="new-back" onClick={back}>Back</button><button className="new-next" disabled={!valid} onClick={next}>Continue <FiArrowRight /></button></div></>; }
function PickupStep({ pickupMode,setPickupMode,picker,setPicker,service,services,setService,back,next }: { pickupMode:"SELF"|"OTHER";setPickupMode:(value:"SELF"|"OTHER")=>void;picker:Picker;setPicker:(value:Picker)=>void;service:Service;services:AvailableService[];setService:(value:Service)=>void;back:()=>void;next:()=>void }) { const valid=pickupMode==="SELF"||Boolean(picker.fullName&&validRelationship(picker.relationship)&&picker.phone); return <><h1>Pickup and service</h1><p>Let us know who to expect and which service your child(ren) will stay for.</p><div className="new-pickup"><button className={pickupMode==="SELF"?"selected":""} onClick={()=>setPickupMode("SELF")} type="button"><FiUser/><b>I will be picking up</b><small>I’ll collect my child(ren) after service.</small></button><button className={pickupMode==="OTHER"?"selected":""} onClick={()=>setPickupMode("OTHER")} type="button"><FiUsers/><b>Someone else will pick up</b><small>Another authorised person will collect my child(ren).</small></button></div>{pickupMode==="OTHER"&&<section className="new-picker"><h3>Picker’s details</h3><p>Please enter the authorised person’s information.</p><div className="new-form-grid"><label>Full Name *<input onChange={(event)=>setPicker({...picker,fullName:event.target.value})} value={picker.fullName}/></label><RelationshipField value={picker.relationship} onChange={value=>setPicker({...picker,relationship:value})} /><label className="new-full">Phone Number *<input inputMode="tel" onChange={(event)=>setPicker({...picker,phone:event.target.value})} placeholder="0805 123 4567" value={picker.phone}/></label></div></section>}<fieldset className="new-services"><legend>Which service will your child(ren) be staying for?</legend><div className="new-service-options">{services.map(item=><button className={service===item.serviceType?"selected":""} onClick={()=>setService(item.serviceType)} type="button" key={item.id}>{item.name}</button>)}</div></fieldset><div className="new-actions"><button className="new-back" onClick={back}>Back</button><button className="new-next" disabled={!valid} onClick={next}>Continue <FiArrowRight /></button></div></>; }
export function ReviewStep({ registrationOnly=false,unavailable=false,children,guardian,pickupMode,picker,campusName,service,back,editChildren,submit,saving }: { registrationOnly?:boolean;unavailable?:boolean;children:ChildDraft[];guardian:Guardian;pickupMode:"SELF"|"OTHER";picker:Picker;campusName:string;service:Service;back:()=>void;editChildren:()=>void;submit:()=>void;saving:boolean }) {
  const underThree = children.filter((child) => registrationEligibility(child.dateOfBirth) === "UNDER_THREE");
  const invalidBirth = children.some((child) => registrationEligibility(child.dateOfBirth) === "INVALID_DATE");
  const blocked = underThree.length > 0 || invalidBirth;
  return <><h1>Just one last check</h1><p>{registrationOnly ? "Check these details before saving your children’s registration. This does not check them in for a service." : "Please make sure everything looks right before we send your check-in request to today’s Head of Service."}</p>
    {blocked && <section className="registration-age-notice" role="alert" aria-labelledby="registration-age-title"><FiInfo aria-hidden="true" /><div><h2 id="registration-age-title">{underThree.length ? "A little too young for TPK" : "Please check the date of birth"}</h2><p>{underThree.length ? underThreeMessage : "Please enter a valid date of birth that is not in the future."}</p>{underThree.length > 0 && <ul>{underThree.map((child) => <li key={child.id}>{child.firstName} {child.lastName}</li>)}</ul>}<p className="registration-age-help">No registration or check-in request has been saved. You can correct a date of birth or remove a younger child to continue with their siblings.</p><button type="button" onClick={editChildren}>Review children’s details <FiArrowRight aria-hidden="true" /></button></div></section>}
    <div className="new-review"><Review icon={<FiHome/>} title="Campus" text={campusName}/><Review icon={<FiUsers/>} title={`Children (${children.length})`} text={children.map((child)=>`${child.firstName} ${child.lastName}`).join(" · ")}/><Review icon={<FiUser/>} title="Parent/Guardian" text={`${guardian.firstName} ${guardian.lastName} · ${guardian.relationship} · ${guardian.primaryPhone}`}/>{!registrationOnly && <Review icon={<FiCheckCircle/>} title="Pickup" text={pickupMode==="SELF"?"I will be picking up":`${picker.fullName} (${picker.relationship}) · ${picker.phone}`}/>}<Review icon={<FiHome/>} title="Home Address" text={guardian.address}/><Review icon={<FiInfo/>} title="Service" text={registrationOnly?"Registration only — check in on Sunday":service}/></div><div className="new-actions"><button className="new-back" type="button" onClick={back}>Back</button><button className="new-next" type="button" disabled={saving || blocked || unavailable} onClick={submit}>{saving?"Saving…":registrationOnly?"Save registration":"Register & send check-in request"} <FiArrowRight /></button></div></>;
}
function Review({ icon,title,text }: { icon:React.ReactNode;title:string;text:string }) { return <article className="new-review-item">{icon}<span><b>{title}</b><small>{text}</small></span></article>; }
function CompleteStep({ receipt,onApproved,restart }: { receipt:{status?:string;requestToken?:string;pickupCode?:string;pickupTicketUrl?:string;checkedIn:number;pending:number}|null;onApproved:(value:{pickupCode:string;pickupTicketUrl?:string;children?:unknown[]})=>void;restart:()=>void }) {
  const [message,setMessage] = useState("Your request is with today’s Head of Service.");
  const [checking,setChecking] = useState(false);
  useEffect(() => {
    if (!receipt?.requestToken || receipt.pickupCode) return;
    let active = true;
    const check = async () => {
      setChecking(true);
      try {
        const response = await fetch(`${apiBase}/api/v1/public/check-in-requests/${receipt.requestToken}`);
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.error?.message || "We could not check the approval status.");
        if (result.data.status === "APPROVED") { onApproved(result.data); return; }
        if (result.data.status === "DECLINED") { if (active) setMessage(result.data.decisionNote || "Please see the check-in desk for help."); return; }
        if (active) setMessage("Your request is waiting for the Head of Service to confirm check-in.");
      } catch (reason) { if (active) setMessage(reason instanceof Error ? reason.message : "We could not check the approval status."); }
      finally { if (active) setChecking(false); }
    };
    check(); const timer = window.setInterval(check, 4_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [receipt?.pickupCode, receipt?.requestToken, onApproved]);
  if (receipt?.status === "REGISTERED") return <><div className="new-success"><FiCheck/></div><h1>Registration saved</h1><p>Your children are now registered with TribePetra Kids. They have not been checked in today.</p><p>On Sunday, choose “We’ve been here before” and enter your registered phone number to check them in.</p><div className="new-actions"><button type="button" className="new-next" onClick={()=>window.location.assign("/")}>Back to home</button></div></>;
  if (!receipt?.pickupCode) return <><div className="new-success"><FiInfo/></div><h1>Registration received</h1><p>Your child’s details have been saved. Please wait while today’s Head of Service confirms check-in.</p><div className="new-code"><small>AWAITING APPROVAL</small><b>{checking ? "Checking…" : "Please wait"}</b><span>{message}</span></div><p>We will generate the pickup code and QR ticket immediately after approval.</p></>;
  return <><div className="new-success"><FiCheck/></div><h1>Welcome to TribePetra!</h1><p>Your check-in has been approved.</p>{receipt.pending ? <p>One or more children need a team member to confirm their class before check-in. Their record is safely saved.</p> : null}<div className="new-code"><small>PICKUP CODE</small><b>{receipt.pickupCode}</b><span>Show this code at the pickup station.</span></div>{receipt.pickupTicketUrl&&<a className="new-back" href={receipt.pickupTicketUrl}>Open QR pickup ticket / save PDF</a>}<div className="new-info"><FiCheckCircle/>{receipt.checkedIn} child{receipt.checkedIn === 1 ? "" : "ren"} checked in.</div><div className="new-actions"><button className="new-back" onClick={restart}>Check In Another Child</button><button className="new-next" onClick={()=>window.location.assign("/")}>Done</button></div></>;
}
