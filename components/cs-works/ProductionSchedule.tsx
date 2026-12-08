'use client';
import CheckboxRow from '@/components/cs-works/CheckboxRow';
import {useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {addDays,dayNumber,movePhase,phasePercent,scheduleEnabled,standardPhases,todayTokyo,validateCounts,type Phase,type ScheduleData,type ScheduleProject} from '../../lib/cs-works/schedule';
import {scheduleRequest} from '../../lib/cs-works/schedule-client';
import {isJapaneseNationalHoliday} from '../../lib/jp-holidays';
import styles from './ProductionSchedule.module.css';
const statusLabels={not_started:'未着手',active:'進行中',complete:'完了',paused:'保留'};
const projectStatuses:Record<string,string>={quote_requested:'見積依頼',quote_presented:'見積提示済み',ordered:'発注済み',in_production:'制作中',customer_review:'お客様確認中',revision:'修正中',approved:'確認済み',delivered:'納品済み',invoice_requested:'請求依頼',invoiced:'請求済み',completed:'完了',cancelled:'キャンセル'};
const activeProjectStatuses=new Set(['quote_requested','quote_reviewing','quote_presented','ordered','in_production','customer_review','revision','approved','delivered','invoice_requested','invoiced']);
const colors=['#087f8c','#3864bf','#9761b5','#b06020','#178256','#aa4060','#586d80'];
const color=(id:string)=>colors[[...id].reduce((n,c)=>n+c.charCodeAt(0),0)%colors.length];
const phaseColor=(p:Phase)=>colors[Math.abs(p.position)%colors.length];
const blank=(date:string,name='新しい工程',position=0):Phase=>({id:crypto.randomUUID(),name,starts_on:date,ends_on:date,position,status:'not_started',planned:0,completed:0,progress:0,is_public:false,notes:'',internal_notes:''});
const clock=(s:string)=>new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'}).format(new Date(s));
const dateJST=(s:string)=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s));
type Drag={project:ScheduleProject;phase:Phase;edge:'move'|'start'|'end';x:number;y:number;unit:number;calendar:boolean;anchor:string};
export default function ProductionSchedule({projectId}:{projectId?:string}){
 const [data,setData]=useState<ScheduleData|null>(null),[error,setError]=useState(''),[saving,setSaving]=useState(false),[notice,setNotice]=useState('');
 const [dayWidth,setDayWidth]=useState(120);
 const [view,setView]=useState<'calendar'|'gantt'|'list'>('calendar'),[period,setPeriod]=useState<'month'|'week'>('month'),[scale,setScale]=useState<'day'|'week'|'month'>('day'),[anchor,setAnchor]=useState(todayTokyo);
 const [company,setCompany]=useState(''),[projectFilter,setProjectFilter]=useState(''),[status,setStatus]=useState(''),[collapsed,setCollapsed]=useState<string[]>([]),[edit,setEdit]=useState<ScheduleProject|null>(null),[details,setDetails]=useState<{project:ScheduleProject;phase:Phase}|null>(null);
 const [projectScope,setProjectScope]=useState<'all'|'active'>('all');
 const drag=useRef<Drag|null>(null),didDrag=useRef(false),savingRef=useRef(false);
 const [exportStart,setExportStart]=useState(''),[exportEnd,setExportEnd]=useState(''),[paper,setPaper]=useState<'a4'|'a3'>('a4'),[exporting,setExporting]=useState(false);
 const today=todayTokyo();
 function navigate(direction:number){if(view==='calendar'&&period==='month'){const d=new Date(anchor+'T00:00:00Z');d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+direction);setAnchor(d.toISOString().slice(0,10));}else setAnchor(addDays(anchor,direction*(view==='calendar'?7:30)));}
 async function reload(){try{setError('');setData(await scheduleRequest(projectId));}catch(e){setError((e as Error).message);}}
 useEffect(()=>{if(scheduleEnabled)void reload();},[projectId]); // eslint-disable-line react-hooks/exhaustive-deps
 const scopedProjects=(data?.projects??[]).filter(p=>projectScope==='all'||activeProjectStatuses.has(p.status));
 const projects=scopedProjects.filter(p=>(!company||p.company_name===company)&&(!projectFilter||p.id===projectFilter)&&(!status||p.status===status));
 async function save(next:ScheduleProject){
  if(savingRef.current||!data?.admin)return;
  try{
   if(next.progress.mode==='counts')validateCounts(next.progress);
   const original=data.projects.find(p=>p.id===next.id)!;
   const signature=(p:Phase)=>[p.name,p.starts_on,p.ends_on].join('|');
   const changed=[...new Set([...original.phases.filter(p=>p.is_public).map(p=>p.id),...next.phases.filter(p=>p.is_public).map(p=>p.id)])].flatMap(id=>{
    const before=original.phases.find(p=>p.id===id&&p.is_public),after=next.phases.find(p=>p.id===id&&p.is_public);
    return before&&after&&signature(before)===signature(after)?[]:[`${after?.name??before?.name}\n変更前：${before?`${before.starts_on} ～ ${before.ends_on}`:'非公開・未登録'}\n変更後：${after?`${after.starts_on} ～ ${after.ends_on}`:'非公開・削除'}`];
   });
   if(changed.length&&!window.confirm(`公開予定を変更します。お客様への通知を1通にまとめます。\n\n${changed.join('\n\n')}\n\n保存しますか？`))return;
   savingRef.current=true;setSaving(true);setError('');setNotice('');
   const progress=next.progress.mode==='counts'?next.progress:{...next.progress,total:0,unstarted:0,producing:0,proofing:0,finished:0,approved:0,delivered:0};
   const result=await scheduleRequest(undefined,{projectId:next.id,version:original.version,requestId:crypto.randomUUID(),phases:next.phases.map((phase,position)=>({...phase,position})),progress,items:next.items.map(i=>({id:i.id,stage:i.stage})),confirmPublic:changed.length>0});
   setData(d=>d?{...d,projects:d.projects.map(p=>p.id===next.id?result.projects[0]:p)}:result);setEdit(null);setNotice(changed.length?'保存しました。日程変更通知を登録しました。':'保存しました。');
  }catch(e){setError((e as Error).message);}finally{savingRef.current=false;setSaving(false);}
 }
 useEffect(()=>{
  const release=(event:PointerEvent)=>{
   const d=drag.current;drag.current=null;if(!d)return;
   if(Math.hypot(event.clientX-d.x,event.clientY-d.y)<6)return;
   didDrag.current=true;
   let days=Math.round((event.clientX-d.x)/d.unit);
   if(d.calendar){const cell=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-schedule-date]');if(!cell?.dataset.scheduleDate)return;days=dayNumber(cell.dataset.scheduleDate)-dayNumber(d.anchor);}
   if(!days)return;
   try{const changed=movePhase(d.phase,days,d.edge);const next={...d.project,phases:d.project.phases.map(p=>p.id===changed.id?changed:p)};
    if(!d.phase.is_public&&!window.confirm(`${d.phase.name}\n${d.phase.starts_on} ～ ${d.phase.ends_on}\n↓\n${changed.starts_on} ～ ${changed.ends_on}\n保存しますか？`))return;
    void save(next);
   }catch(e){setError((e as Error).message);}
  };
  const cancel=()=>{drag.current=null;};window.addEventListener('pointerup',release);window.addEventListener('pointercancel',cancel);return()=>{window.removeEventListener('pointerup',release);window.removeEventListener('pointercancel',cancel);};
 });
 function startDrag(e:React.PointerEvent,project:ScheduleProject,phase:Phase,edge:Drag['edge'],unit:number,calendar=false,date=phase.starts_on){if(!data?.admin||saving||e.button!==0)return;e.stopPropagation();didDrag.current=false;drag.current={project,phase,edge,x:e.clientX,y:e.clientY,unit,calendar,anchor:date};}
 function movePhaseRow(from:number,to:number){
  setEdit(current=>{
   if(!current||from===to||to<0||to>=current.phases.length)return current;
   const phases=[...current.phases];
   const [phase]=phases.splice(from,1);
   phases.splice(to,0,phase);
   return {...current,phases};
  });
 }
 function open(project:ScheduleProject,phase:Phase){if(didDrag.current){didDrag.current=false;return;}setDetails({project,phase});}
 if(!scheduleEnabled)return null;
 const monthStart=anchor.slice(0,7)+'-01';
 const start=period==='week'?addDays(anchor,-new Date(anchor+'T00:00:00Z').getUTCDay()):addDays(monthStart,-new Date(monthStart+'T00:00:00Z').getUTCDay());
 const calendarDays=Array.from({length:period==='week'?7:42},(_,i)=>addDays(start,i));
 const ganttStart=scale==='day'?addDays(anchor,-1):monthStart;
 const width=scale==='day'?dayWidth:scale==='week'?14:5;
 const ganttDays=Array.from({length:scale==='day'?60:scale==='week'?180:366},(_,i)=>addDays(ganttStart,i));
 async function exportFile(format:'pdf'|'xlsx'){
  if(!data||exporting)return;setExporting(true);setError('');
  try{const options={start:exportStart||(view==='gantt'?ganttStart:calendarDays[0]),end:exportEnd||(view==='gantt'?ganttDays.at(-1)!:calendarDays.at(-1)!),admin:data.admin,paper};
   const {schedulePdf,scheduleWorkbook,downloadScheduleFile}=await import('../../lib/cs-works/schedule-export');
   const file=format==='pdf'?await schedulePdf(projects,options):scheduleWorkbook(projects,options);
   downloadScheduleFile(file,`CSWorks_Gantt_${options.start}_${options.end}.${format}`);setNotice('ガントチャートを書き出しました。');
  }catch(e){setError((e as Error).message);}finally{setExporting(false);}
 }
 const weekend=(date:string)=>[0,6].includes(new Date(date+'T00:00:00Z').getUTCDay())||isJapaneseNationalHoliday(date);
 function bar(project:ScheduleProject,phase:Phase,date?:string){return <div className={styles.bar} style={{background:date?color(project.id):phaseColor(phase),touchAction:data?.admin?'none':'auto'}} onPointerDown={e=>startDrag(e,project,phase,'move',width,!!date,date)}>
  {data?.admin&&<span role="presentation" className={styles.handle} title="開始日を変更" onPointerDown={e=>startDrag(e,project,phase,'start',width,!!date,date)}>‹</span>}
  <button type="button" onClick={()=>open(project,phase)} title={`${project.title} / ${phase.name} ${phase.starts_on}～${phase.ends_on}`}>{date?`${project.title} / `:''}{phase.name} {phasePercent(phase)}%{data?.admin&&!phase.is_public?' 🔒':''}</button>
  {data?.admin&&<span role="presentation" className={styles.handle} title="終了日を変更" onPointerDown={e=>startDrag(e,project,phase,'end',width,!!date,date)}>›</span>}
 </div>;}
 return <section className={styles.root} aria-label="制作スケジュール">
  <div className={styles.header}><div><span className={styles.eyebrow}>CS WORKS / SCHEDULE</span><h2>制作スケジュール</h2><p>制作の予定と進捗を確認できます。</p></div><button disabled={saving} onClick={()=>void reload()}>再読込</button></div>
  {error&&<p role="alert" className={styles.error}>{error}</p>}{notice&&<p role="status">{notice}</p>}
  {!data?<p>スケジュールを読み込んでいます…</p>:<>
  <div className={styles.toolbar}>
   <div className={styles.tabs}>{(['calendar','gantt','list'] as const).map(v=><button key={v} aria-pressed={view===v} onClick={()=>setView(v)}>{v==='calendar'?'カレンダー':v==='gantt'?'ガントチャート':'予定一覧'}</button>)}</div>
   {!projectId&&<select aria-label="案件の表示範囲" value={projectScope} onChange={e=>{setProjectScope(e.target.value as 'all'|'active');setProjectFilter('');setStatus('');}}><option value="all">全案件を表示</option><option value="active">稼働中案件のみ（完了・見送りを除く）</option></select>}
   {data.admin&&<select aria-label="顧客で絞り込み" value={company} onChange={e=>setCompany(e.target.value)}><option value="">全顧客</option>{[...new Set(data.projects.map(p=>p.company_name).filter(Boolean))].map(c=><option key={c} value={c!}>{c}</option>)}</select>}
   {!projectId&&<select aria-label="案件で絞り込み" value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}><option value="">全案件</option>{scopedProjects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select>}
   {data.admin&&<select aria-label="ステータスで絞り込み" value={status} onChange={e=>setStatus(e.target.value)}><option value="">全ステータス</option>{[...new Set(data.projects.map(p=>p.status))].map(s=><option key={s} value={s}>{projectStatuses[s]??s}</option>)}</select>}
   <Link href={`/mypage/consultations${projectId?'?projectId='+projectId:''}`}>オンライン相談を予約</Link>
  </div>
  <div className={styles.summaries}>{projects.map(p=><article key={p.id}><strong style={{color:color(p.id)}}>{p.title}</strong>{data.admin&&p.company_name&&<small>{p.company_name}</small>}
   {p.progress.mode==='phases'?<p>工程ごとに進捗を表示</p>:<><p>制作完了 <b>{p.progress.productionPercent===null?'未設定':`${p.progress.productionPercent}%`}</b> ／ 納品 {p.progress.deliveryPercent===null?'未設定':`${p.progress.deliveryPercent}%`}</p><progress max={100} value={p.progress.productionPercent??0}/><div className={styles.metrics}>総数 {p.progress.total} ／ 未着手 {p.progress.unstarted} ／ 制作中 {p.progress.producing}<br/>制作完了 {p.progress.finished} ／ お客様確認済み {p.progress.approved} ／ 納品済み {p.progress.delivered}</div></>}
   {p.progress.isProofing&&<span className={styles.proof}>校正中{data.admin?` ${p.progress.proofing}点`:''}</span>}
   <small>最終更新：{p.progress.updatedAt?new Date(p.progress.updatedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'}):'未登録'}</small>
   {data.admin&&<button onClick={()=>setEdit(structuredClone(p))}>日程・進捗を編集</button>}
  </article>)}</div>
  {!projects.length&&<p>表示できる案件はありません。</p>}
  <div className={styles.toolbar}><button onClick={()=>navigate(-1)}>前へ</button><input aria-label="表示基準日" type="date" value={anchor} onChange={e=>e.target.value&&setAnchor(e.target.value)}/><button onClick={()=>setAnchor(today)}>今日</button><button onClick={()=>navigate(1)}>次へ</button>
   {view==='calendar'&&<select aria-label="カレンダー表示単位" value={period} onChange={e=>setPeriod(e.target.value as typeof period)}><option value="month">月表示</option><option value="week">週表示</option></select>}
   {view==='gantt'&&<select aria-label="ガント表示単位" value={scale} onChange={e=>setScale(e.target.value as typeof scale)}><option value="day">日単位</option><option value="week">週単位</option><option value="month">月単位</option></select>}
   {view==='gantt'&&scale==='day'&&<label>1日の表示幅 <select aria-label="1日の表示幅" value={dayWidth} onChange={e=>setDayWidth(Number(e.target.value))}><option value={80}>コンパクト</option><option value={120}>標準（広め）</option><option value={180}>さらに広く</option></select></label>}
  </div>
  <details className={styles.exportPanel}><summary>ガントチャートをPDF・Excelに出力</summary><p className={styles.hint}>絞り込み中の案件・指定期間を出力します。折りたたんだ工程も含みます。お客様用には非公開工程・社内備考を含めません。Excelは開始日・終了日・進捗率を編集するとチャートが連動します。出力期間外の日程は表示されません。CS Worksへの自動同期はありません。</p><div className={styles.toolbar}>
   <label>出力開始日 <input aria-label="出力開始日" type="date" value={exportStart||(view==='gantt'?ganttStart:calendarDays[0])} onChange={e=>setExportStart(e.target.value)}/></label>
   <label>出力終了日 <input aria-label="出力終了日" type="date" value={exportEnd||(view==='gantt'?ganttDays.at(-1)!:calendarDays.at(-1)!)} onChange={e=>setExportEnd(e.target.value)}/></label>
   <label>用紙 <select aria-label="出力用紙" value={paper} onChange={e=>setPaper(e.target.value as 'a4'|'a3')}><option value="a4">A4横</option><option value="a3">A3横</option></select></label>
   <button disabled={exporting||!projects.length} onClick={()=>void exportFile('pdf')}>{exporting?'出力中…':'PDFを書き出す'}</button><button disabled={exporting||!projects.length} onClick={()=>void exportFile('xlsx')}>Excelを書き出す</button>
  </div><p className={styles.hint}>期間は最大366日。PDFは表とチャートを横向き1ページに収めます。案件数・期間が多い場合は縮小されるため、A3または対象を絞った出力がおすすめです。</p></details>
  {data.admin&&<p className={styles.hint}>予定をドラッグして移動、両端の ‹ › で期間を変更できます。🔒 確約納期は移動できません。</p>}
  {view==='calendar'&&<div className={styles.calendarWrap}><div className={styles.calendar}>
   {['日','月','火','水','木','金','土'].map(d=><div key={d} className={styles.weekday}>{d}</div>)}
   {calendarDays.map(date=><div key={date} data-schedule-date={date} className={`${styles.cell} ${weekend(date)?styles.holiday:''} ${date===today?styles.today:''}`}><strong>{date.slice(5).replace('-','/')}</strong>
    {projects.flatMap(p=>p.phases.filter(s=>s.starts_on<=date&&s.ends_on>=date).map(s=><div key={s.id}>{bar(p,s,date)}</div>))}
    {projects.filter(p=>p.confirmed_deadline===date).map(p=><div key={p.id} className={styles.deadline}>🔒 {p.title} 確約納期</div>)}
    {data.bookings.filter(b=>dateJST(b.starts_at)===date&&(!projectFilter||b.project_id===projectFilter)&&(projectScope==='all'&&!company&&!status||projects.some(p=>p.id===b.project_id))).map(b=><a className={styles.meeting} key={b.id} href="/mypage/consultations/history">{clock(b.starts_at)} MTG：{b.title}</a>)}
   </div>)}
  </div></div>}
  {view==='gantt'&&<div className={styles.ganttScroll}><div style={{width:220+ganttDays.length*width,position:'relative'}}>
   <div className={styles.ganttRow}><div className={styles.ganttLabel}>案件・工程</div><div className={styles.timeline} style={{height:32}}>{ganttDays.map((d,i)=><div key={d} className={`${styles.tick} ${weekend(d)?styles.holiday:''}`} style={{left:i*width,width}}>{scale==='day'?d.slice(5):scale==='week'?(i%7===0?d.slice(5):''):(d.endsWith('-01')?d.slice(0,7):'')}</div>)}</div></div>
   {projects.map(p=><div key={p.id}><div className={styles.projectRow}><button aria-expanded={!collapsed.includes(p.id)} onClick={()=>setCollapsed(c=>c.includes(p.id)?c.filter(x=>x!==p.id):[...c,p.id])}>{collapsed.includes(p.id)?'▶':'▼'} {p.title}</button>{p.confirmed_deadline&&<span> 🔒 確約納期 {p.confirmed_deadline}</span>}</div>
    {!collapsed.includes(p.id)&&p.phases.map(s=><div key={s.id} className={styles.ganttRow}><div className={styles.ganttLabel}>{s.name}</div><div className={styles.timeline} style={{width:ganttDays.length*width}}>
     {ganttDays.map((d,i)=>weekend(d)?<span key={d} className={styles.shade} style={{left:i*width,width}}/>:null)}
     {s.ends_on>=ganttStart&&s.starts_on<=ganttDays.at(-1)!&&<div style={{position:'absolute',top:7,left:Math.max(0,dayNumber(s.starts_on)-dayNumber(ganttStart))*width,width:(Math.min(dayNumber(ganttDays.at(-1)!),dayNumber(s.ends_on))-Math.max(dayNumber(ganttStart),dayNumber(s.starts_on))+1)*width}}>{bar(p,s)}</div>}
     {p.confirmed_deadline&&p.confirmed_deadline>=ganttStart&&p.confirmed_deadline<=ganttDays.at(-1)!&&<span title="確約納期" className={styles.deadlineLine} style={{left:(dayNumber(p.confirmed_deadline)-dayNumber(ganttStart))*width}}>◆</span>}
    </div></div>)}
   </div>)}
   {today>=ganttStart&&today<=ganttDays.at(-1)!&&<div className={styles.todayLine} style={{left:220+(dayNumber(today)-dayNumber(ganttStart))*width}}><span>今日</span></div>}
  </div></div>}
  {view==='list'&&<div className={styles.list}>{projects.flatMap(p=>p.phases.map(s=>({p,s}))).sort((a,b)=>a.s.starts_on.localeCompare(b.s.starts_on)).map(({p,s})=><button key={s.id} onClick={()=>open(p,s)}><span>{s.starts_on} ～ {s.ends_on}</span><strong>{p.title} ／ {s.name}</strong><span>{statusLabels[s.status]} · {phasePercent(s)}%</span></button>)}</div>}
  </>}
  {details&&<div className={styles.overlay}><section role="dialog" aria-modal="true" aria-label="予定詳細" className={styles.dialog}><h3>{details.phase.name}</h3><p>{details.project.title}</p><p>{details.phase.starts_on} ～ {details.phase.ends_on}</p><p>{statusLabels[details.phase.status]} ／ {phasePercent(details.phase)}%</p><p style={{whiteSpace:'pre-wrap'}}>{details.phase.notes}</p>{data?.admin&&<p>社内備考：{details.phase.internal_notes}</p>}<button onClick={()=>setDetails(null)}>閉じる</button>{data?.admin&&<button onClick={()=>{setEdit(structuredClone(details.project));setDetails(null);}}>編集</button>}</section></div>}
  {edit&&<div className={styles.overlay}><section role="dialog" aria-modal="true" aria-label="日程・進捗の編集" className={`${styles.dialog} ${styles.editor}`}><h3>{edit.title} — 日程・進捗</h3>
   {error&&<p role="alert" className={styles.error}>{error}</p>}
   <p>確約納期：{edit.confirmed_deadline??'未設定'}（この画面では変更できません）</p>
   <label>進捗の管理方法<select value={edit.progress.mode} onChange={e=>setEdit({...edit,progress:{...edit.progress,mode:e.target.value as typeof edit.progress.mode}})}><option value="counts">点数入力</option><option value="items" disabled={!edit.items.length}>制作明細から自動集計</option><option value="phases">工程ごとの進捗</option></select></label>
   {edit.progress.mode==='counts'&&<><p className={styles.hint}>総数＝未着手＋制作中（修正中を含む）＋校正中＋制作完了。確認済み・納品済みは制作完了の内数です。</p><div className={styles.fields}>{([['total','総制作点数'],['unstarted','未着手'],['producing','制作中・修正中'],['proofing','校正中（点数は社内のみ）'],['finished','制作完了'],['approved','お客様確認済み'],['delivered','納品済み']] as const).map(([key,label])=><label key={key}>{label}<input type="number" min={0} max={1000000} value={edit.progress[key]??0} onChange={e=>setEdit({...edit,progress:{...edit.progress,[key]:Number(e.target.value)}})}/></label>)}</div></>}
   {edit.progress.mode==='items'&&<div className={styles.fields}>{edit.items.map(i=><label key={i.id}>{i.number} {i.name}<select disabled={i.state!=='in_production'&&i.state!=='revision'} value={i.stage} onChange={e=>setEdit({...edit,items:edit.items.map(x=>x.id===i.id?{...x,stage:e.target.value as typeof i.stage}:x)})}><option value="not_started">未着手</option><option value="producing">制作中</option><option value="proofing">校正中</option><option value="ready">制作完了・提出可能</option></select><small>{i.state==='revision'?'修正依頼あり：校正後に制作完了へ更新':i.state==='approved'?'お客様確認済み':i.state==='customer_review'?'お客様確認中':''}</small></label>)}</div>}
   <div className={styles.toolbar}><h4>制作工程</h4><button onClick={()=>setEdit({...edit,phases:[...edit.phases,blank(anchor,'新しい工程',edit.phases.length)]})}>＋工程追加</button><button disabled={edit.phases.length>0} onClick={()=>setEdit({...edit,phases:standardPhases.map((n,i)=>blank(addDays(anchor,i),n,i))})}>標準7工程を追加</button></div>
   {edit.phases.map((p,index)=>{const patch=(v:Partial<Phase>)=>setEdit({...edit,phases:edit.phases.map(x=>x.id===p.id?{...x,...v}:x)});return <fieldset key={p.id}><legend>工程 {index+1}</legend><div className={styles.toolbar}>
    <button type="button" disabled={saving||index===0} onClick={()=>movePhaseRow(index,0)} aria-label={p.name+'を先頭へ'}>先頭へ</button>
    <button type="button" disabled={saving||index===0} onClick={()=>movePhaseRow(index,index-1)} aria-label={p.name+'を上へ'}>↑ 上へ</button>
    <button type="button" disabled={saving||index===edit.phases.length-1} onClick={()=>movePhaseRow(index,index+1)} aria-label={p.name+'を下へ'}>↓ 下へ</button>
   </div><div className={styles.fields}>
    <label>工程名<input value={p.name} maxLength={100} onChange={e=>patch({name:e.target.value})}/></label><label>開始日<input type="date" value={p.starts_on} onChange={e=>patch({starts_on:e.target.value})}/></label><label>終了日<input type="date" value={p.ends_on} onChange={e=>patch({ends_on:e.target.value})}/></label>
    <label>状態<select value={p.status} onChange={e=>patch({status:e.target.value as Phase['status']})}>{Object.entries(statusLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>予定点数<input type="number" min={0} value={p.planned} onChange={e=>patch({planned:Number(e.target.value)})}/></label><label>完了点数<input type="number" min={0} max={p.planned} value={p.completed} onChange={e=>patch({completed:Number(e.target.value)})}/></label><label>工程進捗（点数なしの場合）<input type="number" min={0} max={100} disabled={p.planned>0} value={p.progress} onChange={e=>patch({progress:Number(e.target.value)})}/></label>
   </div><CheckboxRow checked={p.is_public} onChange={e=>patch({is_public:e.target.checked})}
      description="この工程をお客様の制作スケジュールに表示します。">この工程をお客様に公開する</CheckboxRow><div className={styles.fields}><label>公開備考<textarea maxLength={2000} value={p.notes} onChange={e=>patch({notes:e.target.value})}/></label><label>社内備考（非公開）<textarea maxLength={5000} value={p.internal_notes??''} onChange={e=>patch({internal_notes:e.target.value})}/></label></div><button onClick={()=>setEdit({...edit,phases:edit.phases.filter(x=>x.id!==p.id)})}>この工程を削除</button></fieldset>;})}
   <div className={styles.editorActions}><button disabled={saving} onClick={()=>setEdit(null)}>閉じる</button><button className={styles.primary} disabled={saving} onClick={()=>void save(edit)}>{saving?'保存中…':'変更を保存'}</button></div>
  </section></div>}
 </section>;
}
