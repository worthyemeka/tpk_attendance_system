"use client";
import { type ReactNode } from "react";
import type { MinistryEvent } from "@/lib/events";
export function eventsInYear(events:MinistryEvent[],year:number){return events.filter(e=>e.startDate<=year+"-12-31"&&e.endDate>=year+"-01-01").sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.name.localeCompare(b.name));}
export function eventYears(events:MinistryEvent[],now:Date){const current=Number(new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"Africa/Lagos"}).format(now)),years=new Set(Array.from({length:9},(_,i)=>current-5+i));for(const event of events){const start=Number(event.startDate.slice(0,4)),end=Number(event.endDate.slice(0,4));for(let year=start;year<=end&&year<=start+100;year++)years.add(year);}return [...years].sort((a,b)=>b-a);}
export function EventMonthBoard({events,year,month,onMonthChange,renderEvent}:{
  events:MinistryEvent[];year:number;month:string;onMonthChange:(month:string)=>void;renderEvent:(event:MinistryEvent)=>ReactNode
}) {
  const months = Array.from({length:12},(_,index)=>{
    const key = year+"-"+String(index+1).padStart(2,"0");
    const label = new Intl.DateTimeFormat("en-NG",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(year,index,1)));
    // A programme spanning New Year belongs to January on the new year's board.
    const rows = events.filter(e=>e.startDate.slice(0,4)<String(year) ? index===0 : e.startDate.slice(0,7)===key);
    return {key,label,rows};
  });
  return <section className="year-programmes" aria-label={year+" events by month"}>
    <div className="month-index">
      <button aria-pressed={!month} onClick={()=>onMonthChange("")}>All year <b>{events.length}</b></button>
      {months.map(({key,label,rows})=><button key={key} data-month={key} aria-pressed={month===key}
        onClick={()=>onMonthChange(key)}><span>{label}</span><abbr title={label}>{label.slice(0,3)}</abbr><b>{rows.length}</b></button>)}
    </div>
    {months.filter(m=>month ? m.key===month : m.rows.length).map(({key,label,rows})=>
      <section className="programme-group" key={key}>
        <h2>{label} {year}</h2>
        <div>{rows.map(renderEvent)}</div>
        {!rows.length && events.length>0 && <p>No matching programmes in {label}. <button onClick={()=>onMonthChange("")}>View all months</button></p>}
      </section>)}
  </section>;
}
