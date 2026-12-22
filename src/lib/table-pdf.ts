/** Small, dependency-free table exporter. Produces a real PDF, not a popup. */
import { mediaUrl, readTeacherSession } from "./session";
import { reportCampus, reportFilename } from "./report-export";
export type PdfImage = {hex:string;width:number;height:number};
export type PdfIdentity = {name:string;photo?:PdfImage|null;label?:string};
export type TableReport = {campus?:string;title:string;subtitle?:string;columns:string[];rows:string[][];widths?:number[];photos?:(PdfImage|null)[];branding?:PdfImage[];identity?:PdfIdentity;downloadedBy?:string;avatarNames?:string[];photoColumn?:number};
export const pdfInitials=(name:string)=>name.trim().replace(/^(Auntie|Uncle|Min\.)\s+/i,"").split(/\s+/).filter(Boolean).map(word=>word[0]).filter((_,index,words)=>index===0||index===words.length-1).join("").toUpperCase();
const ascii=(value:string)=>value.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[\u2018\u2019]/g,"'").replace(/[\u2013\u2014]/g,"-").replace(/[^\x20-\x7e]/g," ");
const escape=(value:string)=>ascii(value).replace(/([\\()])/g,"\\$1");
function wrap(value:string,width:number):string[] {
  const limit=Math.max(2,Math.floor((width-12)/5.3));const lines:string[]=[];let line="";
  for(const word of ascii(value||"-").split(/\s+/)) {
    if(line && line.length+word.length+1>limit){lines.push(line);line="";}
    let rest=word;while(rest.length>limit){if(line){lines.push(line);line="";}lines.push(rest.slice(0,limit));rest=rest.slice(limit);}
    if(rest)line+=(line?" ":"")+rest;
  }
  if(line)lines.push(line);return lines.length?lines:["-"];
}
export function createTablePdf({title,subtitle="",columns,rows,widths,photos,branding=[],identity,downloadedBy,avatarNames,photoColumn=0,campus=reportCampus()}:TableReport):Blob {
  const w=842,h=595,margin=30,available=w-margin*2;
  const weights=widths?.length===columns.length?widths:columns.map(()=>1),total=weights.reduce((a,b)=>a+b,0);
  const sizes=weights.map(value=>available*value/total);const pages:string[]=[];
  let commands:string[]=[];let y=0;
  const text=(value:string,x:number,top:number,size=9,bold=false)=>commands.push(`BT /${bold?"F2":"F1"} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${(h-top).toFixed(2)} Tm (${escape(value)}) Tj ET`);
  const rule=(top:number)=>commands.push(`0.86 0.88 0.91 RG 0.5 w ${margin} ${h-top} m ${w-margin} ${h-top} l S`);
  const avatar=(name:string,photo:PdfImage|null|undefined,ref:string,x:number,top:number,size:number)=>{
    const r=size/2,cx=x+r,cy=h-top-r,k=r*.55228475;
    const circle=`${cx+r} ${cy} m ${cx+r} ${cy+k} ${cx+k} ${cy+r} ${cx} ${cy+r} c ${cx-k} ${cy+r} ${cx-r} ${cy+k} ${cx-r} ${cy} c ${cx-r} ${cy-k} ${cx-k} ${cy-r} ${cx} ${cy-r} c ${cx+k} ${cy-r} ${cx+r} ${cy-k} ${cx+r} ${cy} c h`;
    commands.push("q");
    if(photo)commands.push(`${circle} W n ${size} 0 0 ${size} ${x} ${h-top-size} cm /${ref} Do`);
    else{commands.push(`0.92 0.89 1 rg ${circle} f`,"0.25 0.18 0.45 rg");const initials=pdfInitials(name),font=size*.30;text(initials,cx-initials.length*font*.32,top+size*.61,font,true);}
    commands.push("Q");
  };
  const ink="0.14 0.12 0.29 rg", muted="0.35 0.33 0.43 rg";
  const pill=(x:number,top:number,width:number,height:number,r:number,fill:string)=>{
    const b=h-top-height,t=h-top,end=x+width,k=.5523*r;
    commands.push(`${fill} rg ${x+r} ${b} m ${end-r} ${b} l ${end-r+k} ${b} ${end} ${b+r-k} ${end} ${b+r} c ${end} ${t-r} l ${end} ${t-r+k} ${end-r+k} ${t} ${end-r} ${t} c ${x+r} ${t} l ${x+r-k} ${t} ${x} ${t-r+k} ${x} ${t-r} c ${x} ${b+r} l ${x} ${b+r-k} ${x+r-k} ${b} ${x+r} ${b} c f`);
  };
  const start=()=>{
    commands=[];
    pill(margin,17,42,4,2,"1 .79 .22");
    pill(margin+47,17,20,4,2,".73 .64 .99");
    pill(margin+72,17,12,4,2,".44 .80 .69");
    commands.push(ink);
    text("TRIBEPETRA KIDS",margin,36,9,true);
    pill(margin+94,24,104,16,8,".93 .90 1");
    commands.push(ink);text(campus,margin+104,35,8,true);
    branding.slice(0,2).forEach((logo,i)=>{
      const n=branding.length===1?108:46,scale=Math.min(n/logo.width,50/logo.height);
      const lw=logo.width*scale,lh=logo.height*scale;
      commands.push(`q ${lw} 0 0 ${lh} ${w-margin-(branding.length===1?0:(1-i)*54)-lw} ${h-21-lh} cm /B${i} Do Q`);
    });
    y=63;
    for(const line of wrap(title,280).slice(0,3)){text(line,margin,y,21,true);y+=24;}
    y-=7;
    commands.push(muted);
    if(subtitle)for(const line of wrap(subtitle,available-121).slice(0,4)){text(line,margin,y,9.5);y+=12;}
    y+=6;
    if(identity && !pages.length){
      pill(margin,y,available,44,9,"1 .97 .89");
      avatar(identity.name,identity.photo,"H",margin+8,y+5,34);
      commands.push(muted);text(identity.label||"Teacher roster",margin+51,y+16,8);
      commands.push(ink);text(identity.name,margin+51,y+31,11,true);
      y+=54;
    }
    const labels=columns.map((col,i)=>wrap(col,sizes[i]));
    const head=17+10*Math.max(...labels.map(lines=>lines.length));
    pill(margin,y,available,head,7,".14 .12 .29");
    commands.push("1 1 1 rg");
    let x=margin;
    labels.forEach((lines,i)=>{
      lines.forEach((line,j)=>text(line,x+6,y+head/2+3+(j-(lines.length-1)/2)*10,8.5,true));
      x+=sizes[i];
    });
    y+=head;
  };
  const finish=(last=false)=>{
    rule(h-32);commands.push(muted);
    text("Confidential   /   Authorised TPK leaders only",margin,h-17,8);
    if(last&&downloadedBy)text(`Downloaded by ${ascii(downloadedBy).slice(0,63)}`,margin+224,h-17,8);
    commands.push(ink);text(`Page ${pages.length+1}`,w-margin-44,h-17,8,true);
    pages.push(commands.join("\n"));
  };
  start();
  for(const [rowIndex,row] of rows.entries()){
    const hasAvatar=Boolean(photos||avatarNames);
    const cells=columns.map((_,i)=>hasAvatar&&i===photoColumn?[]:wrap(String(row[i]??"-"),sizes[i]));
    const count=Math.max(1,...cells.map(cell=>cell.length));
    const minHeight=hasAvatar?48:30;
    if(y+Math.max(minHeight,Math.min(12,count)*12+14)>h-43 && y>170){finish();start();}
    for(let offset=0;offset<count;){
      if(y+minHeight>h-43){finish();start();}
      const chunk=Math.max(1,Math.min(count-offset,Math.floor((h-43-y-14)/12)));
      const height=Math.max(minHeight,chunk*12+14);
      if(rowIndex%2===1)commands.push(`.985 .98 .965 rg ${margin} ${h-y-height} ${available} ${height} re f`);
      if(hasAvatar && offset===0){
        const size=Math.max(8,Math.min(32,sizes[photoColumn]-9));
        avatar(avatarNames?.[rowIndex]||row[photoColumn],photos?.[rowIndex],`I${rowIndex}`,margin+sizes.slice(0,photoColumn).reduce((a,b)=>a+b,0)+(sizes[photoColumn]-size)/2,y+(height-size)/2,size);
      }
      let x=margin;
      cells.forEach((cell,i)=>{
        const lines=cell.slice(offset,offset+chunk);
        const bold=/^(teacher|family|guardian|child|name|duty|volunteer)$/i.test(columns[i]);
        commands.push(bold?ink:muted);
        lines.forEach((line,j)=>text(line,x+6,y+height/2+3+(j-(lines.length-1)/2)*12,9,bold));
        x+=sizes[i];
      });
      offset+=chunk;y+=height;rule(y);
    }
  }
  if(!rows.length){commands.push(muted);text("No records in this view.",margin+7,y+21);}
  finish(true);
  const objects:string[]=["<< /Type /Catalog /Pages 2 0 R >>", "", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>"];
  const imageRefs:string[]=[];
  if(identity?.photo){const photo=identity.photo,id=objects.length+1,encoded=photo.hex+">";objects.push(`<< /Type /XObject /Subtype /Image /Width ${photo.width} /Height ${photo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${encoded.length} >>\nstream\n${encoded}\nendstream`);imageRefs.push(`/H ${id} 0 R`);}
  branding.slice(0,2).forEach((logo,index)=>{const id=objects.length+1;const encoded=logo.hex+">";objects.push(`<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${encoded.length} >>\nstream\n${encoded}\nendstream`);imageRefs.push(`/B${index} ${id} 0 R`);});
  photos?.forEach((photo,index)=>{if(!photo)return;const id=objects.length+1;const encoded=photo.hex+">";objects.push(`<< /Type /XObject /Subtype /Image /Width ${photo.width} /Height ${photo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${encoded.length} >>\nstream\n${encoded}\nendstream`);imageRefs.push(`/I${index} ${id} 0 R`);});
  const pageIds:number[]=[];
  for(const content of pages){const id=objects.length+1;pageIds.push(id);objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${imageRefs.join(" ")} >> >> /Contents ${id+1} 0 R >>`);objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);}
  objects[1]=`<< /Type /Pages /Kids [${pageIds.map(id=>`${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let pdf="%PDF-1.4\n";const offsets=[0];objects.forEach((object,i)=>{offsets.push(pdf.length);pdf+=`${i+1} 0 obj\n${object}\nendobj\n`;});
  const xref=pdf.length;pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n${offsets.slice(1).map(offset=>`${String(offset).padStart(10,"0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([pdf],{type:"application/pdf"});
}
const brandingCache:Record<string,Promise<PdfImage[]>|undefined>={};
export function loadEventReportBranding(type:string){return loadReportBranding(type==="VBS");}
export function loadReportBranding(vbs=false):Promise<PdfImage[]> {
  const key=vbs?"vbs":"tpk";let brandingPromise=brandingCache[key];
  if(!brandingPromise)brandingPromise=Promise.all((vbs?["/brand/vbs-great-jungle-journey.png"]:["/brand/petra-logo.jpg","/brand/tpk-logo.png"]).map(source=>new Promise<PdfImage>((resolve,reject)=>{
    const image=new Image();const timer=window.setTimeout(()=>reject(new Error("The report logos could not load. Please try exporting again.")),8000);
    image.onload=()=>{window.clearTimeout(timer);try{const canvas=document.createElement("canvas");canvas.width=vbs?480:180;canvas.height=Math.round(canvas.width*image.naturalHeight/image.naturalWidth);const ctx=canvas.getContext("2d");if(!ctx)throw new Error("PDF image rendering is unavailable.");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);const bytes=atob(canvas.toDataURL("image/jpeg",.92).split(",")[1]);resolve({hex:Array.from(bytes,char=>char.charCodeAt(0).toString(16).padStart(2,"0")).join(""),width:canvas.width,height:canvas.height});}catch(error){reject(error);}};
    image.onerror=()=>{window.clearTimeout(timer);reject(new Error("The report logos could not load. Please try exporting again."));};image.src=source;
  }))).catch(error=>{brandingCache[key]=undefined;throw error;});
  brandingCache[key]=brandingPromise;return brandingPromise;
}
export async function downloadTablePdf(filename:string,report:TableReport):Promise<void> {
  const branding=report.branding??await loadReportBranding();
  const session=readTeacherSession();
  const downloadedBy=report.downloadedBy??(session?session.name||`${session.firstName} ${session.lastName}`:undefined);
  const url=URL.createObjectURL(createTablePdf({...report,branding,downloadedBy}));const a=document.createElement("a");a.href=url;a.download=reportFilename(filename.endsWith(".pdf")?filename:filename+".pdf",report.campus);document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
export function loadPdfAvatar(source?:string|null):Promise<PdfImage|null>{
  const url=mediaUrl(source);if(!url)return Promise.resolve(null);
  return new Promise(resolve=>{const image=new Image();image.crossOrigin="anonymous";let done=false;const finish=(value:PdfImage|null)=>{if(done)return;done=true;clearTimeout(timer);resolve(value);};const timer=setTimeout(()=>finish(null),4000);image.onerror=()=>finish(null);image.onload=()=>{try{const canvas=document.createElement("canvas");canvas.width=canvas.height=96;const ctx=canvas.getContext("2d");if(!ctx)return finish(null);const side=Math.min(image.naturalWidth,image.naturalHeight);ctx.fillStyle="#fff";ctx.fillRect(0,0,96,96);ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,96,96);const bytes=atob(canvas.toDataURL("image/jpeg",.88).split(",")[1]);finish({hex:Array.from(bytes,char=>char.charCodeAt(0).toString(16).padStart(2,"0")).join(""),width:96,height:96});}catch{finish(null);}};image.src=url;});
}
