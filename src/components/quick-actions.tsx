"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FiArrowUpRight, FiCalendar, FiChevronRight, FiClock, FiPhoneCall, FiSearch, FiUserPlus } from "react-icons/fi";
import type { IconType } from "react-icons";
import { apiBase, authHeaders, readTeacherSession } from "@/lib/session";
import { readActiveService } from "@/lib/active-service";
import { FindChildDialog } from "./dashboard-quick-views";

export function QuickActions() {
  const session = readTeacherSession();
  const superAdmin = session?.accessLevel === "TPK_SUPER_ADMIN";
  const [canAssistedCheckIn, setCanAssistedCheckIn] = useState(false);
  const [findingChild, setFindingChild] = useState(false);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const check = async () => {
      try {
        const active = readActiveService();
        const current = active?.id
          ? { id: active.id }
          : await fetch(`${apiBase}/api/v1/service-sessions/current`, { headers: authHeaders(session) }).then((response) => response.json()).then((body) => body.success ? body.data : null);
        if (!current?.id) return;
        const response = await fetch(`${apiBase}/api/v1/check-ins?serviceSessionId=${current.id}`, { headers: authHeaders(session) });
        const body = await response.json();
        if (!cancelled) setCanAssistedCheckIn(Boolean(body.success && body.data?.canAssistedCheckin));
      } catch { if (!cancelled) setCanAssistedCheckIn(false); }
    };
    void check();
    return () => { cancelled = true; };
  }, [session?.staffUserId, session?.sessionToken]);
  const actions: Array<[string, string, string, IconType]> = [
    ...(canAssistedCheckIn ? [["Assist a check-in", "Open the desk check-in form", "/account/check-in/assisted", FiUserPlus] as [string, string, string, IconType]] : []),
    ["Find a child", "Search live child records", "/account/children", FiSearch],
    ["Start a pick-up", "Verify a child’s collector", "/account/pick-up", FiArrowUpRight],
    [superAdmin ? "View follow-ups" : "My follow-ups", "Review children needing care", "/account/relations", FiPhoneCall],
    ...(superAdmin ? [["Manage roster", "Plan upcoming team duties", "/account/roster", FiClock] as [string, string, string, IconType]] : []),
    ...(superAdmin ? [
      ["Register children", "Add profiles without checking in", "/account/children/register", FiUserPlus] as [string, string, string, IconType],
      ["Sunday schedule", "Set service times and theme", "/account/settings/sunday-schedule", FiCalendar] as [string, string, string, IconType],
    ] : []),
  ];
  return <><section className="panel actions-panel"><div className="panel-heading"><div><h2>Quick actions</h2></div></div><div className="action-list">{actions.map(([title, subtitle, href, Icon]) => href === "/account/children" ? <button type="button" key={title} onClick={() => setFindingChild(true)}><Icon /><span><b>{title}</b><small className="action-hint">{subtitle}</small></span><FiChevronRight /></button> : <Link href={href} key={title}><Icon /><span><b>{title}</b><small className="action-hint">{subtitle}</small></span><FiChevronRight /></Link>)}</div></section>{findingChild && <FindChildDialog close={() => setFindingChild(false)} />}</>;
}
