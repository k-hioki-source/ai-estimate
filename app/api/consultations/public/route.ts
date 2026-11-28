import {rescheduleConsultation} from '../../../../lib/consultation-reschedule';
import {NextRequest,NextResponse} from 'next/server';
import {adminClient} from '../../../../lib/google-calendar-auth';
import {publicBookingEnabled,allowedConsultationTime} from '../../../../lib/consultation-availability';
import {bookingOrigin,hash,token,throttle,queueConsultationMail,limitedBody} from '../../../../lib/consultation-public';
import {consultationHost,googleBusy,createConsultationEvent,removeGoogleEvent} from '../../../../lib/consultation-google';
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}});
const tokyo=(time:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(time));
export async function POST(req:NextRequest){
 if(!publicBookingEnabled)return json({error:'Not found'},404);
 try{
  const b=await limitedBody(req);const db=adminClient();
  if(b.action==='request'){
   if(typeof b.email!=='string'||!/^\S+@\S+\.\S+$/.test(b.email)||b.email.length>254||typeof b.company!=='string'||!b.company.trim()||b.company.length>200||typeof b.name!=='string'||!b.name.trim()||b.name.length>100||typeof b.notes!=='string'||!b.notes.trim()||b.notes.length>2000||b.website)return json({error:'会社名・担当者名・メール・相談内容を確認してください。'},400);
   await throttle(req,b.email);
   const start=Date.parse(String(b.start)),end=start+1800000;
   if(!Number.isFinite(start)||start<Date.now()+86400000||start>Date.now()+60*86400000||!(await allowedConsultationTime(tokyo(start),start,end)))return json({error:'予約できない日時です。'},400);
   const secret=token();const {data:r,error}=await db.from('consultation_requests').insert({token_hash:hash(secret),email:b.email.trim().toLowerCase(),company_name:b.company.trim(),contact_name:b.name.trim(),notes:b.notes.trim(),starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString()}).select('id').single();if(error)throw error;
   const mail=await queueConsultationMail(b.email,'【CS Works】オンライン相談のメールアドレス確認',`以下のリンクから内容を確認し、予約を確定してください。リンクの有効期限は1時間です。\nこの時点では予約は確定していません。\n\n${bookingOrigin()}/consultations#verify=${r.id}.${secret}`);
   return json({ok:true,preview:mail.preview});
  }
  await throttle(req);
  if(b.action==='verify'){
   if(typeof b.token!=='string'||b.token.length>100)return json({error:'確認リンクが不正です。'},400);
   const [requestId,secret]=b.token.split('.');
   const {data:r,error}=await db.from('consultation_requests').select('*').eq('id',requestId).eq('token_hash',hash(secret||'')).gt('expires_at',new Date().toISOString()).single();if(error||!r)return json({error:'確認リンクが無効か、有効期限が切れています。'},403);
   if(b.confirm!==true)return json({request:{company:r.company_name,name:r.contact_name,start:r.starts_at,end:r.ends_at,notes:r.notes}});
   const host=await consultationHost();
   if(!r.booking_id){const start=Date.parse(r.starts_at),end=Date.parse(r.ends_at);if(!(await allowedConsultationTime(tokyo(start),start,end)))return json({error:'受付予定が変更されました。日時を選び直してください。'},409);const busy=await googleBusy(host.token,host.calendarId,start-900000,end+900000);if(busy.some(v=>start<v.end+900000&&end>v.start-900000))return json({error:'この日時は予約済みです。日時を選び直してください。'},409);}
   // The management token is derived with a server secret so retries reproduce the same URL.
   const {createHmac}=await import('node:crypto');const key=process.env.CSWORKS_BOOKING_TOKEN_KEY;if(!key||key.length<32)throw Error('予約の認証設定を確認してください。');
   const manage=createHmac('sha256',key).update(r.id+':'+secret).digest('base64url');
   const {data:bid,error:re}=await db.rpc('csworks_reserve_guest',{p_request_id:r.id,p_hash:hash(secret),p_staff:host.id,p_manage_hash:hash(manage)});if(re)return json({error:re.code==='23P01'?'この日時は予約済みです。':'予約を確保できませんでした。'},409);
   const {data:booking,error:be}=await db.from('consultation_bookings').select('*').eq('id',bid).single();if(be)throw be;
   const manageUrl=bookingOrigin()+'/consultations#manage='+bid+'.'+manage;
   if(booking.status==='confirmed')return json({ok:true,manageUrl});
   if(booking.status!=='pending')return json({error:'この予約は終了しています。'},409);
   const event=await createConsultationEvent(host,booking);
   const {data:confirmed,error:ue}=await db.from('consultation_bookings').update({google_event_id:event.eventId,google_meet_url:event.url,status:'confirmed',updated_at:new Date().toISOString()}).eq('id',bid).eq('status','pending').select('id').maybeSingle();if(ue)throw ue;if(!confirmed)return json({ok:true,manageUrl});
   await queueConsultationMail(r.email,'【CS Works】オンライン相談の予約確定',`${r.contact_name} 様\n\n相談日時：${new Date(r.starts_at).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})}（30分）\n\n参加・予約管理：${manageUrl}\n参加リンクは開始30分前から終了時刻まで表示されます。`,bid);
   if(process.env.NOTIFY_TO_EMAIL)await queueConsultationMail(process.env.NOTIFY_TO_EMAIL,'【CS Works】新規オンライン相談予約',`${r.company_name}／${r.contact_name}\n${r.starts_at}\n${r.notes}\n管理画面でご確認ください。`,bid);
   return json({ok:true,manageUrl});
  }
  if(typeof b.token!=='string'||b.token.length>100)return json({error:'予約リンクを確認してください。'},403);
  const [bid,secret]=b.token.split('.');const {data:c,error:ce}=await db.from('consultation_guest_contacts').select('*').eq('booking_id',bid).eq('token_hash',hash(secret||'')).gt('expires_at',new Date().toISOString()).single();if(ce||!c)return json({error:'予約リンクが無効か期限切れです。'},403);
  const {data:r,error:re}=await db.from('consultation_bookings').select('*').eq('id',bid).single();if(re)throw re;
  if(b.action==='manage')return json({booking:{id:r.id,title:r.title,start:r.starts_at,end:r.ends_at,status:r.status,company:c.company_name,name:c.contact_name,notes:r.notes,meetUrl:r.status==='confirmed'&&Date.now()>=Date.parse(r.starts_at)-1800000&&Date.now()<=Date.parse(r.ends_at)?r.google_meet_url:null}});
  if(b.action==='reschedule'&&typeof b.start==='string')return json(await rescheduleConsultation(bid,b.start,secret));
  if(b.action==='cancel'){
   const {data:pendingChange}=await db.from('consultation_replacements').select('new_id').eq('old_id',bid).maybeSingle();if(pendingChange)return json({error:'日程変更の処理中です。変更処理を完了してください。'},409);
   if(r.status==='cancelled')return json({ok:true});if(r.status!=='confirmed'||Date.parse(r.starts_at)<Date.now()+86400000)return json({error:'開始24時間以内のキャンセルは運営へお問い合わせください。'},409);
   const host=await consultationHost(r.staff_id);if(r.google_event_id)await removeGoogleEvent(host.token,host.calendarId,r.google_event_id);
   const {error:e}=await db.from('consultation_bookings').update({status:'cancelled',updated_at:new Date().toISOString()}).eq('id',bid).eq('status','confirmed');if(e)throw e;
   await queueConsultationMail(c.email,'【CS Works】オンライン相談キャンセル',`${r.starts_at}の相談をキャンセルしました。`,bid);return json({ok:true});
  }
  return json({error:'操作が不正です。'},400);
 }catch(e){return json({error:e instanceof Error&&/アクセス|設定|入力|会議|受付/.test(e.message)?e.message:'処理を完了できませんでした。時間をおいて再度お試しください。'},503);}
}
