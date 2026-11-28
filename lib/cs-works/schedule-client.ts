import {getSupabaseBrowserClient} from '../supabase/client';
import type {ScheduleData} from './schedule';
export async function scheduleRequest(projectId?:string,body?:Record<string,unknown>):Promise<ScheduleData>{
 const {data}=await getSupabaseBrowserClient().auth.getSession();if(!data.session)throw Error('ログインが必要です。');
 const r=await fetch('/api/cs-works/schedule'+(!body&&projectId?'?projectId='+encodeURIComponent(projectId):''),{method:body?'POST':'GET',headers:{Authorization:'Bearer '+data.session.access_token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,cache:'no-store'});
 const result=await r.json();if(!r.ok)throw Error(result.error||'通信に失敗しました。');return result;
}
