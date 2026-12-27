"use client";

import { DataTable } from "./data-table";
import { ServiceRegister } from "./service-register";
import { AppSelect } from "@/components/app-dropdown";
import { Fragment, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FiCamera, FiCheckCircle, FiChevronRight, FiClock, FiDownload, FiHelpCircle, FiSearch, FiUsers, FiX } from "react-icons/fi";
import { apiBase, authHeaders, readTeacherSession } from "@/lib/session";
import { readActiveService, subscribeToActiveService } from "@/lib/active-service";
import { downloadTablePdf } from "@/lib/table-pdf";
import { parseCampusTime } from "@/lib/campus-time";
import { StatCard } from "./stat-card";
import "./service-workspaces.css";
import { ClassBadge } from "./record-badge";
import { OperationalChild, OperationalStatus } from "./operational-table";

type Child = { attendanceId: number; firstName: string; lastName: string; className?: string; guardianName?: string; checkedInAt?: string; pickedUpAt?: string; serviceDate?: string; serviceName?: string; pickupCode?: string | null; pickupTicketUrl?: string | null };
type Dashboard = { service?: { id: number; name: string; serviceDate: string } | null; canOperate?: boolean; checkedIn: number; pickedUp: number; stillPresent: number; items: Child[]; queue: "PRESENT" | "COMPLETED" };
type Pickup = { id: number; pickupCode: string; surname: string; serviceName: string; pickupTicketUrl?: string | null; children: Child[] };
type VerificationMethod = "PICKUP_CODE" | "QR_CODE" | "ASSISTED_BIRTH_DATE";
type Scope = "CURRENT";

const stamp = (value?: string) => {const date=value?parseCampusTime(value):null;return date&&!Number.isNaN(date.getTime())?new Intl.DateTimeFormat("en-NG",{hour:"numeric",minute:"2-digit",timeZone:"Africa/Lagos"}).format(date):"—";};
const initials = (first: string, last: string) => `${first[0] || ""}${last[0] || ""}`.toUpperCase();
const dayLabel = (date?: string) => date ? new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${date}T12:00:00`)) : "Sunday service";
function openPickupPrintReport(title:string,rows:string[][],subtitle:string) {
  return downloadTablePdf("tpk-pickup-report.pdf",{title,subtitle,columns:["#","Child","Class","Guardian","Pickup code","Time","Status"],widths:[25,145,85,145,87,76,81],rows});
}

export function PickupDashboard() {
  const session = useMemo(() => readTeacherSession(), []);
  const [dashboard, setDashboard] = useState<Dashboard>({ checkedIn: 0, pickedUp: 0, stillPresent: 0, items: [], queue: "PRESENT" });
  const [registerError, setRegisterError] = useState("");
  const [queue, setQueue] = useState<"PRESENT" | "COMPLETED">("PRESENT");
  const [query, setQuery] = useState(""); const [classId, setClassId] = useState(""); const [classes, setClasses] = useState<{ id: number; name: string }[]>([]);
  const [code, setCode] = useState(""); const [pickup, setPickup] = useState<Pickup | null>(null); const [verificationMethod, setVerificationMethod] = useState<VerificationMethod>("PICKUP_CODE"); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const [assisted, setAssisted] = useState(false); const [assistedValues, setAssistedValues] = useState({ firstName: "", lastName: "", dateOfBirth: "" });
  const [scannerOpen, setScannerOpen] = useState(false); const videoRef = useRef<HTMLVideoElement>(null); const scanStream = useRef<MediaStream | null>(null);
  const initialServiceId = useMemo(() => readActiveService()?.id, []);
  const [serviceSessionId, setServiceSessionId] = useState<number | undefined>(initialServiceId);
  const lastServiceId = useRef<number | undefined>(initialServiceId);
  const loadSequence = useRef(0);
  const registerKey = JSON.stringify([serviceSessionId, queue, query, classId]);
  const [loadedKey, setLoadedKey] = useState("");
  const waiting = !!serviceSessionId && registerKey !== loadedKey;
  // Both queues always use the same selected Sunday/service context.
  const scope:Scope="CURRENT";

  const load = useCallback(async () => {
    if (!session || !serviceSessionId) return;
    const sequence = ++loadSequence.current;
    try {
      const params = new URLSearchParams({ status: queue, scope });
      if (scope === "CURRENT" && serviceSessionId) params.set("serviceSessionId", String(serviceSessionId));
      if (query) params.set("search", query); if (classId) params.set("classId", classId);
      const response = await fetch(`${apiBase}/api/v1/pickup-dashboard?${params}`, { headers: { ...authHeaders(session), "Cache-Control": "no-cache" }, cache: "no-store" }); const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error?.message || "We could not load the pickup queue.");
      if (sequence === loadSequence.current) { setDashboard(result.data); setRegisterError(""); }
    } catch (reason) { if (sequence === loadSequence.current) setRegisterError(reason instanceof Error ? reason.message : "We could not load the pickup queue."); }
    finally {
      if (sequence === loadSequence.current) setLoadedKey(registerKey);
    }
  }, [classId, query, queue, scope, serviceSessionId, session, registerKey]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), query ? 160 : 0); return () => window.clearTimeout(timer); }, [load, query]);
  useEffect(() => { if (scope !== "CURRENT") return; const timer = window.setInterval(() => void load(), 5000); return () => window.clearInterval(timer); }, [load, scope]);
  useEffect(() => { if (!session) return; void fetch(`${apiBase}/api/v1/classes`, { headers: authHeaders(session) }).then((response) => response.json()).then((result) => { if (result.success) setClasses(result.data || []); }).catch(() => undefined); }, [session]);
  useEffect(() => () => { scanStream.current?.getTracks().forEach(track => track.stop()); }, []);
  useEffect(() => subscribeToActiveService((service) => {
    const nextId = service?.id;
    const changed = lastServiceId.current !== undefined && lastServiceId.current !== nextId;
    lastServiceId.current = nextId;
    if (changed) { setPickup(null); setMessage(""); }
    setServiceSessionId(nextId);
  }), []);
  useEffect(() => { const openAssisted = () => setAssisted(window.location.hash === "#assisted"); openAssisted(); window.addEventListener("hashchange", openAssisted); return () => window.removeEventListener("hashchange", openAssisted); }, []);

  async function lookup(event: FormEvent) { event.preventDefault(); if (!session || !code.trim()) return; setBusy(true); setMessage(""); setPickup(null); try { const entered=code.trim(); const response = await fetch(`${apiBase}/api/v1/pickup-codes?code=${encodeURIComponent(entered)}`, { headers: { ...authHeaders(session), "Cache-Control": "no-cache" }, cache: "no-store" }); const result = await response.json(); if (!response.ok || !result.success) throw new Error(result.error?.message || "We could not find that pickup code."); setPickup(result.data); setVerificationMethod(entered.startsWith("TPK-PICKUP:") || /^[a-f0-9]{64}$/i.test(entered) ? "QR_CODE" : "PICKUP_CODE"); } catch (reason) { setMessage(reason instanceof Error ? reason.message : "We could not find that pickup code."); } finally { setBusy(false); } }
  async function assistedLookup(event: FormEvent) { event.preventDefault(); if (!session) return; if (!dashboard.canOperate) { setMessage("Only the assigned service leadership or Assembly team can complete pickup."); return; } setBusy(true); setMessage(""); try { const response = await fetch(`${apiBase}/api/v1/pickup-codes/assisted-lookup`, { method: "POST", headers: { ...authHeaders(session), "Content-Type": "application/json" }, body: JSON.stringify({ ...assistedValues, serviceSessionId }) }); const result = await response.json(); if (!response.ok || !result.success) throw new Error(result.error?.message || "We could not verify this child."); setPickup(result.data); setVerificationMethod("ASSISTED_BIRTH_DATE"); setAssisted(false); } catch (reason) { setMessage(reason instanceof Error ? reason.message : "We could not verify this child."); } finally { setBusy(false); } }
  async function complete() { if (!session || !pickup) return; if (!dashboard.canOperate) { setMessage("Only the assigned service leadership or Assembly team can complete pickup."); return; } setBusy(true); setMessage(""); try { const response = await fetch(`${apiBase}/api/v1/pickup-codes/${pickup.id}/complete`, { method: "POST", headers: { ...authHeaders(session), "Content-Type": "application/json" }, body: JSON.stringify({ verificationMethod }) }); const result = await response.json(); if (!response.ok || !result.success) throw new Error(result.error?.message || "We could not complete pickup."); setMessage(`${result.data.childrenReleased} child${result.data.childrenReleased === 1 ? "" : "ren"} safely released.`); setPickup(null); setCode(""); await load(); } catch (reason) { setMessage(reason instanceof Error ? reason.message : "We could not complete pickup."); } finally { setBusy(false); } }
  async function openScanner() {
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) { setMessage("Camera scanning is not supported on this device. Enter the pickup code instead."); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      scanStream.current = stream; setScannerOpen(true);
      requestAnimationFrame(() => { if (videoRef.current) { videoRef.current.srcObject = stream; void videoRef.current.play(); } });
      const Detector = (window as Window & { BarcodeDetector?: new (options?: { formats?: string[] }) => { detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>> } }).BarcodeDetector;
      if (!Detector) return;
      const detector = new Detector({ formats: ["qr_code"] });
      const scan = async () => { if (!scanStream.current || !videoRef.current) return; const found = await detector.detect(videoRef.current).catch(() => []); const value = found[0]?.rawValue?.trim(); if (value) { setCode(value); setScannerOpen(false); scanStream.current?.getTracks().forEach(track => track.stop()); scanStream.current = null; setTimeout(() => void document.querySelector<HTMLFormElement>(".pickup-scan-form")?.requestSubmit(), 0); return; } requestAnimationFrame(() => void scan()); };
      requestAnimationFrame(() => void scan());
    } catch { setMessage("Camera access was blocked. Enter the pickup code instead."); }
  }
  function closeScanner() { scanStream.current?.getTracks().forEach(track => track.stop()); scanStream.current = null; setScannerOpen(false); }

  const exportPdf = () => openPickupPrintReport(`TPK ${queue === "PRESENT" ? "Still Present" : "Completed Pickups"} Report`, dashboard.items.map((child, index) => [
    String(index + 1),
    `${child.firstName} ${child.lastName}`,
    child.className || "—",
    child.guardianName || "—",
    child.pickupCode || "—",
    stamp(queue === "PRESENT" ? child.checkedInAt : child.pickedUpAt),
    queue === "PRESENT" ? "Still Present" : "Picked Up",
  ]), `${dayLabel(dashboard.service?.serviceDate)} - ${dashboard.service?.name || "Service"}`).catch(reason=>setMessage(reason instanceof Error?reason.message:"We could not export this report. Please try again."));

  return <section className="pickup-dashboard"><header><div><p className="eyebrow">Sunday</p><h1>Pick-Up</h1><p className="intro">Enter a parent&apos;s pickup code to find and safely release their child or children.</p></div></header>
    <section className="pickup-metrics" aria-label="Pickup summary"><StatCard icon={<FiUsers />} value={dashboard.checkedIn} title="Checked In" description="This service" tone="green" /><StatCard icon={<FiCheckCircle />} value={dashboard.pickedUp} title="Picked Up" description="Safely collected" tone="blue" /><StatCard icon={<FiClock />} value={dashboard.stillPresent} title="Still Present" description="Awaiting pickup" tone="yellow" /></section>
    <section className="pickup-workspace"><article className="code-card"><div className="card-title"><i><FiSearch /></i><div><h2>Find a pickup</h2><p>Scan the parent&apos;s ticket or enter the pickup code.</p></div></div><form className="pickup-scan-form" onSubmit={lookup}><label><FiSearch /><input aria-label="Pickup code" value={code} onChange={(event) => setCode(event.target.value)} placeholder="e.g. TPK-A-2S-001" /></label><button className="solid-button" disabled={busy || !code.trim()}>{busy ? "Finding…" : "Find Children"}</button></form><button className="camera-button" type="button" onClick={() => void openScanner()}><FiCamera /> Scan pickup QR</button>{scannerOpen && <div className="scanner-panel" role="dialog" aria-label="Scan pickup QR"><video ref={videoRef} muted playsInline /><button type="button" className="scanner-close" onClick={closeScanner}><FiX /> Close camera</button><p>Point the camera at the QR code on the pickup ticket.</p></div>}{dashboard.service && !dashboard.canOperate && <p className="readonly-notice">Read-only today — only the Head of Service and assistants can verify assisted pickup or complete a release.</p>}<div className="assist"><FiHelpCircle /><span>Can&apos;t access the pickup code?</span><button type="button" disabled={!dashboard.canOperate} onClick={() => setAssisted((value) => !value)}>Start Assisted Pick-Up <FiChevronRight /></button></div>{assisted && <form className="assisted" onSubmit={assistedLookup}><label>Child first name<input required placeholder="Child first name" value={assistedValues.firstName} onChange={(event) => setAssistedValues({ ...assistedValues, firstName: event.target.value })} /></label><label>Child last name<input required aria-label="Child last name" placeholder="Child last name" value={assistedValues.lastName} onChange={(event) => setAssistedValues({ ...assistedValues, lastName: event.target.value })} /></label><label>Child date of birth<input required type="date" value={assistedValues.dateOfBirth} onChange={(event) => setAssistedValues({ ...assistedValues, dateOfBirth: event.target.value })} /></label><button className="outline-button" disabled={busy || !dashboard.canOperate}>Verify child</button></form>}</article>
      <article className="details-card"><div className="card-title"><i><FiUsers /></i><h2>Pickup Details</h2></div>{pickup ? <div className="pickup-details"><span className="code-pill">{pickup.pickupCode}</span><h3>{pickup.surname} Family</h3><p>{pickup.serviceName}</p><div className="release-list">{pickup.children.map((child) => <div key={child.attendanceId}><i>{initials(child.firstName, child.lastName)}</i><span><b>{child.firstName} {child.lastName}</b><small>{child.className || "Class pending"}</small></span><em>Present</em></div>)}</div>{pickup.pickupTicketUrl&&<a className="outline-button ticket-print" href={pickup.pickupTicketUrl} target="_blank" rel="noreferrer"><FiDownload />Open / save pickup PDF</a>}<button className="solid-button complete" onClick={complete} disabled={busy || !dashboard.canOperate}>{busy ? "Completing…" : "Complete Pick-Up"}</button></div> : <div className="empty-details"><FiUsers /><b>No pickup selected</b><p>Enter a pickup code to view the children and expected pickup person.</p></div>}</article></section>
    {message && <p className="pickup-message" role="status">{message}</p>}
    <ServiceRegister title="Pickup register" count={waiting || !serviceSessionId ? 0 : dashboard.items.length} query={query} onQuery={setQuery}
      onExport={exportPdf} error={waiting || !serviceSessionId ? undefined : registerError} onClear={classId ? () => setClassId("") : undefined}
      loading={waiting}
      empty={queue === "PRESENT" ? "No children are waiting for pickup." : "No pickups completed yet."}
      tabs={<>
        <button type="button" data-theme-control="surface" aria-pressed={queue === "PRESENT"} onClick={() => setQueue("PRESENT")}>
          Still present <span>({dashboard.stillPresent})</span>
        </button>
        <button type="button" data-theme-control="surface" aria-pressed={queue === "COMPLETED"} onClick={() => setQueue("COMPLETED")}>
          Picked up <span>({dashboard.pickedUp})</span>
        </button>
      </>}
      filter={
        <AppSelect aria-label="Filter pickup queue by class" value={classId} onChange={event => setClassId(event.target.value)}>
          <option value="">All classes</option>
          {classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </AppSelect>
      }>
      <div className="table-wrap operations-table-frame"><DataTable layout="stack" numbered className="operations-table" aria-label={queue === "PRESENT" ? "Children awaiting pickup" : "Completed pickups"}><thead><tr><th>#</th><th>Child</th><th>Class</th><th>Guardian</th><th>Pickup code</th><th>{queue === "PRESENT" ? "Checked In" : "Picked Up"}</th><th>Status</th></tr></thead><tbody><QueueRows items={dashboard.items} queue={queue} grouped={scope !== "CURRENT"} /></tbody></DataTable></div>
    </ServiceRegister>
    <style jsx>{styles}</style></section>;
}

const styles = `.pickup-dashboard{max-width:1540px}.pickup-dashboard h1,.pickup-dashboard h2,.pickup-dashboard h3{font-family:var(--font-display),Georgia,serif}.pickup-dashboard header{margin:4px 0 20px}.pickup-dashboard h1{margin:7px 0 5px;font-size:40px;letter-spacing:-1.2px}.pickup-dashboard .intro{margin:0;color:#647088;font-size:17px}.pickup-metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:28px}.metric{min-height:130px;border:1px solid #eee8e0;border-radius:10px;padding:18px 22px;display:grid;align-content:center;gap:5px;background:#fff}.metric i{width:39px;height:39px;display:grid;place-items:center;border-radius:50%;font-style:normal;font-size:21px}.metric strong{font:800 34px/1 var(--font-body);letter-spacing:-1.5px}.metric b{font-size:14px}.metric span{font-size:11px;color:#748097}.green{background:linear-gradient(135deg,#effaf4,#fff)}.green i{background:#dff6e8;color:#138754}.blue{background:linear-gradient(135deg,#eef7ff,#fff)}.blue i{background:#e1f1ff;color:#237dc8}.amber{background:linear-gradient(135deg,#fff7e5,#fff)}.amber i{background:#fff0ca;color:#d98a08}.pickup-workspace{display:grid;grid-template-columns:1.05fr .95fr;gap:18px}.code-card,.details-card,.queue-panel{border:1px solid #e8e2da;border-radius:11px;background:#fffdfa;padding:25px}.card-title{display:flex;align-items:center;gap:14px}.card-title>i{display:grid;place-items:center;color:#ff5634;font-style:normal;font-size:26px}.card-title h2{margin:0;font-size:24px}.card-title p{margin:4px 0 0;color:#738098;font-size:12px}.code-card form:first-of-type{display:flex;gap:12px;margin:24px 0 26px}.code-card form:first-of-type label,.queue-filters label{height:48px;display:flex;align-items:center;gap:10px;flex:1;padding:0 13px;border:1px solid #d9dfe8;border-radius:8px;color:#71809a}.code-card input,.queue-filters input{width:100%;border:0;outline:0;background:transparent;font:600 13px var(--font-body)}.code-card .solid-button{height:48px;min-width:173px}.readonly-notice{margin:-12px 0 15px;padding:9px 11px;border:1px solid #f0dfb6;border-radius:7px;background:#fff9e9;color:#896515;font-size:11px;line-height:1.45}.assist{padding-top:18px;border-top:1px solid #eee7df;display:flex;align-items:center;gap:9px;color:#68758b;font-size:11px}.assist button{border:0;background:transparent;color:#ef4f2e;font:800 12px var(--font-body);display:inline-flex;align-items:center;gap:3px;cursor:pointer}.assist button:disabled{opacity:.45;cursor:not-allowed}.assisted{display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:8px;margin-top:15px}.assisted input{height:39px;border:1px solid #d9dfe8;border-radius:7px;padding:0 9px;background:#fff}.details-card{min-height:292px}.empty-details{min-height:205px;display:grid;place-items:center;align-content:center;text-align:center;color:#71809a}.empty-details>svg{font-size:40px;color:#d8dee7;margin-bottom:10px}.empty-details b{color:#3b4860;font-size:13px}.empty-details p{max-width:270px;margin:8px 0;font-size:12px;line-height:1.45}.code-pill{display:inline-flex;margin-top:20px;border-radius:99px;padding:6px 9px;background:#fff0e9;color:#dc482a;font:900 10px var(--font-body)}.pickup-details h3{margin:10px 0 2px;font-size:25px}.pickup-details>p{margin:0;color:#728098;font-size:11px}.release-list{display:grid;gap:7px;margin:15px 0}.release-list>div{display:flex;align-items:center;gap:8px;padding:8px;border-radius:7px;background:#f9fbfa}.release-list i,.table-child i{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#e6f1fc;color:#2764a1;font-style:normal;font-size:9px;font-weight:900}.release-list span{display:grid;gap:2px;flex:1}.release-list b{font-size:11px}.release-list small{font-size:10px;color:#748097}.release-list em{border-radius:99px;padding:5px 7px;background:#e9f8ee;color:#11834f;font-size:9px;font-style:normal;font-weight:800}.complete{width:100%;height:43px}.pickup-message{margin:12px 0;color:#c9492b;font-size:12px}.queue-panel{margin-top:24px;padding:0 0 14px;overflow:hidden}.queue-head{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 14px 0}.queue-actions{display:flex;align-items:center;gap:10px;min-width:0}.export-button{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}.queue-tabs{display:flex;gap:8px}.queue-tabs button{height:43px;border:0;border-bottom:3px solid transparent;background:transparent;color:#35425a;font:800 12px var(--font-body);cursor:pointer}.queue-tabs button.active{border-color:#ff5d34;color:#ef4e2b}.queue-tabs button:disabled{opacity:.45;cursor:not-allowed}.queue-filters{display:flex;gap:8px;min-width:420px}.queue-filters label{height:39px}.queue-filters select{height:39px;min-width:135px;border:1px solid #d9dfe8;border-radius:7px;background:#fff;color:#34415a;font:700 11px var(--font-body);padding:0 8px}.queue-filters .app-dropdown-host{height:39px;min-width:135px}.queue-filters .app-dropdown-host select{width:100%;height:100%}.queue-count{margin:12px 14px;color:#36415a;font-size:12px;font-weight:800}.queue-panel table{min-width:850px}.queue-panel th{padding:12px 14px;background:#f9f8f5}.queue-panel td{padding:10px 14px}.table-child{display:flex;align-items:center;gap:8px}.table-child b{font-size:12px}.ticket{display:grid;gap:4px}.ticket>b{font-size:11px;color:#3b4860}.ticket a{display:inline-flex;align-items:center;gap:4px;color:#e84b2b;font:800 10px var(--font-body);text-decoration:none}.queue-status{display:inline-flex;border-radius:99px;padding:6px 9px;font-size:10px;font-weight:800}.queue-status.present{background:#fff3dd;color:#a56a00}.queue-status.completed{background:#e9f8ee;color:#11834f}.date-group td{padding:10px 14px!important;background:#f6f4ef;color:#46536a;font-size:11px;font-weight:900}.empty{text-align:center!important;padding:28px!important;color:#758096!important}@media(max-width:980px){.pickup-workspace{grid-template-columns:1fr}.queue-head{display:grid}.queue-actions{display:grid}.queue-filters{min-width:0;flex-wrap:wrap}.assisted{grid-template-columns:1fr 1fr}}@media(max-width:590px){.pickup-dashboard h1{font-size:35px}.pickup-metrics{grid-template-columns:1fr}.code-card,.details-card{padding:18px}.code-card form:first-of-type{display:grid}.code-card .solid-button{width:100%}.assist{align-items:flex-start;flex-wrap:wrap}.assisted{grid-template-columns:1fr}.queue-filters{display:grid}.queue-tabs{overflow:auto}.queue-tabs button{white-space:nowrap}}`;

function QueueRows({ items, queue, grouped }: { items: Child[]; queue: "PRESENT" | "COMPLETED"; grouped: boolean }) {
  return <>{items.map((child, index) => <Fragment key={child.attendanceId}>
    {grouped && (index === 0 || items[index - 1].serviceDate !== child.serviceDate) && <tr className="date-group"><td colSpan={7}>{dayLabel(child.serviceDate)}{child.serviceName ? ` · ${child.serviceName}` : ""}</td></tr>}
    <tr>
      <td data-label="#">{index + 1}</td>
      <td data-label="Child"><OperationalChild firstName={child.firstName} lastName={child.lastName} /></td>
      <td data-label="Class"><ClassBadge name={child.className} /></td>
      <td data-label="Guardian">{child.guardianName || "—"}</td>
      <td data-label="Pickup code"><span className="ticket"><b>{child.pickupCode || "—"}</b>{child.pickupTicketUrl && <a className="operational-ticket" href={child.pickupTicketUrl} target="_blank" rel="noreferrer"><FiDownload /> Ticket PDF</a>}</span></td>
      <td className="operational-time" data-label={queue === "PRESENT" ? "Checked in" : "Picked up"}>{stamp(queue === "PRESENT" ? child.checkedInAt : child.pickedUpAt)}</td>
      <td data-label="Status"><OperationalStatus status={queue === "PRESENT" ? "PRESENT" : "PICKED_UP"} /></td>

    </tr>
  </Fragment>)}</>;
}
