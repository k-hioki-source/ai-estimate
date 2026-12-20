import { adminClient } from '@/lib/google-calendar-auth';
import { convert } from 'html-to-text';

export const dynamic = 'force-dynamic';
const json = (body: unknown, status = 200) =>
  Response.json(body, {status, headers:{'Cache-Control':'private, no-store'}});

export async function GET(request: Request) {
  const token = /^Bearer (\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return json({error:'ログインしてください'},401);
  try {
    const db = adminClient();
    const {data:{user},error} = await db.auth.getUser(token);
    if (error || !user) return json({error:'再ログインしてください'},401);
    const profile = await db.from('profiles').select('role').eq('id',user.id).maybeSingle();
    if (profile.error || profile.data?.role !== 'admin') return json({error:'管理者専用です'},403);
    const q = new URL(request.url).searchParams;
    const host = q.get('site')==='cs'?'www.create-support.co.jp':q.get('site')==='trace'?'syashin-trace.com':'';
    const kind = q.get('kind');
    if (!host || (kind!=='pages' && kind!=='posts')) return json({error:'対象が不正です'},400);
    const url = new URL('https://'+host+'/wp-json/wp/v2/'+kind+'?per_page=10&orderby=modified&_fields=id,title,modified_gmt,link,content');
    const search = q.get('search')?.trim();
    if (search) url.searchParams.set('search',search.slice(0,80));
    const res = await fetch(url,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
    if (!res.ok) throw Error();
    const rows = await res.json();
    if (!Array.isArray(rows)) throw Error();
    const items = rows.map(r=>{
      const link = new URL(r.link);
      if (link.origin!==url.origin || link.username || link.password || !Number.isSafeInteger(r.id)) throw Error();
      const body = convert(r.content.rendered,{wordwrap:false,selectors:[
        {selector:'a',options:{ignoreHref:true}}, {selector:'img',format:'skip'},
        {selector:'script',format:'skip'}, {selector:'style',format:'skip'}
      ]});
      return {id:r.id,title:convert(r.title.rendered)|| (link.pathname==='/'?'トップページ':link.pathname),
        link:link.href,date:r.modified_gmt+'Z',body:body.slice(0,50000),partial:body.length>50000};
    });
    return json({items});
  } catch {
    return json({error:'取得できませんでした。時間をおいて再度お試しください。'},502);
  }
}
