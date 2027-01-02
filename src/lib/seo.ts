import { teacherBrand } from "./teacher-campuses";
import type { Metadata } from "next";

export const SITE_NAME = "TribePetra Kids Global System";
// Canonicals always use the public site, not a temporary deployment or query token.
export const SITE_URL = new URL(process.env.SITE_URL || "https://tribepetra-kids.vercel.app").origin;
const shareOrigin = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
  ? "https://" + process.env.VERCEL_URL
  : SITE_URL;
const brandKeywords = ["TribePetra Kids", "TPK", "Petra Church", "children's ministry"];
type PageSeo = { title: string; description: string; keywords: string[]; public?: boolean };
export const PAGE_SEO: Record<string, PageSeo> = {
  "/families/add-child": { title: "Add a Sibling", description: "Add another child to your registered family before Sunday check-in.", keywords: ["Add a Sibling", "sibling registration"] },
  "/account/discussions/classrooms": { title: "Classroom Discussions", description: "Share classroom reflections with the teaching team and prepare for next Sunday.", keywords: ["Classroom Discussions", "class reviews"] },
  "/account/discussions/assembly": { title: "Assembly Discussions", description: "Discuss Sunday assembly and share helpful ideas with the assembly team.", keywords: ["Assembly Discussions", "assembly notes"] },
  "/account/discussions/head-of-service": { title: "Head of Service Reviews", description: "Record Sunday service highlights and discuss what the team can improve next week.", keywords: ["Head of Service Reviews", "service leadership"] },
  "/account/discussions/attendance": { title: "Door & Attendance Reviews", description: "Review arrivals, attendance and how the team welcomed families at the door.", keywords: ["Door & Attendance Reviews", "attendance team"] },
  "/account/event-volunteer": { title: "Event Volunteers", description: "Find your event schedule, volunteer assignments and teaching resources in one place.", keywords: ["Event Volunteers", "volunteer schedule"] },
  "/event-volunteer/setup": { title: "Volunteer Setup", description: "Set up your TribePetra Kids volunteer account to view your event assignments.", keywords: ["Volunteer Setup", "volunteer registration"] },
  "/account/messages": { title: "Family Follow-Up", description: "View your family follow-up assignments and keep track of who needs a call.", keywords: ["Family Follow-Up", "family care"] },
  "/account/discussions": { title: "Sunday Discussions", description: "Choose a discussion to review Sunday with the teaching and service teams.", keywords: ["Sunday Discussions", "team reviews"] },
  "/account/friendship": { title: "Friendship Sunday", description: "Spin to reveal your private Friendship Sunday gift recipient and celebrate the TPK teaching team.", keywords: ["Friendship Sunday", "teacher gift exchange", "Denim and Friends"] },
  "/account/children/register": { title: "Register Children", description: "Register children and their guardian details without recording a service check-in or generating a pickup ticket.", keywords: ["child registration", "guardian details", "age-based classes"] },
  "/account/classes": { title: "Classes & Curriculum", description: "Browse lesson notes, videos and games by class, year, month and week, with authorised teaching resource management.", keywords: ["curriculum resources", "lesson notes", "class materials"] },
  "/account/teacher-check-in": { title: "Teacher Check-In", description: "Review teacher attendance for Sunday and MDWK services, verify service-day sign-ins and manage authorised welfare follow-up.", keywords: ["teacher attendance", "MDWK services", "teacher welfare"] },
  "/account/settings/sunday-schedule": { title: "Sunday Schedule", description: "Plan Sunday service dates, themes and times in the authorised TribePetra Kids schedule workspace.", keywords: ["Sunday schedule", "service planning", "service themes"] },
  "/account/events": { title: "Events & Conferences", description: "Plan conferences and VBS with event registration, temporary groups, volunteers, attendance, safe pickup and programme reports.", keywords: ["VBS registration", "children conferences", "event attendance"] },
  "/events/[key]": { title: "Event Registration", description: "Register children for an approved TribePetra Kids event and select their programme sessions with guardian and care information.", keywords: ["event registration", "programme sessions", "guest families"] },
  "/": { title: "TribePetra Kids Global System", description: "The TribePetra Kids global check-in system for Petra Church. Register your family, check in your children and access your campus's ministry tools.", keywords: ["global check-in system", "kids church", "family registration", "children check-in", "safe child pickup"], public: true },
  "/account": { title: "Staff Dashboard", description: "Access the TribePetra Kids staff dashboard and your authorised ministry tools.", keywords: ["staff dashboard", "ministry operations"] },
  "/account/global/teachers": { title: "All teachers", description: "Review the TribePetra Kids teaching team by campus, find teachers on probation and open their onboarding records.", keywords: ["teaching team", "teacher onboarding", "campuses"] },
  "/account/global": { title: "Global Workspace", description: "See team and family totals, review campus leadership and open the selected TribePetra Kids campus.", keywords: ["campus leadership", "global overview", "campus dashboard"] },
  "/account/global/admin-control": { title: "Admin Control", description: "Manage campus Super Admins and Global Workspace access across TribePetra Kids campuses.", keywords: ["admin control", "campus Super Admin", "Global Admin", "campus roles"] },
  "/account/overview": { title: "Ministry Overview", description: "Review attendance, service assignments, classroom activity and follow-up for the selected Sunday and service.", keywords: ["Sunday overview", "service attendance", "ministry dashboard"] },
  "/account/check-in": { title: "Check-In Desk", description: "Review child arrivals and check-in approvals for the selected TribePetra Kids Sunday service.", keywords: ["child check-in", "arrival approvals", "check-in desk"] },
  "/account/check-in/assisted": { title: "Assisted Check-In", description: "Help registered families check in, register new children and record assisted arrivals for the selected service.", keywords: ["assisted check-in", "desk registration", "family arrivals"] },
  "/account/pick-up": { title: "Pick-Up Desk", description: "Verify authorised collectors, manage assisted pickups and review children awaiting pickup or already collected.", keywords: ["child pickup", "authorised collectors", "assisted pickup", "pickup history"] },
  "/account/children": { title: "Children Directory", description: "View authorised child profiles, classroom assignments, guardian details, attendance and follow-up information.", keywords: ["children directory", "child profiles", "class assignments", "attendance history"] },
  "/account/guardians": { title: "Guardians Directory", description: "View authorised guardian records and family contact information for safeguarding and ministry support.", keywords: ["guardians directory", "parent contacts", "authorised pickup"] },
  "/account/families": { title: "Families Directory", description: "Review registered households, linked children and guardian contacts in the TribePetra Kids family directory.", keywords: ["families directory", "registered households", "family profiles"] },
  "/account/team": { title: "Team Directory", description: "View the TribePetra Kids teaching team, staff profiles, service duties and permitted contact details.", keywords: ["teacher directory", "ministry team", "staff profiles"] },
  "/account/roster": { title: "Team & Roster", description: "Review teaching and ministry assignments by date and service, and download weekly roster PDFs.", keywords: ["teaching roster", "Sunday assignments", "service duties", "weekly roster PDF"] },
  "/account/transfers": { title: "Campus Transfers", description: "Review child and teacher campus transfer requests with source and destination campus approvals.", keywords: ["campus transfer", "teacher transfer", "child transfer", "campus approvals"] },
  "/account/classrooms": { title: "Classrooms & Assembly", description: "Review classroom attendance, assigned teachers, assembly activities and service notes for the selected Sunday.", keywords: ["classrooms", "assembly programme", "assigned teachers", "class attendance"] },
  "/account/classrooms/[classId]": { title: "Classroom Details", description: "Review a classroom's children, assigned teachers, attendance, discussions and lesson activities for the selected service.", keywords: ["classroom details", "class attendance", "teacher discussions", "lesson activities"] },
  "/account/relations": { title: "Relations & Follow-Up", description: "Review families needing follow-up, assign family calls and record contact updates and leadership reports.", keywords: ["family follow-up", "absence follow-up", "pastoral care", "follow-up reports"] },
  "/account/reports": { title: "Attendance & Ministry Reports", description: "Review service attendance, classroom and ministry reports using the selected Sunday and service context.", keywords: ["attendance reports", "ministry reports", "service reporting"] },
  "/account/settings": { title: "Settings & Sunday Services", description: "Manage account settings and authorised Sunday service planning, including service themes and times.", keywords: ["Sunday service planning", "service times", "service themes", "account settings"] },
  "/account/profile": { title: "My Staff Profile", description: "Manage your TribePetra Kids staff profile, contact details and account information.", keywords: ["staff profile", "teacher account", "contact details"] },
  "/account/notifications": { title: "Staff Notifications", description: "Review your TribePetra Kids assignment notices, roster updates and follow-up notifications.", keywords: ["staff notifications", "roster updates", "assignment notices"] },
  "/teacher/forgot-password": { title: "Reset password", description: "Reset your TribePetra Kids teacher password with a one-time code.", keywords: ["teacher sign-in", "account recovery", "one-time code", "change teacher password", "staff access"] },
  "/teacher/login": { title: "Teacher Sign In", description: "Sign in to the TribePetra Kids team portal to view your authorised assignments and ministry tools.", keywords: ["teacher sign in", "staff login", "TPK team portal"] },
  "/teacher/sign-up": { title: "Join the TPK Team Portal", description: "Create your TribePetra Kids teacher account and provide the details needed to join the team portal.", keywords: ["teacher registration", "staff account", "TPK team onboarding"] },
  "/teacher/verify": { title: "Verify Teacher Account", description: "Complete your TribePetra Kids teacher account verification to continue to the team portal.", keywords: ["teacher verification", "account verification", "team portal"] },
  "/check-in": { title: "Family Check-In", description: "Find your family's TribePetra Kids check-in options and record children's arrivals with the ministry team.", keywords: ["family check-in", "child arrivals", "Sunday check-in"] },
  "/check-in/parent": { title: "Parent & Guardian Check-In", description: "Check in registered children or register your family, choose pickup arrangements and wait for teacher approval.", keywords: ["parent check-in", "guardian check-in", "family registration", "teacher approval"] },
  "/families": { title: "Family Lookup", description: "Look up registered TribePetra Kids family records using authorised family search tools.", keywords: ["family lookup", "family search", "registered families"] },
  "/families/new": { title: "Register a Family", description: "Register a new TribePetra Kids family with children's details, guardian contacts and pickup arrangements.", keywords: ["new family registration", "child registration", "guardian details"] },
  "/pick-up": { title: "Secure Child Pick-Up", description: "Use the TribePetra Kids pickup desk to verify an authorised collector and safely release children.", keywords: ["secure child pickup", "collector verification", "pickup desk"] },
  "/pickup-ticket": { title: "Child Pickup Ticket", description: "View your private TribePetra Kids pickup ticket for verification by the ministry team.", keywords: ["pickup ticket", "pickup verification", "child collection"] },
};

// Only registered routes may produce a public card. Never interpolate a URL parameter.
export function shareCardName(route: string) {
  return (route === "/" ? "home" : route.slice(1).replaceAll("/", "-").replace(/[\[\]]/g, "")) + ".png";
}

export function pageMetadata(path: string): Metadata {
  const route = Object.hasOwn(PAGE_SEO, path) ? path : "/account";
  const page = PAGE_SEO[route];
  const teacherAccess = route.startsWith("/teacher/");
  const image = { url: new URL("/share/" + shareCardName(route), shareOrigin).href, width: 1200, height: 630,
    type: "image/png", alt: teacherAccess ? page.title + " | " + teacherBrand : path === "/" ? page.title : page.title + " | TribePetra Kids" };
  const index = page.public === true && (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production");
  const siteName = SITE_NAME;
  const title = route === "/" ? page.title : `${page.title} | TribePetra Kids`;
  // Never fetch names, contacts, medical details or pickup tokens for metadata.
  return {
    title: { absolute: path === "/" ? `${page.title} | Petra Church` : title },
    description: page.description,
    keywords: [...brandKeywords, "global check-in system", ...(teacherAccess ? [teacherBrand] : []), ...page.keywords],
    alternates: path.includes("[") || !PAGE_SEO[path] ? null : { canonical: new URL(path, SITE_URL).href },
    robots: index ? { index: true, follow: true } : { index: false, follow: false, noarchive: true, nosnippet: true, noimageindex: true, googleBot: { index: false, follow: false, noimageindex: true, nosnippet: true } },
    openGraph: { type: "website", locale: "en_NG", siteName, title: page.title, description: page.description, images: [image], ...(index ? { url: new URL(path, SITE_URL).href } : {}) },
    twitter: { card: "summary_large_image", title: page.title, description: page.description, images: [image] },
  };
}

export function sectionMetadata(section: string, account = true): Metadata {
  const path = `/account/${section}`;
  const legacy = section === "volunteers" ? "/account/team" : path;
  // Legacy routes retain safe generic metadata and are never advertised in sitemap.
  return account ? pageMetadata(path) : { ...pageMetadata(legacy), alternates: null };
}

export const rootMetadata: Metadata = {
  ...pageMetadata("/account"), metadataBase: new URL(SITE_URL), applicationName: "TribePetra Kids", creator: "TribePetra Kids", publisher: "Petra Church", category: "Children's ministry",
  icons: { icon: "/brand/tpk-logo.jpg", apple: "/brand/tpk-logo.png" },
};
