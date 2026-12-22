"use client";

import type { MinistryEvent } from "@/lib/events";
export function eventsInYear(events:MinistryEvent[],year:number){return events.filter(e=>e.startDate<=year+"-12-31"&&e.endDate>=year+"-01-01").sort((a,b)=>a.startDate.localeCompare(b.startDate)||a.name.localeCompare(b.name));}
export function eventYears(events:MinistryEvent[],now:Date){const current=Number(new Intl.DateTimeFormat("en",{year:"numeric",timeZone:"Africa/Lagos"}).format(now)),years=new Set(Array.from({length:9},(_,i)=>current-5+i));for(const event of events){const start=Number(event.startDate.slice(0,4)),end=Number(event.endDate.slice(0,4));for(let year=start;year<=end&&year<=start+100;year++)years.add(year);}return [...years].sort((a,b)=>b-a);}
export function monthsInYear(year:number) {
  return Array.from({length:12},(_,index)=>({
    key:year+"-"+String(index+1).padStart(2,"0"),
    label:new Intl.DateTimeFormat("en-NG",{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(year,index,1)))
  }));
}

// Keep a cross-year programme in January on the second year's schedule.
export function byEventMonth(events: MinistryEvent[],year:number,month:string) {
  return events.filter(event=> !month || (event.startDate.slice(0,4)<String(year) ? year+"-01" : event.startDate.slice(0,7))===month);
}
