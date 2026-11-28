import { NextRequest,NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { scheduleEnabled } from '../../../../lib/cs-works/schedule';
import {sendScheduleNotifications} from '../../../../lib/cs-works/schedule-notifications';
export const dynamic='force-dynamic';
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
async function actor(req:NextRequest){
 const token=req.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];if(!token)return null;
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:`Bearer ${token}`}}});
 const {data,error}=await db.auth.getUser(token);return !error&&data.user?db:null;
}
function failure(e:{code?:string}){
 if(e.code==='42501')return reply({error:'このスケジュールを操作する権限がありません。'},403);
 if(e.code==='40001'||e.code==='23505')return reply({error:'別の画面で更新されました。再読込してから変更してください。'},409);
 if(['22023','23514','23502','22P02','22007','22008','22003'].includes(e.code??''))return reply({error:'日程・点数・公開予定の確認を見直してください。'},400);
 return reply({error:'スケジュールを保存・取得できませんでした。再度お試しください。'},503);
}
export async function GET(req:NextRequest){
 if(!scheduleEnabled)return reply({error:'Not found'},404);
 try{const db=await actor(req);if(!db)return reply({error:'ログインが必要です。'},401);
 const id=req.nextUrl.searchParams.get('projectId');if(id&&!uuid(id))return reply({error:'案件IDが不正です。'},400);
 const {data,error}=await db.rpc('csworks_get_schedule',{p_project_id:id||null});return error?failure(error):reply(data);
 }catch{return failure({});}
}
export async function POST(req:NextRequest){
 if(!scheduleEnabled)return reply({error:'Not found'},404);
 try{const db=await actor(req);if(!db)return reply({error:'ログインが必要です。'},401);
 const reader=req.body?.getReader();if(!reader)return reply({error:'入力がありません。'},400);
 const chunks:Uint8Array[]=[];let size=0;
 while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>500000){await reader.cancel();return reply({error:'入力が大きすぎます。'},413);}chunks.push(value);}
 let b;try{b=JSON.parse(Buffer.concat(chunks).toString());}catch{return reply({error:'形式が不正です。'},400);}
 if(!b||!uuid(b.projectId)||!uuid(b.requestId)||!Number.isSafeInteger(b.version)||b.version<0||!Array.isArray(b.phases)||typeof b.confirmPublic!=='boolean')return reply({error:'入力を確認してください。'},400);
 const {data,error}=await db.rpc('csworks_save_schedule',{p_project_id:b.projectId,p_version:b.version,p_request_id:b.requestId,p_phases:b.phases,p_progress:b.progress,p_confirm_public:b.confirmPublic,p_items:b.items??[]});
 if(error)return failure(error);
 await sendScheduleNotifications(b.projectId).catch(()=>undefined);
 return reply(data);
 }catch{return failure({});}
}
