import { FiDownload, FiPlus, FiChevronDown } from "react-icons/fi";
import { DataTable } from "@/components/data-table";
import type { DataView } from "@/components/data-view-toggle";
import { serviceLabel, type PlanSection } from "@/lib/roster-plan";
import type { ReactNode } from "react";
import "./roster-views.css";

type Props<T> = {
  planDays:string[]; sections:PlanSection<T>[]; day:string; chooseDay:(date:string)=>void;
  display:DataView; locked:boolean; download:(day:string)=>void; downloading:boolean;
  renderPeople:(items:T[])=>ReactNode;
  assign:(service:PlanSection<T>,slot:PlanSection<T>["slots"][number])=>void;
};
const dateText=(date:string, weekday=false)=>new Date(date+"T12:00:00Z").toLocaleDateString("en-GB",{
  weekday:weekday?"long":undefined,month:"short",day:"numeric",timeZone:"UTC"
});
const keyOf=(column:{code:string;classId?:number})=>column.code+"-"+(column.classId??"");
const sectionTitle=(block:{service?:{name:string};order:number})=>block.service?.name||"Non-teaching duties";
const timeOf=(value?:string)=>value?.match(/[ T](\d{2}:\d{2})/)?.[1];

export function RosterViews<T>({sections,planDays,day,chooseDay,display,locked,download,downloading,renderPeople,assign}:Props<T>){
  const blocks=sections.filter(s=>s.slots.length);
  const dates=display==="LIST" ? Array.from(new Set(blocks.map(s=>s.date))) : planDays;
  if(!blocks.length || !dates.length)return <p role="status" className="plan-empty">No duties match these filters.</p>;
  const active=dates.includes(day)?day:dates[0];
  const onDate=(date:string)=>blocks.filter(b=>b.date===date);
  const total=(date:string)=>onDate(date).reduce((n,b)=>n+b.slots.reduce((x,s)=>x+s.items.length,0),0);
  const pdf=(date:string)=><button className="plan-save" disabled={downloading||!total(date)} onClick={()=>download(date)}
    aria-label={"Download roster PDF for "+dateText(date)}><FiDownload/> PDF</button>;
  const people=(block:PlanSection<T>,slot:PlanSection<T>["slots"][number])=>slot.items.length?
    renderPeople(slot.items):locked?<span className="open-role">Unfilled</span>:
    <button type="button" className="plan-add" onClick={()=>assign(block,slot)}
      aria-label={["Assign",slot.column.label,sectionTitle(block),dateText(block.date)].join(" ")}>
      <FiPlus/><span>Assign</span>
    </button>;
  const label=(c:{label:string;sub?:string})=><div className="plan-duty">{c.label}{c.sub&&<small>{c.sub}</small>}</div>;
  const sheet=(date:string)=>!onDate(date).length?<p className="plan-empty">No matching assignments on {dateText(date)}.</p>:<div className="plan-sessions">
    {onDate(date).map(block=>{
      const time=timeOf(block.service?.startsAt);
      const count=block.slots.filter(s=>s.items.length).length;
      return <section className="plan-session" data-order={block.order} key={block.order}>
        <header><h3>{sectionTitle(block)}{time&&<small> · {time}</small>}</h3><span>{count} of {block.slots.length} filled</span></header>
        {block.slots.map(slot=><div className="plan-row" key={keyOf(slot.column)}>
          {label(slot.column)}{people(block,slot)}
        </div>)}
      </section>;
    })}
  </div>;
  const dateHeader=(date:string)=><div className="plan-date"><h2>{dateText(date,true)}</h2>{pdf(date)}</div>;
  if(display==="LIST")return <div className="plan-agenda">
    {dates.map(date=><details key={date} open={date===active}>
      <summary><span>{dateText(date,true)}</span><small>{total(date)} assigned</small><FiChevronDown/></summary>
      {sheet(date)}<div className="plan-file">{pdf(date)}</div>
    </details>)}
  </div>;
  if(display==="CALENDAR"){
    const month=active.slice(0,7);
    const start=new Date(month+"-01T00:00:00Z");
    const end=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    return <div className="plan-calendar">
      <section className="plan-month" aria-label="Choose a duty date">
        <h2>{start.toLocaleDateString("en-GB",{month:"long",year:"numeric",timeZone:"UTC"})}</h2>
        <div>{["Su","Mo","Tu","We","Th","Fr","Sa"].map(text=><b key={text}>{text}</b>)}
          {Array.from({length:start.getUTCDay()},(_,i)=><i key={"pad"+i}/>)}
          {Array.from({length:end},(_,i)=>{
            const date=month+"-"+String(i+1).padStart(2,"0");
            return dates.includes(date)?<button key={date} aria-label={dateText(date,true)+", "+total(date)+" assigned"}
              aria-pressed={active===date} onClick={()=>chooseDay(date)}>{i+1}</button>:<span key={date}>{i+1}</span>;
          })}
        </div>
      </section>
      <div>{dateHeader(active)}{sheet(active)}</div>
    </div>;
  }
  const orders=Array.from(new Set(blocks.map(s=>s.order))).sort();
  return <div className="plan-compare">
    <div className="plan-pocket">
      <div className="plan-days" role="group" aria-label="Choose a duty date">
        {dates.map(date=><button key={date} aria-pressed={active===date} onClick={()=>chooseDay(date)}>
          {new Date(date+"T12:00:00Z").toLocaleDateString("en-GB",{weekday:"short",timeZone:"UTC"})}
          <b>{dateText(date)}</b></button>)}
      </div>
      {sheet(active)}<div className="plan-file">{pdf(active)}</div>
    </div>
    <div className="plan-wide">{orders.map(order=>{
      const group=blocks.filter(s=>s.order===order);
      const columns=new Map(group.flatMap(b=>b.slots.map(s=>[keyOf(s.column),s.column] as const)));
      const name=group[0].service?serviceLabel(order):"Non-teaching duties";
      return <section key={order} data-order={order}>
        <h2>{name}</h2>
        <DataTable layout="scroll" aria-label={name+" by date"} className="plan-table">
          <thead><tr><th scope="col">Duty</th>{group.map(block=>
            <th scope="col" key={block.date} data-today={active===block.date}>
              {dateText(block.date)} {timeOf(block.service?.startsAt)&&<small>{timeOf(block.service?.startsAt)}</small>}
              {block.service && block.service.name!==name && <small>{block.service.name}</small>}
            </th>)}</tr></thead>
          <tbody>{Array.from(columns,([key,column])=><tr key={key}>
            <th scope="row">{label(column)}</th>
            {group.map(block=>{
              const slot=block.slots.find(s=>keyOf(s.column)===key);
              return <td key={block.date} data-today={active===block.date}>{slot?people(block,slot):"—"}</td>;
            })}
          </tr>)}</tbody>
        </DataTable>
      </section>;
    })}</div>
  </div>;
}
