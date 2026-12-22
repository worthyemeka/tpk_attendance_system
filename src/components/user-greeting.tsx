"use client";

import { useEffect, useState } from "react";
import { RoleBadge } from "./role-badge";
import { readTeacherSession } from "@/lib/session";

type Teacher = { firstName: string; title: "Auntie" | "Uncle" | "Min." | ""; accessLevel?: string };
const fallbackTeacher: Teacher = { firstName: "there", title: "" };
function timeGreeting(hour: number) { return hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening"; }

export function UserGreeting() {
  const [hour, setHour] = useState(9);
  const [teacher, setTeacher] = useState<Teacher>(fallbackTeacher);

  useEffect(() => {
    const update = () => setHour(Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", hourCycle: "h23" }).format(new Date())));
    update();
    const profile = readTeacherSession(); if (profile?.firstName) setTeacher(profile);
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return <span>Good {timeGreeting(hour).toLowerCase()}, {[teacher.title, teacher.firstName].filter(Boolean).join(" ")}{teacher.accessLevel && <RoleBadge person={teacher}/>}</span>;
}
