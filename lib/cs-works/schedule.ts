export const scheduleEnabled = process.env.NEXT_PUBLIC_CSWORKS_SCHEDULE === 'true';
export const standardPhases = ['資料確認・制作準備','制作','社内校正','初稿提出','お客様確認','修正','最終納品'];
export type Phase = {id:string;project_id?:string;name:string;starts_on:string;ends_on:string;position:number;status:'not_started'|'active'|'complete'|'paused';planned:number;completed:number;progress:number;is_public:boolean;notes:string;internal_notes?:string};
export type Progress = {mode:'counts'|'items'|'phases';total:number;unstarted:number;producing:number;proofing?:number;finished:number;approved:number;delivered:number;isProofing:boolean;productionPercent:number|null;deliveryPercent:number|null;updatedAt:string|null};
export type ScheduleItem = {id:string;name:string;number:string;state:string;stage:'not_started'|'producing'|'proofing'|'ready'};
export type ScheduleProject = {id:string;title:string;project_code:string;status:string;user_id:string;company_name:string|null;confirmed_deadline:string|null;version:number;phases:Phase[];progress:Progress;items:ScheduleItem[]};
export type Meeting = {id:string;project_id:string|null;title:string;starts_at:string;ends_at:string;status:string;meet_url:string|null};
export type ScheduleData = {admin:boolean;projects:ScheduleProject[];bookings:Meeting[]};
export const dayNumber=(s:string)=>Math.floor(Date.parse(`${s}T00:00:00Z`)/86400000);
export const addDays=(s:string,n:number)=>new Date((dayNumber(s)+n)*86400000).toISOString().slice(0,10);
export const todayTokyo=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function movePhase(p:Phase,days:number,edge:'move'|'start'|'end'):Phase {
 const starts_on=edge==='end'?p.starts_on:addDays(p.starts_on,days),ends_on=edge==='start'?p.ends_on:addDays(p.ends_on,days);
 if(starts_on>ends_on)throw Error('終了日は開始日以降にしてください。');
 return {...p,starts_on,ends_on};
}
export function validateCounts(p:Pick<Progress,'total'|'unstarted'|'producing'|'proofing'|'finished'|'approved'|'delivered'>){
 const values=[p.total,p.unstarted,p.producing,p.proofing??0,p.finished,p.approved,p.delivered];
 if(values.some(n=>!Number.isSafeInteger(n)||n<0||n>1000000))throw Error('点数は0〜1,000,000の整数で入力してください。');
 if(p.total!==p.unstarted+p.producing+(p.proofing??0)+p.finished)throw Error('総点数と、未着手＋制作中＋校正中＋制作完了の合計を合わせてください。');
 if(p.approved>p.finished||p.delivered>p.approved)throw Error('納品済み≦確認済み≦制作完了にしてください。');
}
export const phasePercent=(p:Phase)=>p.planned>0?Math.round(p.completed/p.planned*100):p.progress;
