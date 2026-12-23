"use client";
import "../settings.css";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FiArrowLeft } from "react-icons/fi";
import { readTeacherSession } from "@/lib/session";
import { SundayServiceSettings } from "@/components/sunday-service-settings";
export default function SundaySchedulePage() {
  const [access,setAccess]=useState<boolean|null>(null);
  useEffect(()=>setAccess(readTeacherSession()?.accessLevel==="TPK_SUPER_ADMIN"),[]);
  return <section className="plan-page"><Link href="/account/settings"><FiArrowLeft/> Back to settings</Link><h1>Sunday schedule</h1>{access===null?<p>Checking access…</p>:access?<SundayServiceSettings/>:<p>Only Super Admins can change the Sunday schedule.</p>}</section>;
}
