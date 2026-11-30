import 'server-only';
import { notificationAddress, notificationFooter } from './notification-mail';
import {Resend} from 'resend';
import {adminClient} from '../google-calendar-auth';
type PublicDate={id:string;name:string;start:string;end:string};
/** Preview never sends customer mail. Enable only as part of the approved release. */
export async function sendScheduleNotifications(projectId?:string){
 if(process.env.VERCEL_ENV!=='production'||process.env.CSWORKS_SCHEDULE_EMAIL!=='true')return {sent:0,preview:true};
 const db=adminClient();
 // Retry interrupted sends inside the provider idempotency window. Older jobs require manual review.
 await db.from('project_schedule_notifications').update({state:'failed'}).eq('state','sending').lt('locked_at',new Date(Date.now()-600000).toISOString()).gt('created_at',new Date(Date.now()-23*3600000).toISOString());
 const apiKey=process.env.RESEND_API_KEY,from=process.env.FROM_EMAIL;
 if(!apiKey||!from)throw Error('Schedule mail configuration missing');
 let query=db.from('project_schedule_notifications').select('id,project_id,changes,attempts,state,created_at').in('state',['pending','failed']).lt('attempts',5).order('created_at').limit(20);
 if(projectId)query=query.eq('project_id',projectId);
 const {data:jobs,error}=await query;if(error)throw error;
 let sent=0;
 for(const job of jobs??[]){
  if(job.attempts>0&&Date.parse(job.created_at)<Date.now()-23*3600000)continue;
  const {data:claimed,error:claimError}=await db.from('project_schedule_notifications').update({state:'sending',attempts:job.attempts+1,locked_at:new Date().toISOString()}).eq('id',job.id).eq('state',job.state).eq('attempts',job.attempts).select('id').maybeSingle();
  if(claimError)throw claimError;if(!claimed)continue;
  try{
   const {data:project,error:pe}=await db.from('projects').select('title,user_id').eq('id',job.project_id).single();if(pe)throw pe;
   const {data:customer,error:ce}=await db.auth.admin.getUserById(project.user_id);if(ce||!customer.user?.email)throw Error('Customer email unavailable');
   const before=job.changes.before as PublicDate[],after=job.changes.after as PublicDate[];
   const lines=[...new Set([...before.map(p=>p.id),...after.map(p=>p.id)])].flatMap(id=>{const a=before.find(p=>p.id===id),b=after.find(p=>p.id===id);if(JSON.stringify(a)===JSON.stringify(b))return [];return [`${b?.name??a?.name}\n変更前：${a?`${a.start}～${a.end}`:'予定なし'}\n変更後：${b?`${b.start}～${b.end}`:'掲載終了'}`];});
   const origin=process.env.NEXT_PUBLIC_SITE_URL||'https://estimate.create-support.co.jp';
   const result=await new Resend(apiKey).emails.send({...notificationAddress(from),to:customer.user.email,subject:`【CS Works】制作スケジュール更新｜${project.title}`,text:`${project.title} の制作スケジュールを更新しました。\n\n${lines.join('\n\n')}\n\n詳細：${origin}/mypage/projects/${job.project_id}\n\n${notificationFooter}\n株式会社クリエイトサポート`},{idempotencyKey:'schedule-'+job.id});
   if(result.error)throw Error('Mail send failed');
   const {error:se}=await db.from('project_schedule_notifications').update({state:'sent',sent_at:new Date().toISOString()}).eq('id',job.id);if(se)throw se;sent++;
  }catch{await db.from('project_schedule_notifications').update({state:'failed'}).eq('id',job.id);}
 }
 return {sent};
}
