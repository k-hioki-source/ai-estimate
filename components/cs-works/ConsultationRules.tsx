'use client';
import {useEffect,useState} from 'react';
import {getSupabaseBrowserClient} from '../../lib/supabase/client';
import styles from './ProductionSchedule.module.css';
type Rule={id:string;weekday:number|null;on_date:string|null;starts_minute:number;ends_minute:number;kind:string};
const time=(n:number)=>`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
export default function ConsultationRules(){
 const [rules,setRules]=useState<Rule[]>([]),[mail,setMail]=useState<{id:string;recipient:string;subject:string;body:string;state:string}[]>([]),[error,setError]=useState(''),[kind,setKind]=useState('open'),[mode,setMode]=useState('weekday'),[weekday,setWeekday]=useState(1),[date,setDate]=useState(''),[start,setStart]=useState('09:30'),[end,setEnd]=useState('18:00'),[busy,setBusy]=useState(false);
 const enabled=process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING==='true';
 async function api(body?:unknown){const {data}=await getSupabaseBrowserClient().auth.getSession();const r=await fetch('/api/admin/consultation-rules',{method:body?'POST':'GET',headers:{Authorization:'Bearer '+data.session?.access_token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,cache:'no-store'});const b=await r.json();if(!r.ok)throw Error(b.error);return b;}
 async function load(){try{const b=await api();setRules(b.rules);setMail(b.mail);}catch(e){setError((e as Error).message);}}
 useEffect(()=>{if(enabled)void load();},[enabled]);
 async function save(body:unknown){setBusy(true);setError('');try{await api(body);await load();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 if(!enabled)return null;
 return <section className={styles.root}><h2>相談受付の曜日・時間・休業日</h2><p>指定日の設定は曜日設定より優先され、予約不可の時間帯は受付枠から除外されます。既存予約は取り消されません。</p>{error&&<p role="alert">{error}</p>}
 <div className={styles.fields}><label>設定対象<select value={mode} onChange={e=>setMode(e.target.value)}><option value="weekday">毎週の曜日</option><option value="date">指定日</option></select></label>{mode==='weekday'?<label>曜日<select value={weekday} onChange={e=>setWeekday(Number(e.target.value))}>{['日','月','火','水','木','金','土'].map((d,i)=><option key={i} value={i}>{d}曜日</option>)}</select></label>:<label>日付<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>}<label>受付区分<select value={kind} onChange={e=>setKind(e.target.value)}><option value="open">予約可能</option><option value="closed">予約不可・休業</option></select></label><label>開始<input type="time" step={1800} value={start} onChange={e=>setStart(e.target.value)}/></label><label>終了<input type="time" step={1800} value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
 <button disabled={busy} onClick={()=>{const min=(t:string)=>Number(t.slice(0,2))*60+Number(t.slice(3));void save({action:'add',rule:{weekday:mode==='weekday'?weekday:null,on_date:mode==='date'?date:null,starts_minute:min(start),ends_minute:min(end),kind}});}}>設定を追加</button>
 <p>終日休業は「予約不可・休業」で00:00～23:30を指定してください。</p>
 {rules.map(r=><p key={r.id}>{r.on_date??['日','月','火','水','木','金','土'][r.weekday!]+'曜日'} {time(r.starts_minute)}～{time(r.ends_minute)} ／ {r.kind==='open'?'予約可能':'予約不可'} <button disabled={busy} onClick={()=>window.confirm('この受付設定を削除しますか？')&&void save({action:'delete',id:r.id})}>削除</button></p>)}
 {mail.length>0&&<details><summary>検証メール・送信待ち／失敗の確認</summary>{mail.map(m=><details key={m.id}><summary>{m.state}：{m.recipient} ／ {m.subject}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{m.body}</pre></details>)}</details>}
 </section>;
}
