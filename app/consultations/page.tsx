'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import { productionConsultationPath } from '@/lib/cs-works/production-consultation';
import ConsultationSlotPicker from '../../components/cs-works/ConsultationSlotPicker';
import styles from '../../components/cs-works/ProductionSchedule.module.css';
type RequestInfo={company:string;name:string;start:string;end:string;notes:string};
type Booking=RequestInfo&{id:string;title:string;status:string;meetUrl:string|null};
const date=(s:string)=>new Date(s).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
export default function PublicConsultation(){
 const [mode,setMode]=useState('request'),[secret,setSecret]=useState(''),[request,setRequest]=useState<RequestInfo|null>(null),[booking,setBooking]=useState<Booking|null>(null),[start,setStart]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[changing,setChanging]=useState(false);
 const enabled=process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING==='true';
 async function api(body:Record<string,unknown>){const r=await fetch('/api/consultations/public',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});const b=await r.json();if(!r.ok)throw Error(b.error);return b;}
 useEffect(()=>{if(!enabled)return;const p=new URLSearchParams(window.location.hash.slice(1));const verify=p.get('verify'),manage=p.get('manage');if(!verify&&!manage)return;setSecret(verify||manage!);setMode(verify?'verify':'manage');history.replaceState(null,'',location.pathname);void api({action:verify?'verify':'manage',token:verify||manage}).then(b=>{setRequest(b.request??null);setBooking(b.booking??null);}).catch(e=>setError(e.message));},[enabled]);
 async function action(body:Record<string,unknown>){setBusy(true);setError('');setNotice('');try{const b=await api(body);if(b.manageUrl){const next=new URL(b.manageUrl);const token=new URLSearchParams(next.hash.slice(1)).get('manage')!;setSecret(token);setMode('manage');setChanging(false);const state=await api({action:'manage',token});setBooking(state.booking);setNotice('予約を確定しました。確認メールの予約管理リンクを保管してください。');}else if(body.action==='cancel'){setBooking(p=>p?{...p,status:'cancelled',meetUrl:null}:p);setNotice('予約をキャンセルしました。');}else{setNotice(b.preview?'検証用メールを記録しました。管理者の予約画面で確認リンクをご覧ください。実メールは送信していません。':'確認メールを送信しました。メール内のリンクから予約を確定してください。');}}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 if(!enabled)return <main><p>新規の制作相談は、無料会員登録・ログイン後にご利用いただけます。</p><Link href={productionConsultationPath}>イラスト制作を相談する</Link></main>;
 return <main style={{maxWidth:900,margin:'24px auto',padding:16}}><section className={styles.root}><span className={styles.eyebrow}>CS WORKS / ONLINE CONSULTATION</span><h1>オンライン相談の予約確認</h1>{error&&<p role="alert" className={styles.error}>{error}</p>}{notice&&<p role="status">{notice}</p>}
 {mode==='request'&&<p>新規の制作相談は、無料会員登録・ログイン後にご利用いただけます。<br/><Link href={productionConsultationPath}>イラスト制作を相談する</Link></p>}
 {mode==='verify'&&request&&<><h2>予約内容の確認</h2><p>{request.company} ／ {request.name} 様</p><p>{date(request.start)} ～ {date(request.end)}</p><p style={{whiteSpace:'pre-wrap'}}>{request.notes}</p><button className={styles.primary} disabled={busy} onClick={()=>void action({action:'verify',token:secret,confirm:true})}>{busy?'予約処理中…':'この内容で予約を確定'}</button></>}
 {mode==='manage'&&booking&&<><h2>ご予約の確認</h2><p>{booking.company} ／ {booking.name} 様</p><p>{date(booking.start)} ～ {date(booking.end)}</p><p>状態：{booking.status==='confirmed'?'予約確定':booking.status==='cancelled'?'キャンセル済み':booking.status}</p>{booking.meetUrl?<a href={booking.meetUrl} target="_blank" rel="noreferrer">Google Meetに参加する</a>:booking.status==='confirmed'&&<p>参加リンクは開始30分前から終了時刻まで表示されます。<button onClick={()=>void api({action:'manage',token:secret}).then(b=>setBooking(b.booking)).catch(e=>setError(e.message))}>参加リンクを更新</button></p>}
 {booking.status==='confirmed'&&Date.parse(booking.start)>Date.now()&&<div className={styles.toolbar}><button disabled={busy} onClick={()=>setChanging(!changing)}>予約日時を変更</button><button disabled={busy} onClick={()=>window.confirm('この相談予約をキャンセルしますか？')&&void action({action:'cancel',token:secret})}>キャンセル</button></div>}
 {changing&&<><ConsultationSlotPicker onSelect={setStart}/><button disabled={busy||!start} onClick={()=>window.confirm(`${date(booking.start)} → ${date(start)}\n日程を変更しますか？`)&&void action({action:'reschedule',token:secret,start})}>新しい日時で予約を変更</button></>}
 </>}
 <p><Link href="/">CS Worksトップへ</Link></p></section></main>;
}
