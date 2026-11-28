'use client';
import {useState} from 'react';
import {todayTokyo,addDays} from '../../lib/cs-works/schedule';
import styles from './ProductionSchedule.module.css';
export default function ConsultationSlotPicker({onSelect,duration=30}:{onSelect:(start:string)=>void;duration?:number}){
 const [date,setDate]=useState(()=>addDays(todayTokyo(),1)),[slots,setSlots]=useState<{start:string;label:string}[]>([]),[selected,setSelected]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[searched,setSearched]=useState(false);
 async function search(){setBusy(true);setError('');setSelected('');onSelect('');try{const r=await fetch(`/api/consultations/availability?date=${date}&duration=${duration}`,{cache:'no-store'});const b=await r.json();if(!r.ok)throw Error(b.error);setSlots(b.slots);setSearched(true);}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <div><div className={styles.toolbar}><label>相談希望日 <input type="date" min={todayTokyo()} max={addDays(todayTokyo(),60)} value={date} onChange={e=>{setDate(e.target.value);setSlots([]);setSearched(false);setSelected('');onSelect('');}}/></label><button type="button" disabled={busy} onClick={()=>void search()}>{busy?'検索中…':'空き時間を確認'}</button></div>{error&&<p role="alert">{error}</p>}<div className={styles.toolbar}>{slots.map(s=><button type="button" key={s.start} aria-pressed={s.start===selected} className={s.start===selected?styles.primary:''} onClick={()=>{setSelected(s.start);onSelect(s.start);}}>{s.label}</button>)}</div>{searched&&!slots.length&&<p>この日の空き時間はありません。</p>}</div>;
}
