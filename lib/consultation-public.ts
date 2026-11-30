import 'server-only';
import {createHash,randomBytes} from 'node:crypto';
import {Resend} from 'resend';
import {NextRequest} from 'next/server';
import { notificationAddress, notificationFooter } from '@/lib/cs-works/notification-mail';
import {adminClient} from './google-calendar-auth';
export const token=()=>randomBytes(32).toString('base64url');
export const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function bookingOrigin(){const value=process.env.CSWORKS_APP_ORIGIN;if(!value)throw Error('受付URLが未設定です。');const u=new URL(value);if(u.protocol!=='https:'&&!(process.env.NODE_ENV!=='production'&&['localhost','127.0.0.1'].includes(u.hostname)))throw Error('受付URLが不正です。');return u.origin;}
export async function throttle(req:NextRequest,email?:string){
 const ip=req.headers.get('x-vercel-forwarded-for')||req.headers.get('x-forwarded-for')?.split(',')[0]||'unknown';
 const db=adminClient();for(const [key,limit] of [[`ip:${email?'submit':'read'}:${hash(ip)}`,email?10:120],...(email?[[`email:${hash(email.toLowerCase())}`,3]]:[])] as [string,number][]){const {data,error}=await db.rpc('csworks_consultation_throttle',{p_key:key,p_limit:limit});if(error||!data)throw Error('アクセスが集中しています。時間をおいて再度お試しください。');}
}
export async function sendConsultationMailQueue(id?:string){
 if(process.env.VERCEL_ENV!=='production'||process.env.CSWORKS_PUBLIC_BOOKING_EMAIL!=='true')return {sent:0,preview:true};
 const db=adminClient();const cutoff=new Date(Date.now()-23*3600000).toISOString();
 await db.from('consultation_mail_queue').update({state:'failed'}).eq('state','sending').lt('locked_at',new Date(Date.now()-600000).toISOString()).gt('created_at',cutoff);
 let q=db.from('consultation_mail_queue').select('*').in('state',['pending','failed']).gt('created_at',cutoff).lt('attempts',5).order('created_at').limit(20);if(id)q=q.eq('id',id);
 const {data:jobs,error}=await q;if(error)throw error;let sent=0;
 for(const job of jobs??[]){
  if(!job.booking_id&&job.created_at<new Date(Date.now()-3600000).toISOString()){await db.from('consultation_mail_queue').update({state:'expired'}).eq('id',job.id);continue;}
  const {data:claimed,error:ce}=await db.from('consultation_mail_queue').update({state:'sending',attempts:job.attempts+1,locked_at:new Date().toISOString()}).eq('id',job.id).eq('state',job.state).eq('attempts',job.attempts).select('id').maybeSingle();if(ce)throw ce;if(!claimed)continue;
  try{
   if(!process.env.RESEND_API_KEY||!process.env.FROM_EMAIL)throw Error('メール設定を確認してください。');
   const r=await new Resend(process.env.RESEND_API_KEY).emails.send({...notificationAddress(process.env.FROM_EMAIL),to:job.recipient,subject:job.subject,text:job.body+'\n\n'+notificationFooter},{idempotencyKey:'consultation-'+job.id});if(r.error)throw Error('メール送信失敗');
   const {error:se}=await db.from('consultation_mail_queue').update({state:'sent',sent_at:new Date().toISOString()}).eq('id',job.id);if(se)throw se;sent++;
  }catch{await db.from('consultation_mail_queue').update({state:'failed'}).eq('id',job.id);}
 }
 return {sent};
}
export async function queueConsultationMail(to:string,subject:string,body:string,bookingId?:string){
 const db=adminClient();const live=process.env.VERCEL_ENV==='production'&&process.env.CSWORKS_PUBLIC_BOOKING_EMAIL==='true';
 const dedupe=hash(to+'|'+subject+'|'+body);
 const {error}=await db.from('consultation_mail_queue').upsert({dedupe_key:dedupe,recipient:to,subject,body,booking_id:bookingId??null,state:live?'pending':'captured'},{onConflict:'dedupe_key',ignoreDuplicates:true});if(error)throw error;
 if(live){const {data:row,error:re}=await db.from('consultation_mail_queue').select('id').eq('dedupe_key',dedupe).single();if(re)throw re;await sendConsultationMailQueue(row.id);}
 return {preview:!live};
}
export async function limitedBody(req:NextRequest){
 const reader=req.body?.getReader();if(!reader)throw Error('入力がありません。');let size=0;const chunks:Uint8Array[]=[];
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16000){await reader.cancel();throw Error('入力が長すぎます。');}chunks.push(value);}return JSON.parse(Buffer.concat(chunks).toString()) as Record<string,unknown>;
}
