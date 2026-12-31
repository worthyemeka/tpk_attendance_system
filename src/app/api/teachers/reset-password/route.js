import {recovery} from "../recovery-handler";
export const runtime="nodejs";
export const dynamic="force-dynamic";
export async function POST(request){return recovery(request,"reset");}
