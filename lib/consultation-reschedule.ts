import 'server-only';
import {adminClient} from './google-calendar-auth';
import {allowedConsultationTime} from './consultation-availability';
import {consultationHost,googleBusy,createConsultationEvent,removeGoogleEvent} from './consultation-google';
import {bookingOrigin,queueConsultationMail} from './consultation-public';
export async function rescheduleConsultation(oldId:string,startValue:string,manageSecret?:string){
 const db=adminClient();const {data:old,error}=await db.from('consultation_bookings').select('*').eq('id',oldId).single();if(error)throw error;
 const start=Date.parse(startValue),end=start+Date.parse(old.ends_at)-Date.parse(old.starts_at);
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(start));
 if(!Number.isFinite(start)||start<Date.now()+86400000||start>Date.now()+60*86400000||!(await allowedConsultationTime(day,start,end)))throw Error('予約できない日時です。');
 const host=await consultationHost(old.staff_id);
 const {data:existing,error:ee}=await db.from('consultation_replacements').select('new_id').eq('old_id',oldId).maybeSingle();if(ee)throw ee;
 if(!existing){const busy=await googleBusy(host.token,host.calendarId,start-900000,end+900000);if(busy.some(v=>start<v.end+900000&&end>v.start-900000))throw Error('この時間は予約済みです。');}
 let nextId=existing?.new_id;
 if(!nextId){const {data,error:e}=await db.rpc('csworks_reserve_replacement',{p_old:oldId,p_start:new Date(start).toISOString()});if(e)throw Error('予約が変更されています。再読込してください。');nextId=data;}
 const {data:next,error:ne}=await db.from('consultation_bookings').select('*').eq('id',nextId).single();if(ne)throw ne;
 if(Date.parse(next.starts_at)!==start)throw Error('別の日程変更を処理中です。');
 const manageUrl=manageSecret?bookingOrigin()+'/consultations#manage='+nextId+'.'+manageSecret:bookingOrigin()+'/mypage/consultations/history';
 if(next.status==='confirmed')return {ok:true,manageUrl};
 const event=await createConsultationEvent(host,next);
 if(old.google_event_id)await removeGoogleEvent(host.token,host.calendarId,old.google_event_id);
 const {error:fe}=await db.rpc('csworks_finish_replacement',{p_old:oldId,p_new:nextId,p_event:event.eventId,p_url:event.url});if(fe)throw Error('日程変更の同期を再試行してください。');
 let email:string|undefined;
 if(old.customer_id){const {data:u}=await db.auth.admin.getUserById(old.customer_id);email=u.user?.email;}else{const {data:c}=await db.from('consultation_guest_contacts').select('email').eq('booking_id',oldId).single();email=c?.email;}
 const body=`オンライン相談の日程を変更しました。\n変更前：${new Date(old.starts_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}\n変更後：${new Date(next.starts_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}\n\n予約の確認：${manageUrl}`;
 if(email)await queueConsultationMail(email,'【CS Works】オンライン相談の日程変更',body,nextId);
 if(process.env.NOTIFY_TO_EMAIL)await queueConsultationMail(process.env.NOTIFY_TO_EMAIL,'【CS Works】オンライン相談の日程変更',body,nextId);
 return {ok:true,manageUrl};
}
