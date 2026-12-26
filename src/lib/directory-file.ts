import { unzipSync, strFromU8 } from "fflate";

const aliases = {
 child:["child","childsfullname","childfullname","childname","childsname","childrensname"],
 guardian:["guardian","parent","parentguardian","parentguardianname","guardianname","parentname","parentguardianfullname","guardianfullname"],
 phone:["phone","contact","contact1","phonenumber","whatsapp","guardianphone","parentphone","mobile"],
 second:["contact2","secondaryphone","phone2"],email:["email","emailaddress","guardianemail","parentemail"],
 dob:["dob","dateofbirth","birthday","birthdate"],gender:["gender","sex"],
 needs:["specialneeds","medicalnotes","allergies"],relationship:["relationship"],notes:["notes"]
};
export type Entry=Partial<Record<keyof typeof aliases,string>>;
const norm=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,"");
function column(s:string,kind:"child"|"guardian"){
 const n=norm(s);
 if(["name","fullname"].includes(n))return kind;
 return (Object.keys(aliases) as (keyof Entry)[]).find(k=>aliases[k].includes(n));
}
async function pdfRows(bytes:Uint8Array,kind:"child"|"guardian"){
 const pdf=await import("pdfjs-dist");
 pdf.GlobalWorkerOptions.workerSrc="/tpk-pdf.worker.min.mjs";
 const doc=await pdf.getDocument({data:bytes,isEvalSupported:false}).promise;
 const rows:string[][]=[];
 let starts:number[]=[];
 try{
 for(let i=1;i<=doc.numPages;i++){
 const page=await doc.getPage(i);
 const lines=new Map<number,{x:number,text:string}[]>();
 for(const item of (await page.getTextContent()).items){
 if(!("str" in item)||!item.str.trim())continue;
 const y=item.transform[5], key=[...lines.keys()].find(v=>Math.abs(v-y)<1.5)??y;
 const line=lines.get(key)??[];
 line.push({x:item.transform[4],text:item.str.trim()});lines.set(key,line);
 }
 for(const [,line] of [...lines].sort(([a],[b])=>b-a)){
 line.sort((a,b)=>a.x-b.x);
 if(line.filter(v=>column(v.text,kind)).length>=2&&line.some(v=>column(v.text,kind)===kind)){
 starts=line.map(v=>v.x);rows.push(line.map(v=>v.text));continue;
 }
 if(!starts.length)continue;
 const cells=starts.map(()=>"");
 for(const v of line){let j=0;while(j+1<starts.length&&v.x>=starts[j+1]-2)j++;cells[j]=(cells[j]+" "+v.text).trim();}
 rows.push(cells);
 }
 }
 }finally{await doc.destroy();}
 return rows;
}
export async function readDirectory(file:File,kind:"child"|"guardian"){
 if(file.size>8*1024*1024)throw Error("Choose a file smaller than 8 MB.");
 const bytes=new Uint8Array(await file.arrayBuffer());
 let rows:string[][];
 if(/\.pdf$/i.test(file.name))rows=await pdfRows(bytes,kind);
 else if(/\.docx$/i.test(file.name)){
 const data=unzipSync(bytes,{filter:f=>f.name==="word/document.xml"&&f.originalSize<16000000});
 const doc=new DOMParser().parseFromString(strFromU8(data["word/document.xml"]),"application/xml");
 rows=Array.from(doc.getElementsByTagNameNS("*","tr"),row=>Array.from(row.getElementsByTagNameNS("*","tc"),c=>c.textContent?.trim()||""));
 }else{
 const x=await import("@e965/xlsx");
 const book=x.read(bytes,{type:"array",raw:true,dateNF:"yyyy-mm-dd",sheetRows:1002});
 rows=x.utils.sheet_to_json<string[]>(book.Sheets[book.SheetNames[0]],{header:1,raw:false,defval:"",dateNF:"yyyy-mm-dd"});
 }
 let keys:(keyof Entry|undefined)[]=[];
 const result:Entry[]=[];
 for(const row of rows){
 const header=row.map(v=>column(String(v),kind));
 if(header.includes(kind)&&header.filter(Boolean).length>=2){
 const end=row.findIndex(s=>/^teacher/i.test(s));
 keys=end<0?header:header.slice(0,end);continue;
 }
 const record:Entry={};
 keys.forEach((k,j)=>{if(k&&!record[k])record[k]=String(row[j]??"").trim()});
 if(record[kind])result.push(record);
 }
 if(!result.length)throw Error("No matching table found. Use a heading row with names and contact details. Scans need a spreadsheet or text PDF.");
 if(result.length>1000)throw Error("Split this file into batches of up to 1,000.");
 return result;
}
