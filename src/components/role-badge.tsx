import { useId } from "react";

type Role = { badge?: "minister" | "admin" | "teacher"; title?: string; accessLevel?: string };

/** The seal is presentation only. Access is checked separately by the server. */
export function RoleBadge({ person }: { person: Role }) {
  const id = useId().replace(/:/g,"");
  const minister = person.badge === "minister" || person.title === "Min.";
  const admin = person.badge === "admin" || person.accessLevel === "TPK_SUPER_ADMIN";
  const [label,light,main,edge,ink] = minister
    ? ["Minister","#d1baff","#9051eb","#4b219c","#fff"]
    : admin ? ["Super Admin","#ffc180","#ff8237","#bf4307","#662604"]
    : ["Teacher","#fff5b1","#ffcd36","#c78005","#714106"];
  const shape = "M10 3Q14-2 18 3Q24 2 25 9Q30 14 25 19Q24 26 18 25Q14 30 10 25Q3 26 3 19Q-2 14 3 9Q3 2 10 3Z";
  return <svg role="img" aria-label={label} viewBox="-1 -1 30 32" width="20" height="21"
    style={{display:"inline-block",width:"1.3em",height:"1.35em",verticalAlign:"middle",marginLeft:5,flexShrink:0,overflow:"visible"}}>
    <title>{label}</title>
    <defs><linearGradient id={id} x2="25%" y2="100%"><stop stopColor={light}/><stop offset=".68" stopColor={main}/><stop offset="1" stopColor={main}/></linearGradient></defs>
    <path d={shape} fill={edge} transform="translate(0,1.8)"/>
    <path d={shape} fill={"url(#"+id+")"} stroke={edge} strokeWidth=".8"/>
    <path d="M4 10Q4 4 10 5Q14 0 18 5Q22 4 23 7" fill="none" stroke="#fff" opacity=".72" strokeWidth="1.4" strokeLinecap="round"/>
    {minister ? <path fill={ink} d="M14 5Q15 12 22 14Q15 15 14 22Q13 15 6 14Q13 12 14 5"/> :
      admin ? <path fill={ink} d="M6 10L11 13L14 8L17 13L22 10L20 19H8Z"/> :
      <path d="M8 14L12 18L20 10" fill="none" stroke={ink} strokeLinecap="round" strokeLinejoin="round" strokeWidth="3"/>}
  </svg>;
}
