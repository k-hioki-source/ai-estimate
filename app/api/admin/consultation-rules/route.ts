import {NextRequest,NextResponse} from 'next/server';
import {requireAdmin} from '../../../../lib/google-calendar-auth';
import {publicBookingEnabled} from '../../../../lib/consultation-availability';
import {limitedBody} from '../../../../lib/consultation-public';
const json=(b:unknown,s=200)=>NextResponse.json(b,{status:s,headers:{'Cache-Control':'no-store'}});
export async function GET(req:NextRequest){
 if(!publicBookingEnabled)return json({error:'Not found'},404);
 try{const a=await requireAdmin(req.headers.get('authorization'));if(!a)return json({error:'管理者権限が必要です。'},403);
 const {data,error}=await a.db.from('consultation_availability_rules').select('*').order('on_date').order('weekday');if(error)throw error;
 const {data:mail,error:me}=await a.db.from('consultation_mail_queue').select('id,recipient,subject,body,state,created_at').in('state',['captured','failed','pending']).order('created_at',{ascending:false}).limit(30);if(me)throw me;
 return json({rules:data,mail});}catch{return json({error:'受付設定を取得できません。'},503);}
}
export async function POST(req:NextRequest){
 if(!publicBookingEnabled)return json({error:'Not found'},404);
 try{const a=await requireAdmin(req.headers.get('authorization'));if(!a)return json({error:'管理者権限が必要です。'},403);
 const b=await limitedBody(req);
 if(b.action==='link'){
  if(typeof b.bookingId!=='string'||typeof b.intakeId!=='string')return json({error:'案件を指定してください。'},400);
  const {data:i,error:ie}=await a.db.from('project_intakes').select('project_id').eq('id',b.intakeId).single();if(ie)throw ie;
  const {error}=await a.db.from('consultation_bookings').update({project_id:i.project_id,updated_at:new Date().toISOString()}).eq('id',b.bookingId).is('project_id',null);if(error)throw error;return json({ok:true});
 }
 if(b.action==='delete'){if(typeof b.id!=='string')return json({error:'予定を指定してください。'},400);const {error}=await a.db.from('consultation_availability_rules').delete().eq('id',b.id);if(error)throw error;return json({ok:true});}
 const r=b.rule as Record<string,unknown>|undefined;
 if(!r||!['open','closed'].includes(String(r.kind))||!Number.isInteger(r.starts_minute)||!Number.isInteger(r.ends_minute)||Number(r.starts_minute)<0||Number(r.ends_minute)>1440||Number(r.starts_minute)>=Number(r.ends_minute)||Number(r.starts_minute)%30||Number(r.ends_minute)%30)return json({error:'時間帯は30分単位で入力してください。'},400);
 const weekday=r.weekday===null?null:Number(r.weekday),date=r.on_date===null?null:String(r.on_date);
 if((weekday===null)===(date===null)||weekday!==null&&(!Number.isInteger(weekday)||weekday<0||weekday>6)||date!==null&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))))return json({error:'曜日または日付を指定してください。'},400);
 const {error}=await a.db.from('consultation_availability_rules').insert({weekday,on_date:date,starts_minute:r.starts_minute,ends_minute:r.ends_minute,kind:r.kind});if(error)throw error;return json({ok:true});
 }catch{return json({error:'受付設定を保存できません。'},503);}
}
