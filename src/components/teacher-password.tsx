"use client";
import { useEffect, useState, type FormEvent } from "react";
import { apiBase, authHeaders, clearTeacherSession } from "@/lib/session";

type Mode = "issue-reset" | "reset-password" | "change-password";

export function TeacherPassword({mode}:{mode:Mode}) {
  const issue = mode === "issue-reset";
  const reset = mode === "reset-password";
  const [email,setEmail] = useState("");
  const [code,setCode] = useState("");
  const [recipient,setRecipient] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [mail,setMail]=useState(false);
  const [retryAt,setRetryAt]=useState(0);
  const [now,setNow]=useState(Date.now);
  const [notice,setNotice]=useState("");
  const first = reset && !email;
  useEffect(()=>{
    if(!retryAt)return;
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>window.clearInterval(timer);
  },[retryAt]);
  async function requestCode(address:string) {
    const response=await fetch(apiBase+"/api/teachers/email-code",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:address})
    });
    const result=await response.json();
    if(!response.ok)throw new Error("Email recovery is temporarily unavailable. Please try again.");
    setMail(Boolean(result.enabled));
    setEmail(address);
    setNow(Date.now());
    setRetryAt(Date.now()+60000);
    setNotice(result.enabled?"If this email belongs to an active TPK account, a code will be sent. Check your spam folder too.":"Ask an authorised Super Admin to verify your identity and share a code privately.");
  }
  async function resendCode() {
    if(busy||Date.now()<retryAt)return;
    setBusy(true);setError("");setNotice("");
    try { await requestCode(email); }
    catch { setError("We couldn’t request a code. Please try again."); }
    finally { setBusy(false); }
  }
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    setError("");
    if(first) {
      const address=String(values.get("email")).trim();
      setBusy(true);
      try { await requestCode(address); }
      catch { setError("We couldn’t request a code. Please try again."); }
      finally {setBusy(false);}
      return;
    }
    if(!issue && values.get("password")!==values.get("confirm")) {
      setError("The new passwords don’t match."); return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiBase}/api/teachers/${mode}`,{
        method:"POST",headers:{"Content-Type":"application/json",...(!reset ? authHeaders() : {})},
        body: JSON.stringify({email:email || values.get("email"),currentPassword:values.get("currentPassword"),code:values.get("code"),password:values.get("password")})
      });
      const result = await response.json();
      if(!response.ok) throw new Error(typeof result.error==="string" ? result.error : "Please try again.");
      if(issue && result.code) { setRecipient(String(values.get("email"))); setCode(result.code); form.reset(); return; }
      if(!result.changed) throw new Error("We couldn’t confirm the password change. Please try again.");
      clearTeacherSession();
      window.location.replace("/teacher/login?reset=1");
    } catch(e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally {setBusy(false);}
  }
  if(code) return <div className="key-form" role="status"><h3>One-time code for {recipient}</h3><strong>{code}</strong>
    <p>Share privately with the verified teacher. This code expires in 15 minutes or after five incorrect attempts.</p>
    <button onClick={()=>setCode("")}>Hide code</button></div>;
  return <form className="key-form" key={String(first)} onSubmit={submit}>
    <h2>{issue?"Help a teacher sign in":first?"Forgot password?":reset?"Choose a new password":"Change my password"}</h2>
    <p>{issue?"Verify the person in person or by calling their number on file. Issue a code only for another account in this campus. A Global Admin reset must be issued by a different Global Admin.":first?"Enter the email on your teacher profile. You’ll need a one-time code.":reset&&mail?"Check your email for a one-time code. If it doesn’t arrive, contact your administrator.":reset?"Ask an authorised Super Admin to verify your identity and share a code privately. No email will be sent.":"You’ll sign in again on all devices after saving."}</p>
    {(first||issue)&&<label>{issue?"Teacher’s email":"Sign-in email"}<input required type="email" name="email" autoComplete={issue?"off":"username"}/></label>}
    {reset&&!first&&<><p>{email} <button type="button" onClick={()=>{setEmail("");setError("");setNotice("");setRetryAt(0)}}>Change email</button></p>
      {notice&&<p role="status">{notice}</p>}
      <label>One-time code<input type="text" required autoComplete="one-time-code" maxLength={32} name="code"/></label></>}
    {!reset&&!issue&&<label>Your current password<input type="password" required name="currentPassword" autoComplete="current-password"/></label>}
    {!first&&!issue&&<><label>New password<input required type="password" minLength={10} name="password" placeholder="At least 10 characters" autoComplete="new-password"/></label>
      <label>Confirm new password<input required type="password" minLength={10} name="confirm" autoComplete="new-password"/></label></>}
    {issue&&<label><input required type="checkbox"/> I’ve verified this teacher’s identity.</label>}
    {error&&<p role="alert">{error}</p>}
    <button type="submit" disabled={busy}>{busy?"Please wait…":first?"Continue":issue?"Create one-time code":"Save new password"}</button>
    {reset&&!first&&mail&&<button type="button" disabled={busy||now<retryAt} onClick={resendCode}>
      {now<retryAt?"Resend code in "+Math.ceil((retryAt-now)/1000)+"s":"Resend code"}
    </button>}
  </form>;
}
