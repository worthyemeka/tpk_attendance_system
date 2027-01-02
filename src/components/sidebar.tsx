"use client";

import { teacherCampuses } from "@/lib/teacher-campuses";
import { RoleBadge } from "./role-badge";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  FiBarChart2,
  FiGlobe, FiMapPin,
  FiCalendar,
  FiBookOpen,
  FiCheckSquare,
  FiChevronRight,
  FiClock,
  FiGrid,
  FiGift,
  FiLogOut,
  FiMoreHorizontal,
  FiRepeat,
  FiHome,
  FiSettings,
  FiShield,
  FiUser,
  FiUserCheck,
  FiUsers,
  FiX,
} from "react-icons/fi";
import {
  apiBase,
  openCampus,
  authHeaders,
  mediaUrl,
  clearTeacherSession,
  readTeacherSession,
  teacherSessionChangedEvent,
  type TeacherSession,
} from "@/lib/session";
import { subscribeToActiveService, type ActiveService } from "@/lib/active-service";
import { NotificationBell } from "@/components/notification-bell";
import "./sidebar-refinement.css";
import { LuDoorOpen, LuPresentation, LuSchool, LuShieldCheck } from "react-icons/lu";



type Item = readonly [string, string, typeof FiGrid];
const sundayLinks: readonly Item[] = [
  ["Overview", "/account/overview", FiGrid],
  ["Check-In", "/account/check-in", FiCheckSquare],
  ["Pick-Up", "/account/pick-up", FiLogOut],
  ["Classrooms", "/account/classrooms", LuSchool],
];
const teamLink: Item = ["Team", "/account/team", FiUsers];
const peopleLinks: readonly Item[] = [
  ["Children", "/account/children", FiUser],
  ["Guardians", "/account/guardians", FiUserCheck],
  ["Families", "/account/families", FiUsers],
  teamLink,
];
const superMinistry: readonly Item[] = [
  ["Friendship Sunday", "/account/friendship", FiGift],
  ["Events & Conferences", "/account/events", FiCalendar],
  ["Teacher Check-In", "/account/teacher-check-in", FiCheckSquare],
  ["Team & Roster", "/account/roster", FiClock],
  ["Classes & Curriculum", "/account/classes", FiBookOpen],
  ["Reports", "/account/reports", FiBarChart2],
  ["Transfers", "/account/transfers", FiRepeat],
];
const adminMinistry: readonly Item[] = [
  ["Friendship Sunday", "/account/friendship", FiGift],
  ["Events & Conferences", "/account/events", FiCalendar],
  ["Teacher Check-In", "/account/teacher-check-in", FiCheckSquare],
  ["My Roster", "/account/roster", FiClock],
  ["Classes & Curriculum", "/account/classes", FiBookOpen],
];
const discussionPages: readonly Item[] = [
  ["Classrooms", "/account/discussions/classrooms", LuSchool],
  ["Assembly", "/account/discussions/assembly", LuPresentation],
  ["Head of Service", "/account/discussions/head-of-service", LuShieldCheck],
  ["Door & Attendance", "/account/discussions/attendance", LuDoorOpen],
];
function initials(session: TeacherSession) {
  return (
    `${session.firstName?.[0] || ""}${session.lastName?.[0] || ""}`.toUpperCase() ||
    "TP"
  );
}
function Group({
  title,
  items,
  onNavigate,
  replace = false,
}: {
  title: string;
  items: readonly Item[];
  onNavigate?: () => void;
  replace?: boolean;
}) {
  const pathname = usePathname();
  if (!items.length) return null;
  return (
    <section className="side-group">
      {title && <p className="side-label">{title}</p>}
      {items.map(([label, href, Icon]) => (
        <Link
          key={label}
          href={href}
          replace={replace}
          onClick={onNavigate}
          className={pathname === href || (href !== "/account/global" && pathname.startsWith(href + "/")) ? "active" : ""}
          aria-current={pathname === href ? "page" : undefined}
          title={label}
        >
          <i className="side-icon">
            <Icon />
          </i>
          <span>{label}</span>
        </Link>
      ))}
    </section>
  );
}

export function Sidebar({hidden=[]}:{hidden?:string[]} = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const [session, setSession] = useState<TeacherSession | null>(null);
  const [open, setOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const [section, setSection] = useState<string | null>(null);
  const [mobileNavScrolled, setMobileNavScrolled] = useState(false);
  const [activeService, setActiveService] = useState<ActiveService | null>(null);

  const [profileImageFailed, setProfileImageFailed] = useState(false);
  const dockRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const dismissSection = (restoreFocus = true) => {
    setSection(null);
    if (restoreFocus) dockRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus({ preventScroll: true });
  };
  const showSection = (name: string) => setSection(current => current === name ? null : name);
  useEffect(() => {
    if (!section) return;
    panelRef.current?.querySelector<HTMLAnchorElement>("nav a")?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!dockRef.current?.contains(target) && !panelRef.current?.contains(target)) setSection(null);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setSection(null);
      dockRef.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus({ preventScroll: true });
    };
    const resize = () => {
      if (!window.matchMedia("(max-width: 960px)").matches) setSection(null);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", keydown);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", keydown);
      window.removeEventListener("resize", resize);
    };
  }, [section]);
  useEffect(() => {
    const refreshSession = () => { setSession(readTeacherSession()); setProfileImageFailed(false); };
    const onStorage = (event: StorageEvent) => { if (event.key === "tpk-teacher" || event.key === null) refreshSession(); };
    refreshSession();
    window.addEventListener(teacherSessionChangedEvent, refreshSession);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(teacherSessionChangedEvent, refreshSession);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  useEffect(() => subscribeToActiveService(setActiveService), []);
  useEffect(() => {
    const update = () => setMobileNavScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);
  useEffect(() => {
    setSection(null);
    setOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!open) return;
    accountMenuRef.current?.querySelector<HTMLAnchorElement>(".profile-menu a")?.focus({ preventScroll: true });
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) setOpen(false);
    };
    const dismissWithEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      accountTriggerRef.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissWithEscape, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissWithEscape, true);
    };
  }, [open]);
  if (!session) return null;
  const superAdmin = session.accessLevel === "TPK_SUPER_ADMIN";
  const globalLinks = superAdmin && session.globalAdmin && <>
    <Group title="Global Workspace" items={[["Global overview", "/account/global", FiGlobe], ["All teachers", "/account/global/teachers", FiUsers], ["Admin Control", "/account/global/admin-control", FiShield]]} onNavigate={()=>setSection(null)}/>
    <section className="side-group">
      <p className="side-label">Campuses</p>
      {Object.entries(teacherCampuses).map(([code, name])=>
        <a key={code} aria-current={session.campusCode===code ? "location" : undefined} style={session.campusCode===code ? {fontWeight:750,boxShadow:"inset 3px 0 #ffca40"} : undefined} href="/account/overview" onClick={event=>{event.preventDefault();setSection(null);openCampus(code);}}>
          <i className="side-icon"><FiMapPin/></i><span>{name}</span>

        </a>)}
    </section>
  </>;
  const followUpLead = session.accessLevel === "TPK_FOLLOW_UP_ADMIN";
  async function signOut() {
    try {
      await fetch(`${apiBase}/api/teachers/logout`, {
        method: "POST",
        headers: authHeaders(session),
      });
    } finally {
      clearTeacherSession();
      router.replace("/teacher/login");
    }
  }
  const followUp: Item = [superAdmin || followUpLead ? "Relations & Follow-Up" : "My Follow-Ups", "/account/relations", FiUserCheck];
  const account: Item[] = [["My profile", "/account/profile", FiUser], ["Settings", "/account/settings", FiSettings]];
  const peopleDirectoryVisible = session.accessLevel !== "EVENT_VOLUNTEER";
  const shown = ([,href]:Item) => !hidden.includes(href.slice("/account/".length));
  const sunday = sundayLinks.filter(shown);
  const people = (peopleDirectoryVisible ? peopleLinks : [teamLink]).filter(shown);
  const discussionsShown = discussionPages.filter(shown);
  const ministry = (superAdmin ? superMinistry : adminMinistry).filter(shown);
  const sections = [
    { name:"Sunday", Icon:FiCalendar, links:sunday.slice(1) },
    { name:"People", Icon:FiUsers, links:peopleDirectoryVisible ? [...people, followUp].filter(shown) : people },
    { name:"Ministry", Icon:FiBookOpen, links:ministry },
    { name:"More", Icon:FiMoreHorizontal, links:account },
  ].filter(group=>group.links.length);
  const current = sections.find(group => group.name === section);
  const discussions = pathname.startsWith("/account/discussions");
  const matches = ([, href]: Item) => pathname === href || pathname.startsWith(href + "/");
  const closeMobileNav = () => setSection(null);
  return (
    <>
      <div className={`mobile-nav-bar${mobileNavScrolled ? " is-scrolled" : ""}`}>
        <Link className="mobile-tpk-mark" href="/account/overview">
          <Image src="/brand/tpk-logo.png" alt="" width={42} height={42} priority />
          TribePetra Kids
        </Link>
        <div className="mobile-nav-actions">
          <NotificationBell serviceSessionId={activeService?.id} />
          <Link className="dock-profile" href="/account/profile" aria-label="My profile">{initials(session)}</Link>
        </div>
      </div>
      <nav ref={dockRef} className="tpk-dock" style={{gridTemplateColumns:`repeat(${sections.length+1},minmax(0,1fr))`}} aria-label="Dashboard sections">
        <Link href="/account/overview" onClick={closeMobileNav} aria-current={pathname === "/account/overview" ? "page" : undefined}><FiHome/>Home</Link>
        {sections.map(({name, Icon, links}) => (
          <button key={name} type="button" aria-expanded={section === name} aria-controls={section === name ? "mobile-navigation-panel" : undefined}
            className={links.some(matches) || (name === "More" && (discussions || pathname.startsWith("/account/global"))) ? "current-section" : ""}
            onClick={() => showSection(name)}><Icon/>{name}</button>
        ))}
      </nav>
      {current && <section ref={panelRef} id="mobile-navigation-panel" className="mobile-nav-panel" aria-label={current.name}>
        <header><div><span>Dashboard navigation</span><h2>{current.name}</h2></div>
          <button type="button" aria-label="Close navigation" onClick={() => dismissSection()}><FiX /></button>
        </header>
        <nav aria-label={current.name}>
          {current.name === "More" && globalLinks}
          {peopleDirectoryVisible && current.name === "More" && <Group title="Discussions" items={discussionsShown} onNavigate={closeMobileNav} />}
          <Group title={current.name === "More" ? "Account" : ""} items={current.links} onNavigate={closeMobileNav} />
        </nav>
        {current.name === "More" && <button className="mobile-nav-signout" type="button" onClick={signOut}><FiLogOut/> Sign out</button>}
      </section>}
      <aside className="sidebar" id="dashboard-navigation">
        <div className="sidebar-scroll">
          <Link className="brand" href="/account/overview">
            <span className="brand-logos">
            <Image
              src="/brand/petra-logo.jpg"
              alt="Petra Church"
              width={54}
              height={54}
              className="petra-logo"
              priority
            />
              <Image
                src="/brand/tpk-logo.png"
                alt="TribePetra Kids"
                width={76}
                height={76}
                className="tpk-logo"
                priority
              />
            </span>
            <span className="brand-copy"><small>TribePetra Kids</small></span>
          </Link>
          <nav aria-label="Dashboard navigation">
            {globalLinks}
            <Group title="Sunday" items={sunday} />
            <Group title="People" items={people} />
            <Group title={superAdmin ? "Ministry" : "My Ministry"} items={ministry} />
            {peopleDirectoryVisible && <>
              <Group title="Follow-up" items={[followUp].filter(shown)} />
              <Group title="Discussions" items={discussionsShown} />
            </>}
            <section className="side-group settings-link">
              <Link href="/account/settings" title="Settings" className={pathname.startsWith("/account/settings") ? "active" : ""} onClick={closeMobileNav}>
                <i className="side-icon">
                  <FiSettings />
                </i>
                <span>Settings</span>
              </Link>
            </section>
          </nav>
        </div>
        <div className="sidebar-bottom">
          <div className={`sidebar-footer-wrap${open ? " account-open" : ""}`} ref={accountMenuRef}>
            <button
              className="sidebar-footer"
              ref={accountTriggerRef}
              type="button"
              onClick={() => setOpen((value) => !value)}
              aria-expanded={open}
              aria-controls={open ? "sidebar-account-menu" : undefined}
              aria-label={`Account options for ${[session.title, session.firstName, session.lastName].filter(Boolean).join(" ")}`}
            >
              {session.profileImageUrl && !profileImageFailed ? (
                <img
                  className="avatar avatar-image"
                  src={mediaUrl(session.profileImageUrl)}
                  alt={`${session.title} ${session.firstName} profile`}
                  onError={() => setProfileImageFailed(true)}
                />
              ) : (
                <div className="avatar">
                  {initials(session)}
                  <i />
                </div>
              )}
              <div className="sidebar-account-copy">
                <b>
                  {session.title} {session.firstName}<RoleBadge person={session}/>
                </b>
                <small>{session.globalAdmin ? "Global Admin" : superAdmin ? "TPK Super Admin" : "TPK Teacher"}</small>
                <em>
                  <i />
                  {session.teamStatus === "PROBATION" ? "Probation" : "Online"}
                </em>
              </div>
              <FiChevronRight />
            </button>
            {open && (
              <nav className="profile-menu" id="sidebar-account-menu" aria-label="Your account">
                <p className="profile-menu-label">Your account</p>
                <Link
                  className="profile-menu-item"
                  href="/account/profile"
                  onClick={() => setOpen(false)}
                >
                  <i className="profile-menu-icon"><FiUser /></i>
                  <span><b>My profile</b><small>Manage your details</small></span>
                </Link>
                <Link
                  className="profile-menu-item"
                  href="/account/settings"
                  onClick={() => setOpen(false)}
                >
                  <i className="profile-menu-icon"><FiSettings /></i>
                  <span><b>Account settings</b><small>Preferences and access</small></span>
                </Link>
                <div className="profile-menu-signout"><button type="button" className="profile-menu-item" onClick={signOut}>
                  <i className="profile-menu-icon"><FiLogOut /></i>
                  <span><b>Sign out</b></span>
                </button></div>
              </nav>
            )}
          </div>
          <p className="sidebar-tagline">
            CHECK IN <b>•</b> BELONG <b>•</b> GROW
          </p>
        </div>
        <style jsx>{`
          .sidebar-scroll {
            min-height: 0;
            flex: 1;
            overflow-y: auto;
            overflow-x: hidden;
            scrollbar-width: thin;
            scrollbar-color: #ffffff40 transparent;
          }
          .sidebar-bottom {
            flex: none;
          }
          .avatar-image {
            object-fit: cover;
          }
        `}</style>
        <style jsx global>{`
          .mobile-nav-bar { display:none }
          .sidebar { height:100dvh; min-height:0; overflow:hidden }
          @media (max-width:960px) {
            .mobile-nav-bar { display:flex; position:fixed; z-index:70; inset:0 0 auto; justify-content:space-between; align-items:center; height:62px; padding:0 var(--gutter) }
            .mobile-tpk-mark,.mobile-nav-actions { display:flex; align-items:center; gap:10px }
            .mobile-nav-actions .notification-wrap { display:block }
            .mobile-tpk-mark img { object-fit:contain }
          }
        `}</style>
      </aside>
    </>
  );
}
