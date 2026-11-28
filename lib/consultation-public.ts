import 'server-only';
import {createHash,randomBytes} from 'node:crypto';
import {Resend} from 'resend';
import {NextRequest} from 'next/server';
import {adminClient} from './google-calendar-auth';
export const token=()=>randomBytes(32).toString('base64url');
export const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export function bookingOrigin(){const value=process.env.CSWORKS_APP_ORIGIN;if(!value)throw Error('受付URLが未設定です。');const u=new URL(value);if(u.protocol!=='https:'&&!(process.env.NODE_ENV!=='production'&&['localhost','127.0.0.1'].includes(u.hostname)))throw Error('受付URLが不正です。');return u.origin;}
export async function throttle(req:NextRequest,email?:string){
 const ip=req.headers.get('x-vercel-forwarded-for')||req.headers.get('x-forwarded-for')?.split(',')[0]||'unknown';
 const db=adminClient();for(const [key,limit] of [[`ip:${email?'submit':'read'}:${hash(ip)}`,email?10:120],...(email?[[`email:${hash(email.toLowerCase())}`,3]]:[])] as [string,number][]){const {data,error}=await db.rpc('csworks_consultation_throttle',{p_key:key,p_limit:limit});if(error||!data)throw Error('アクセスが集中しています。時間をおいて再度お試しください。');}
}
export async function queueConsultationMail(to:string,subject:string,body:string,bookingId?:string){
 const db=adminClient();const live=process.env.VERCEL_ENV==='production'&&process.env.CSWORKS_PUBLIC_BOOKING_EMAIL==='true';
 const {data:row,error}=await db.from('consultation_mail_queue').upsert({dedupe_key:hash(to+'|'+subject+'|'+body),recipient:to,subject,body,booking_id:bookingId??null,state:live?'pending':'captured'},{onConflict:'dedupe_key',ignoreDuplicates:true}).select('id').maybeSingle();if(error)throw error;if(!row)return {preview:!live};
 if(live){
  if(!process.env.RESEND_API_KEY||!process.env.FROM_EMAIL)throw Error('メール設定を確認してください。');
  const r=await new Resend(process.env.RESEND_API_KEY).emails.send({from:process.env.FROM_EMAIL,to,subject,text:body},{idempotencyKey:'consultation-'+row.id});
  await db.from('consultation_mail_queue').update({state:r.error?'failed':'sent'}).eq('id',row.id);
  if(r.error)throw Error('確認メールの送信に失敗しました。');
 }
 return {preview:!live};
}
export async function limitedBody(req:NextRequest){
 const reader=req.body?.getReader();if(!reader)throw Error('入力がありません。');let size=0;const chunks:Uint8Array[]=[];
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>16000){await reader.cancel();throw Error('入力が長すぎます。');}chunks.push(value);}return JSON.parse(Buffer.concat(chunks).toString()) as Record<string,unknown>;
}
