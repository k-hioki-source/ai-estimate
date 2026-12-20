import {requireAdmin} from '@/lib/google-calendar-auth';

export const dynamic='force-dynamic';
function reply(data:unknown,status=200) {
  return Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
}

async function handle(req:Request) {
  try {
    const admin=await requireAdmin(req.headers.get('authorization'));
    if(!admin) return reply({error:'管理者でログインしてください。'},403);
    const {CSWM_USER,CSWM_APP_PASSWORD,CSWM_ADMIN_ID}=process.env;
    if(!CSWM_USER || !CSWM_APP_PASSWORD || !CSWM_ADMIN_ID)
      return reply({error:'接続準備中です。WordPressへの書き込みは無効です。'},503);
    if(admin.user.id!==CSWM_ADMIN_ID) return reply({error:'接続担当者専用です。'},403);
    let payload:string|undefined;
    if(req.method==='POST'){
      if(req.headers.get('origin')!==new URL(req.url).origin || !req.headers.get('content-type')?.startsWith('application/json'))
        return reply({error:'送信元を確認してください。'},403);
      const {action,version,body}=await req.json();
      if(typeof version!=='string'|| !/^[0-9a-f]{64}$/.test(version)
        || !['save','restore'].includes(action)
        || (action==='save' && (typeof body!=='string'||!body.trim()||Buffer.byteLength(body)>10000||/[<>\[\]\r\x00]/.test(body))))
        return reply({error:'本文はプレーンテキストで1万バイト以内にしてください。'},400);
      payload=JSON.stringify({action,version,body:action==='save'?body:undefined});
    }
    const res=await fetch('https://www.create-support.co.jp/wp-json/cs-works/v1/pilot',{
      method:req.method,body:payload,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(18000),
      headers:{'Content-Type':'application/json',Authorization:'Basic '+Buffer.from(CSWM_USER+':'+CSWM_APP_PASSWORD).toString('base64')}
    });
    if(res.status===409) return reply({error:'内容・対象・編集中の状態を確認し、再読み込みしてください。'},409);
    if(!res.ok) throw Error();
    const {id,body,version,previous}=await res.json();
    if(!Number.isSafeInteger(id)||typeof body!=='string'||typeof version!=='string'||!(previous===null||typeof previous==='string')) throw Error();
    return reply({id,body,version,previous});
  }catch{
    return reply({error:'結果を確認できませんでした。再送前に読み直してください。'},502);
  }
}
export const GET=handle;
export const POST=handle;
