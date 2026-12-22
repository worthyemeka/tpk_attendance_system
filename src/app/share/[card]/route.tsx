import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { teacherBrand } from "@/lib/teacher-campuses";
import { PAGE_SEO, shareCardName } from "@/lib/seo";

export const dynamic = "force-static";
export const dynamicParams = false;
const routes = Object.keys(PAGE_SEO);

export function generateStaticParams() {
  return routes.map(route => ({ card: shareCardName(route) }));
}

function group(path: string) {
  if (path.startsWith("/teacher/")) return [teacherBrand, "#c03717", "#ffe0d3"];
  if (path.includes("discussions")) return ["Sunday discussions", "#7549b5", "#eae1fa"];
  if (path.includes("event") || path.includes("friendship")) return ["Special programmes", "#126b58", "#d3f2e6"];
  if (path.startsWith("/account/") && /children|team|guardians|families|profile|relations/.test(path))
    return ["People & care", "#285caa", "#dfeaff"];
  if (path.includes("teacher") || path.startsWith("/account")) return ["Team portal", "#c03717", "#ffe0d3"];
  return ["Welcome to TPK", "#c03717", "#ffe0d3"];
}

// Built once per page, with no session, service data, event keys or family details.
export async function GET(_: Request, { params }: { params: { card: string } }) {
  const route = routes.find(key => shareCardName(key) === params.card);
  if (!route) return new Response(null, { status: 404 });
  const [logo, font] = await Promise.all([
    readFile(join(process.cwd(), "public/brand/tpk-logo.png")),
    readFile(join(process.cwd(), "public/fonts/dm-serif-display.ttf")),
  ]);
  const [category, accent, tint] = group(route);
  const title = route === "/" ? "TribePetra Kids" : PAGE_SEO[route].title;
  return new ImageResponse(
    <div style={{display:"flex",width:"100%",height:"100%",background:"#fcf9f4",color:"#181917",alignItems:"center"}}>
      <svg width="1200" height="630" viewBox="0 0 1200 630" style={{position:"absolute",top:0,left:0}}>
        <circle cx="1070" cy="286" r="375" fill={tint}/>
        <circle cx="991" cy="313" r="239" fill="none" stroke={accent} strokeWidth="2" strokeDasharray="7 13"/>
        <path d="M700 550 Q800 490 930 560 T1210 510 V640 H670Z" fill="#ffbf44"/>
        <path d="M850 642 Q941 520 1080 551 T1250 477 V640Z" fill="#fc613d"/>
        <path d="M757 100 Q799 100 799 53 Q799 100 841 100 Q799 100 799 147 Q799 100 757 100" fill={accent}/>
        <circle cx="1159" cy="102" r="16" fill="#ffb52d"/>
        <circle cx="758" cy="464" r="12" fill="#199779"/>
      </svg>
      <div style={{display:"flex",flexDirection:"column",marginLeft:78,width:635}}>
        <div style={{display:"flex",color:accent,fontFamily:"sans-serif",fontSize:22,fontWeight:700,letterSpacing:4}}>{category.toUpperCase()}</div>
        <div style={{display:"flex",fontFamily:"Petra",fontSize:title.length>26?74:86,letterSpacing:-3,lineHeight:1.05,marginTop:22}}>{title}</div>
        <div style={{display:"flex",marginTop:38,alignItems:"center",fontFamily:"sans-serif",fontSize:26,color:"#535966"}}>
          <div style={{width:52,height:5,background:accent,borderRadius:8,marginRight:18}}/>
          {route === "/" ? "Petra Church · Mabushi" : "TribePetra Kids"}
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img alt="" width="340" height="340" src={`data:image/png;base64,${logo.toString("base64")}`} style={{position:"absolute",left:821,top:143,objectFit:"contain"}}/>
    </div>,
    {width:1200,height:630,fonts:[{name:"Petra",data:font,weight:400}]}
  );
}
