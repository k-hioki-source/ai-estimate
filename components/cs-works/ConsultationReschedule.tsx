'use client';
import {useState} from 'react';
import {getSupabaseBrowserClient} from '../../lib/supabase/client';
import ConsultationSlotPicker from './ConsultationSlotPicker';
export default function ConsultationReschedule({id,duration=30,onDone}:{id:string;duration?:number;onDone:()=>void}){
 const [open,setOpen]=useState(false),[start,setStart]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 if(process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING!=='true')return null;
 async function save(){if(!window.confirm('選択した日時に相談予約を変更しますか？'))return;setBusy(true);try{const {data}=await getSupabaseBrowserClient().auth.getSession();const r=await fetch('/api/consultations/reschedule',{method:'POST',headers:{Authorization:'Bearer '+data.session?.access_token,'Content-Type':'application/json'},body:JSON.stringify({id,start})});const b=await r.json();if(!r.ok)throw Error(b.error);setOpen(false);onDone();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 return <div><button type="button" onClick={()=>setOpen(!open)}>予約日時を変更</button>{open&&<div>{error&&<p role="alert">{error}</p>}<ConsultationSlotPicker duration={duration} onSelect={setStart}/><button disabled={busy||!start} onClick={()=>void save()}>{busy?'変更中…':'選択日時に変更'}</button></div>}</div>;
}
