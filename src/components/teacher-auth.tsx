"use client";

import { teacherCampuses } from "@/lib/teacher-campuses";

import { AppSelect } from "@/components/app-dropdown";
import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";
import { FiAlertCircle, FiArrowLeft, FiArrowRight, FiCheck, FiEye, FiEyeOff, FiLock, FiUser } from "react-icons/fi";
import { ParentPhotoSlider } from "@/components/parent-photo-slider";
import { ProfilePhotoEditor } from "@/components/profile-photo-editor";
import { apiBase, saveTeacherSession } from "@/lib/session";
import { teacherSessionFromResponse, validateTeacherSession } from "@/lib/teacher-session-lifecycle";

const steps = ["Your details", "Contact", "Security"];
const NIGERIA_COUNTRY_CODE = "+234";
type Props = { mode: "login" | "signup" };
type Values = { campusCode: string; gender: "" | "FEMALE" | "MALE"; firstName: string; lastName: string; birthDate: string; whatsappNumber: string; mobileNumber: string; email: string; residentialAddress: string; password: string; confirmPassword: string; whatsappConsent: boolean; profilePhoto: File | null };
const initial: Values = { campusCode: "", gender: "", firstName: "", lastName: "", birthDate: "", whatsappNumber: "", mobileNumber: "", email: "", residentialAddress: "", password: "", confirmPassword: "", whatsappConsent: false, profilePhoto: null };

/** Accept 080…, 809… and pasted +234… input, while retaining only the local 10 digits in the form. */
function normaliseNigerianSubscriber(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("234")) return digits.slice(3, 13);
  if (digits.startsWith("0")) return digits.slice(1, 11);
  return digits.slice(0, 10);
}

function toNigerianE164(value: string): string {
  const subscriber = normaliseNigerianSubscriber(value);
  return subscriber.length === 10 ? `${NIGERIA_COUNTRY_CODE}${subscriber}` : "";
}

function passwordStrength(password: string) {
  const score = [password.length >= 8, /[a-z]/.test(password), /[A-Z]/.test(password), /\d/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length;
  if (!password) return { score: 0, label: "Choose a password", hint: "Use 8+ characters with a mix of letters, numbers and symbols." };
  if (score <= 2) return { score, label: "Weak", hint: "Add upper-case letters, numbers or a symbol." };
  if (score === 3) return { score, label: "Fair", hint: "A little more variety will make this stronger." };
  if (score === 4) return { score, label: "Good", hint: "Add a symbol for the strongest password." };
  return { score, label: "Strong", hint: "This is a strong password." };
}

function BirthDateField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const initial = value ? value.split("-") : ["", "", ""];
  const [day, setDay] = useState(initial[2] || ""); const [month, setMonth] = useState(initial[1] || ""); const [year, setYear] = useState(initial[0] || "");
  const dayInput = useRef<HTMLInputElement>(null); const monthInput = useRef<HTMLInputElement>(null); const yearInput = useRef<HTMLInputElement>(null);
  const publish = (nextDay: string, nextMonth: string, nextYear: string) => {
    if (nextDay.length !== 2 || nextMonth.length !== 2 || nextYear.length !== 4) return onChange("");
    const candidate = `${nextYear}-${nextMonth}-${nextDay}`; const date = new Date(`${candidate}T00:00:00Z`);
    onChange(!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === candidate && candidate <= new Date().toISOString().slice(0, 10) ? candidate : "");
  };
  const digits = (input: string, length: number) => input.replace(/\D/g, "").slice(0, length);
  const publishFromInputs = (overrides: { day?: string; month?: string; year?: string } = {}) => {
    const nextDay = overrides.day ?? digits(dayInput.current?.value || "", 2);
    const nextMonth = overrides.month ?? digits(monthInput.current?.value || "", 2);
    const nextYear = overrides.year ?? digits(yearInput.current?.value || "", 4);
    publish(nextDay, nextMonth, nextYear);
  };
  useEffect(() => {
    // Safari can fill date fragments without emitting React input events. Read
    // those values once the browser has completed autofill so Continue reflects
    // what the teacher can actually see on screen.
    const syncAutofill = () => {
      const nextDay = digits(dayInput.current?.value || "", 2);
      const nextMonth = digits(monthInput.current?.value || "", 2);
      const nextYear = digits(yearInput.current?.value || "", 4);
      if (!nextDay && !nextMonth && !nextYear) return;
      setDay(nextDay); setMonth(nextMonth); setYear(nextYear); publish(nextDay, nextMonth, nextYear);
    };
    const early = window.setTimeout(syncAutofill, 100);
    const settled = window.setTimeout(syncAutofill, 700);
    return () => { window.clearTimeout(early); window.clearTimeout(settled); };
  // This needs to run only after the three native inputs have mounted.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Commit after React has accepted each date fragment. This also covers
    // browser autofill, which can populate the fields between input events.
    publish(day, month, year);
  }, [day, month, year]);
  return <div className="teacher-birth-date"><span>Date of birth</span><span className="teacher-date-fields"><input aria-label="Day of birth" autoComplete="bday-day" inputMode="numeric" maxLength={2} name="birthDay" onChange={(event) => { const next = digits(event.currentTarget.value, 2); setDay(next); publishFromInputs({ day: next }); if (next.length === 2) monthInput.current?.focus(); }} placeholder="DD" ref={dayInput} value={day} /><input aria-label="Month of birth" autoComplete="bday-month" inputMode="numeric" maxLength={2} name="birthMonth" onChange={(event) => { const next = digits(event.currentTarget.value, 2); setMonth(next); publishFromInputs({ month: next }); if (next.length === 2) yearInput.current?.focus(); }} placeholder="MM" ref={monthInput} value={month} /><input aria-label="Year of birth" autoComplete="bday-year" inputMode="numeric" maxLength={4} name="birthYear" onChange={(event) => { const next = digits(event.currentTarget.value, 4); setYear(next); publishFromInputs({ year: next }); }} placeholder="YYYY" ref={yearInput} value={year} /></span><small>Enter day, month, then year.</small></div>;
}

export function TeacherAuth({ mode }: Props) {
  const signup = mode === "signup";
  const [step, setStep] = useState(0); const [values, setValues] = useState<Values>(initial);
  const signupFormRef = useRef<HTMLFormElement>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState("");
  const update = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }));
  const required = [["campusCode", "gender", "firstName", "lastName", "birthDate"], ["whatsappNumber", "email", "residentialAddress"], ["password", "confirmPassword"]] as const;
  const contactNumbersAreValid = Boolean(toNigerianE164(values.whatsappNumber)) && (!values.mobileNumber || Boolean(toNigerianE164(values.mobileNumber)));
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim());
  const matchingPassword = values.password.length >= 8 && values.password === values.confirmPassword;
  const canContinue = signup && required[step].every((key) => Boolean(typeof values[key] === "string" ? values[key].trim() : values[key])) && (step !== 1 || (contactNumbersAreValid && validEmail)) && (step !== 2 || matchingPassword);
  const strength = passwordStrength(values.password);


  useEffect(() => {
    if (signup) return;
    if (new URLSearchParams(window.location.search).has("reset")) setMessage("Password updated. Sign in with your new password.");
    let cancelled = false;
    // Verify the saved token with the server; a stale browser record is not a sign-in.
    void validateTeacherSession().then(session => {
      if (session && !cancelled) { window.location.replace(session.accessLevel === "EVENT_VOLUNTEER" ? "/account/event-volunteer" : "/account/overview"); }
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [signup]);

  useEffect(() => {
    if (!signup) return;
    // Browser password/address managers can fill native inputs after hydration
    // without dispatching input/change. Keep React state in sync so validation,
    // disabled buttons and the submitted record agree with the visible form.
    const syncAutofill = () => {
      const form = signupFormRef.current;
      if (!form) return;
      const read = (name: string) => String(new FormData(form).get(name) || "").trim();
      const filled = {
        firstName: read("firstName"), lastName: read("lastName"),
        whatsappNumber: normaliseNigerianSubscriber(read("whatsappNumber")),
        mobileNumber: normaliseNigerianSubscriber(read("mobileNumber")),
        email: read("email"), residentialAddress: read("street-address"),
        password: read("password"), confirmPassword: read("confirmPassword"),
      };
      if (!Object.values(filled).some(Boolean)) return;
      setValues((current) => ({ ...current, ...Object.fromEntries(Object.entries(filled).filter(([, value]) => value)) }));
    };
    const early = window.setTimeout(syncAutofill, 100);
    const settled = window.setTimeout(syncAutofill, 700);
    return () => { window.clearTimeout(early); window.clearTimeout(settled); };
  }, [signup]);

  function continueSignup() {
    const form = signupFormRef.current;
    if (!form) return;
    setError("");
    const formData = new FormData(form);
    const read = (name: string) => String(formData.get(name) || "").trim();
    if (step === 0) {
      /* Safari/mobile autofill can paint the visible date fields without
         updating React’s controlled value. Use the current state as a
         fallback so the button validates what the teacher actually entered. */
      const stateDate = values.birthDate.split("-");
      const day = (read("birthDay") || stateDate[2] || "").replace(/\D/g, "").slice(0, 2);
      const month = (read("birthMonth") || stateDate[1] || "").replace(/\D/g, "").slice(0, 2);
      const year = (read("birthYear") || stateDate[0] || "").replace(/\D/g, "").slice(0, 4);
      const candidate = `${year}-${month}-${day}`;
      const date = new Date(`${candidate}T00:00:00Z`);
      const birthDate = day.length === 2 && month.length === 2 && year.length === 4 && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === candidate && candidate <= new Date().toISOString().slice(0, 10) ? candidate : "";
      const gender = (read("gender") || values.gender).toUpperCase() as Values["gender"];
      const next = { ...values, campusCode: read("campusCode") || values.campusCode, gender, firstName: read("firstName") || values.firstName, lastName: read("lastName") || values.lastName, birthDate };
      setValues(next);
      if (!next.campusCode) { setError("Choose the TPK campus where you serve."); return; }
      if (!next.gender || !next.firstName || !next.lastName || !birthDate) { setError("Choose a gender and complete your name and date of birth to continue."); return; }
    }
    if (step === 1) {
      const next = { ...values, whatsappNumber: normaliseNigerianSubscriber(read("whatsappNumber")), mobileNumber: normaliseNigerianSubscriber(read("mobileNumber")), email: read("email"), residentialAddress: read("street-address") };
      setValues(next);
      if (!toNigerianE164(next.whatsappNumber) || (next.mobileNumber && !toNigerianE164(next.mobileNumber)) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next.email) || !next.residentialAddress) { setError("Complete your contact details with a valid email and Nigerian phone number to continue."); return; }
    }
    setStep((current) => Math.min(2, current + 1));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      let response: Response;
      if (signup) {
        const whatsappNumber = toNigerianE164(values.whatsappNumber);
        const mobileNumber = values.mobileNumber ? toNigerianE164(values.mobileNumber) : "";
        if (!whatsappNumber || (values.mobileNumber && !mobileNumber)) throw new Error("Enter a valid Nigerian phone number with 10 digits after +234.");
        const registrationValues = { ...values, whatsappNumber, mobileNumber };
        const form = new FormData();
        const inviteCode=new FormData(event.currentTarget).get("inviteCode");
        if(inviteCode) form.set("inviteCode",inviteCode);
        Object.entries(registrationValues).forEach(([key, value]) => { if (key !== "profilePhoto" && value) form.append(key, value instanceof File ? value : String(value)); });
        if (values.profilePhoto) form.append("profilePhoto", values.profilePhoto);
        response = await fetch(`${apiBase}/api/teachers/register`, { method: "POST", body: form });
        const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.error?.message || data.error || "The TPK service could not complete that request.");
        window.location.assign("/teacher/login?registered=1");
        return;
      } else {
        // Read both native fields together, including values filled by a password manager.
        const fields=new FormData(event.currentTarget);
        response = await fetch(`${apiBase}/api/teachers/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: String(fields.get("identifier")||"").trim(), password: fields.get("password") }) });
      }
      const payload = await response.json().catch(() => ({}));
      const data = payload?.data?.teacher ? payload.data : payload;
      const errorMessage = typeof payload?.error === "string" ? payload.error : payload?.error?.message;
      if (response.status===401) throw new Error("Those details didn’t match. Try your registered email, or choose Forgot password to reset it.");
      if (!response.ok) throw new Error(errorMessage || "The TPK sign-in service is temporarily unavailable.");
      if (!data?.teacher || !data?.sessionToken) throw new Error("The TPK sign-in service returned an incomplete session. Please try again.");
      saveTeacherSession({ ...teacherSessionFromResponse(data, data.sessionToken), lastActivityAt: Date.now() });

      window.location.replace(data.teacher.accessLevel === "EVENT_VOLUNTEER" ? "/account/event-volunteer" : "/account/overview");
    } catch (reason) { const message = reason instanceof Error ? reason.message : ""; setError(/failed to fetch|load failed|networkerror/i.test(message) ? "The TPK sign-in service cannot be reached right now. Please try again shortly or contact a Super Admin." : (message || "Please try again.")); } finally { setBusy(false); }
  }
  const field = (key: keyof Values, label: string, type = "text", autoComplete?: string) => <label htmlFor={`teacher-${key}`}>{label}<input autoComplete={autoComplete} id={`teacher-${key}`} name={key} type={type} value={typeof values[key] === "string" ? values[key] : ""} onChange={(event) => update(key, event.currentTarget.value as never)} onInput={(event) => update(key, event.currentTarget.value as never)} required /></label>;
  const phoneField = (key: "whatsappNumber" | "mobileNumber", label: string, helper?: string) => <label htmlFor={`teacher-${key}`}>{label}<span className="teacher-phone-control"><AppSelect aria-label="Country code" className="teacher-country-select" defaultValue="NG"><option value="NG">NG +234</option></AppSelect><input autoComplete="tel-national" id={`teacher-${key}`} inputMode="numeric" maxLength={10} name={key} placeholder="809 866 6128" required={key === "whatsappNumber"} type="tel" value={normaliseNigerianSubscriber(values[key])} onChange={(event) => update(key, normaliseNigerianSubscriber(event.currentTarget.value))} onInput={(event) => update(key, normaliseNigerianSubscriber(event.currentTarget.value))} /></span>{helper && <small>{helper}</small>}</label>;

  return <div className={`teacher-auth-page ${signup ? "joining" : "returning"}`}>{signup?<ParentPhotoSlider audience="teacher" />:<div className="tpk-sunrise"><span>TPK Global</span><i aria-hidden="true"/></div>}<section className="teacher-auth-main">
    <header className="teacher-auth-top"><Link href="/"><FiArrowLeft /> Home</Link><span>Teacher portal</span></header>
    {signup && <nav className="teacher-auth-progress" aria-label="Teacher registration progress">{steps.map((label, index) => <span className={index < step ? "done" : index === step ? "active" : ""} key={label}><i>{index < step ? <FiCheck /> : index + 1}</i>{label}</span>)}</nav>}
    <section className="teacher-auth-card"><h1>{signup ? "Join the TPK team" : "Welcome back"}</h1><p className="teacher-auth-intro">{signup ? ["Choose your campus and enter your details.", "Add your contact details.", "Set a password for your teacher account."][step] : "Use your registered email or the WhatsApp number on your profile."}</p>
      <form className="teacher-auth-form" onSubmit={submit} ref={signup ? signupFormRef : undefined}>{signup ? <>
        {step === 0 && <><div className="teacher-photo-row"><ProfilePhotoEditor value={values.profilePhoto} onChange={(profilePhoto) => update("profilePhoto", profilePhoto)} /></div><div className="teacher-field-label">
          <span>Campus</span>
          <AppSelect aria-label="Campus" name="campusCode" required value={values.campusCode} onChange={event=>update("campusCode", event.target.value)}>
            <option value="" disabled>Choose your campus</option>
            {Object.entries(teacherCampuses).map(([code, label]) => (
              <option key={code} value={code}>{label}</option>
            ))}
          </AppSelect>
        </div><div className="teacher-field-label"><span>Gender</span><AppSelect aria-label="Gender" name="gender" required value={values.gender} onChange={event => update("gender", event.target.value as Values["gender"])}><option value="" disabled>Select gender</option><option value="FEMALE">Female</option><option value="MALE">Male</option></AppSelect></div><div className="teacher-auth-grid">{field("firstName", "First name", "text", "given-name")}{field("lastName", "Last name", "text", "family-name")}</div><div className="teacher-birth-date-row"><BirthDateField value={values.birthDate} onChange={(birthDate) => update("birthDate", birthDate)} /></div></>}
        {step === 1 && <>{phoneField("whatsappNumber", "WhatsApp Number", "Enter the 10 Nigerian digits after +234.")}<label className="teacher-wa-consent"><input type="checkbox" checked={values.whatsappConsent} onChange={(event) => update("whatsappConsent", event.currentTarget.checked)} /><span>I agree to receive ministry-related WhatsApp messages from TribePetra Kids. I can change this in Settings at any time.</span></label>{phoneField("mobileNumber", "Mobile Number", "Leave blank if same as WhatsApp number.")}{field("email", "Email Address", "email", "email")}<label htmlFor="teacher-residentialAddress">House Address<textarea autoComplete="street-address" id="teacher-residentialAddress" name="street-address" required value={values.residentialAddress} onChange={(event) => update("residentialAddress", event.currentTarget.value)} onInput={(event) => update("residentialAddress", event.currentTarget.value)} placeholder="House number, street, area, city" /><small>Your saved browser address can be autofilled here.</small></label></>}
        {step === 2 && <><label>Admin invitation code (optional)<input name="inviteCode" inputMode="numeric" autoComplete="one-time-code" placeholder="Only for invited admins" /></label><label htmlFor="teacher-password">Password<span className="teacher-password-field"><input autoComplete="new-password" id="teacher-password" minLength={8} name="password" type={showPassword ? "text" : "password"} required value={values.password} onChange={(event) => update("password", event.currentTarget.value)} onInput={(event) => update("password", event.currentTarget.value)} /><button aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((shown) => !shown)} type="button">{showPassword ? <FiEyeOff /> : <FiEye />}</button></span><span aria-live="polite" className={`password-strength strength-${strength.score}`}><span className="password-strength-track"><i style={{ width: `${strength.score * 20}%` }} /></span><b>{strength.label}</b><small>{strength.hint}</small></span></label><label htmlFor="teacher-confirmPassword">Confirm Password<input autoComplete="new-password" id="teacher-confirmPassword" minLength={8} name="confirmPassword" type={showPassword ? "text" : "password"} required value={values.confirmPassword} onChange={(event) => update("confirmPassword", event.currentTarget.value)} onInput={(event) => update("confirmPassword", event.currentTarget.value)} />{values.confirmPassword && <small className={values.confirmPassword === values.password ? "password-match" : "password-mismatch"}>{values.confirmPassword === values.password ? "Passwords match." : "Passwords do not match yet."}</small>}</label></>}
        <div className={`teacher-auth-actions${step > 0 ? " has-back" : ""}`}>{step > 0 && <button className="teacher-auth-secondary" type="button" onClick={() => setStep((current) => current - 1)}><FiArrowLeft /> Back</button>}{step < 2 ? <button className="teacher-auth-submit" disabled={busy} type="button" onClick={continueSignup}>Continue <FiArrowRight /></button> : <button className="teacher-auth-submit" disabled={busy || !canContinue} type="submit">{busy ? "Creating account..." : "Create account"}</button>}</div>
        </> : <>
          <label htmlFor="teacher-identifier">Email or WhatsApp number
            <span className="login-field">
              <FiUser aria-hidden />
              <input placeholder="Email or phone number" autoComplete="username" id="teacher-identifier" name="identifier"
                required autoCapitalize="none" spellCheck={false} />
            </span>
          </label>
          <div className="login-password">
            <div className="login-password-label">
              <label htmlFor="teacher-login-password">Password</label>
              <Link className="forgot-password" href="/teacher/forgot-password">Forgot password?</Link>
            </div>
            <span className="teacher-password-field login-field">
              <FiLock aria-hidden />
              <input placeholder="Enter password" autoComplete="current-password" id="teacher-login-password" name="password"
                type={showPassword ? "text" : "password"} required autoCapitalize="none" spellCheck={false} />
              <button aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(shown => !shown)} type="button">
                {showPassword ? <FiEyeOff /> : <FiEye />}
              </button>
            </span>
          </div>
          <button className="teacher-auth-submit teacher-login-submit" disabled={busy} type="submit">
            {busy ? "Signing in…" : "Sign in"}<FiArrowRight aria-hidden />
          </button>
        </>}
        {error && <p className="teacher-auth-error" role="alert"><FiAlertCircle /><span>{error}</span></p>}{message && <p className="teacher-auth-message" role="status"><FiCheck /><span>{message}</span></p>}
      </form><p className="teacher-auth-switch">{signup ? "Already registered?" : "Need an account?"} <Link href={signup ? "/teacher/login" : "/teacher/sign-up"}>{signup ? "Sign in" : "Register"}</Link></p>
    </section>
  </section></div>;
}
