import 'server-only';
import {adminClient} from './google-calendar-auth';
import {getConsultationHours,timeMinutes,epochForMinutes} from './consultation-hours';
import {isJapaneseNationalHoliday} from './jp-holidays';
export type AvailabilityRule={id:string;weekday:number|null;on_date:string|null;starts_minute:number;ends_minute:number;kind:'open'|'closed'};
export const publicBookingEnabled=process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING==='true';
export async function consultationWindows(date:string):Promise<{start:number;end:number}[]>{
 const weekday=new Date(date+'T12:00:00+09:00').getUTCDay();
 const hours=await getConsultationHours();
 let rules:AvailabilityRule[]=[];
 if(publicBookingEnabled){const {data,error}=await adminClient().from('consultation_availability_rules').select('*').or(`on_date.eq.${date},weekday.eq.${weekday}`);if(error)throw error;rules=data??[];}
 const specific=rules.filter(r=>r.on_date===date&&r.kind==='open'),weekly=rules.filter(r=>r.weekday===weekday&&r.kind==='open');
 let windows=specific.length?specific:weekly.length&&!isJapaneseNationalHoliday(date)?weekly:weekday!==0&&weekday!==6&&!isJapaneseNationalHoliday(date)?[{starts_minute:timeMinutes(hours.start),ends_minute:timeMinutes(hours.end)}]:[];
 // Closed ranges override all openings. Default lunch break remains until an explicit opening overrides it.
 const closed=rules.filter(r=>r.kind==='closed');
 if(!specific.length&&!weekly.length)closed.push({id:'lunch',weekday,on_date:null,starts_minute:720,ends_minute:780,kind:'closed'});
 let intervals=windows.map(w=>({start:w.starts_minute,end:w.ends_minute}));
 for(const b of closed)intervals=intervals.flatMap(w=>b.ends_minute<=w.start||b.starts_minute>=w.end?[w]:[{start:w.start,end:Math.min(w.end,b.starts_minute)},{start:Math.max(w.start,b.ends_minute),end:w.end}].filter(x=>x.start<x.end));
 return intervals.map(w=>({start:epochForMinutes(date,w.start),end:epochForMinutes(date,w.end)}));
}
export async function allowedConsultationTime(date:string,start:number,end:number){return (await consultationWindows(date)).some(w=>start>=w.start&&end<=w.end&&(start-w.start)%1800000===0);}
