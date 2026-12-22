import { matchesSundayRosterColumn, sundayRosterColumns, type RosterClass, type SundayRosterColumn } from "./sunday-roster-columns";

export type RosterService = { id:number; name:string; serviceDate:string; serviceType:string; startsAt?:string };
type AssignmentKey = {
  assignmentDate:string; serviceSessionId?:number|null; serviceType?:string|null;
  dutyCode:string; classId?:number|null; status:string;
};
type Slot<T> = {column:SundayRosterColumn; items:T[]};
export type PlanSection<T> = {date:string; service?:RosterService; order:number; slots:Slot<T>[]};
export const serviceLabel = (order:number) => ["First", "Second", "Third"][order] + " Service";

export function rosterPlan<T extends AssignmentKey>(
  dates:string[], sessions:RosterService[], classes:RosterClass[], assignments:T[], sunday:boolean,
  dutyFilter:string, matchesOnly:boolean,
) {
  const columns:SundayRosterColumn[] = sunday ? sundayRosterColumns(classes,true) : [
    {label:"Prayers",code:"PRAYERS"}, {label:"Lesson plan review",code:"LESSON_PLAN_REVIEW"},
  ];
  return dates.flatMap(date => {
    const services = sessions.filter(s=>s.serviceDate===date && s.serviceType);
    const day = assignments.filter(a=>a.assignmentDate===date && !["CANCELLED","REPLACED"].includes(a.status));
    const schedule:(RosterService|undefined)[] = sunday ? services : [undefined];
    return schedule.map((service,order):PlanSection<T> => {
      const people = day.filter(a=>service ? a.serviceSessionId != null
        ? Number(a.serviceSessionId)===service.id
        : a.serviceType ? a.serviceType===service.serviceType : services.length===1
        : !a.serviceSessionId);
      // Old rosters may contain a catch-all team. Keep those people visible
      // under their actual session without requiring an extra slot every week.
      const roles = service && people.some(a=>a.dutyCode==="FIRST_SERVICE_TEAM")
        ? [...columns,{label:"Service support",code:"FIRST_SERVICE_TEAM"}] : columns;
      const slots = roles.filter(c=>!dutyFilter||c.code===dutyFilter)
        .map(column=>({column,items:people.filter(a=>matchesSundayRosterColumn(a,column))}))
        .filter(slot=>!matchesOnly||slot.items.length);
      return {date, service, order, slots};
    });
  });
}
