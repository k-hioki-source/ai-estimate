import 'server-only';
import {adminClient,decryptToken} from './google-calendar-auth';
const TIMEZONE='Asia/Tokyo';
export async function accessToken(refresh: string): Promise<string> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error('Google credentials missing');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: decryptToken(refresh), grant_type: 'refresh_token' }),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Google refresh failed (${response.status})`);
  const data = await response.json() as { access_token?: string };
  if (!data.access_token) throw new Error('Google access token missing');
  return data.access_token;
}

export async function googleBusy(token: string, calendarId: string, start: number, end: number) {
  const response = await fetch('https://www.googleapis.com/calendar/v3/freeBusy', {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ timeMin: new Date(start).toISOString(), timeMax: new Date(end).toISOString(), timeZone: TIMEZONE, items: [{ id: calendarId }] }),
    cache: 'no-store',
  });
  if (!response.ok) throw new Error(`Google freeBusy failed (${response.status})`);
  const data = await response.json() as { calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }> };
  const calendar = data.calendars?.[calendarId];
  if (!calendar || !Array.isArray(calendar.busy) || (calendar.errors?.length ?? 0)) throw new Error('Google freeBusy calendar error');
  return calendar.busy.map(v => ({ start: Date.parse(v.start), end: Date.parse(v.end) }));
}

export async function removeGoogleEvent(token: string, calendarId: string, eventId: string) {
  if(process.env.VERCEL_ENV!=='production'&&process.env.CSWORKS_BOOKING_EXTERNAL_WRITES!=='test')throw Error('検証用Google連携の設定が必要です。');
  const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  const response = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' });
  if (!response.ok && response.status !== 404 && response.status !== 410) throw new Error(`Google event cleanup failed (${response.status})`);
}

export async function consultationHost(staffId?:string){
 const db=adminClient();let q=db.from('google_calendar_connections').select('user_id,encrypted_refresh_token,calendar_id').order('connected_at').limit(20);if(staffId)q=q.eq('user_id',staffId);
 const {data,error}=await q;if(error)throw error;
 for(const h of data??[]){const {data:p}=await db.from('profiles').select('role').eq('id',h.user_id).single();if(p?.role==='admin'){return {id:h.user_id,calendarId:h.calendar_id||'primary',token:await accessToken(h.encrypted_refresh_token)};}}
 throw Error('オンライン相談の受付を準備中です。');
}
export async function createConsultationEvent(host:Awaited<ReturnType<typeof consultationHost>>,booking:{id:string;starts_at:string;ends_at:string}){
 if(process.env.VERCEL_ENV!=='production'&&process.env.CSWORKS_BOOKING_EXTERNAL_WRITES!=='test')throw Error('検証用Google連携の設定が必要です。');
 const base=`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(host.calendarId)}/events`;
 const eventId='cs'+booking.id.replaceAll('-','');
 const headers={Authorization:`Bearer ${host.token}`,'Content-Type':'application/json'};
 let response=await fetch(`${base}/${eventId}`,{headers,cache:'no-store'});
 if(response.status===404){
  const start=Date.parse(booking.starts_at),end=Date.parse(booking.ends_at);
  const busy=await googleBusy(host.token,host.calendarId,start-900000,end+900000);
  if(busy.some(v=>start<v.end+900000&&end>v.start-900000))throw Error('Googleカレンダーに予定が入りました。運営へお問い合わせください。');
  response=await fetch(base+'?conferenceDataVersion=1&sendUpdates=none',{method:'POST',headers,cache:'no-store',body:JSON.stringify({id:eventId,summary:'CS Works オンライン相談',start:{dateTime:booking.starts_at,timeZone:TIMEZONE},end:{dateTime:booking.ends_at,timeZone:TIMEZONE},conferenceData:{createRequest:{requestId:eventId,conferenceSolutionKey:{type:'hangoutsMeet'}}}})});}
 if(response.status===409)response=await fetch(`${base}/${eventId}`,{headers,cache:'no-store'});
 if(!response.ok)throw Error('会議の発行に失敗しました。');
 let event=await response.json();
 for(let n=0;n<4;n++){
  const url=event.hangoutLink||event.conferenceData?.entryPoints?.find((p:{entryPointType:string})=>p.entryPointType==='video')?.uri;
  if(typeof url==='string'&&/^https:\/\/meet\.google\.com\/[a-z-]+$/.test(url))return {eventId,url};
  const check=await fetch(`${base}/${eventId}`,{headers,cache:'no-store'});if(!check.ok)break;event=await check.json();
 }
 throw Error('会議URLの発行待ちです。しばらくしてから再試行してください。');
}
