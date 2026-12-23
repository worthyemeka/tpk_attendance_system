"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { FiBookOpen, FiMic, FiStar, FiCheckSquare } from "react-icons/fi";

const rooms = [
  ["classrooms","Classrooms",FiBookOpen],["assembly","Assembly",FiMic],
  ["head-of-service","Head of service",FiStar],["attendance","Door & attendance",FiCheckSquare]
] as const;
export function DiscussionNav(){
  const pathname=usePathname();
  return <nav className="room-links" aria-label="Discussion areas">{rooms.map(([path,label,Icon])=>{
    const url="/account/discussions/"+path;
    return <Link href={url} key={path} aria-current={pathname===url?"page":undefined}><Icon/>{label}</Link>;
  })}</nav>;
}
