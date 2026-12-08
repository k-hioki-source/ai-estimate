'use client';
import CheckboxRow from '@/components/cs-works/CheckboxRow';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import QuoteItemsEditor from '@/components/cs-works/QuoteItemsEditor';
import { quoteTotals, type QuoteItem } from '@/lib/cs-works/formal-quotes';
import { invitationRequest, invitationUIEnabled } from '@/lib/cs-works/invitations-client';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
type Invitation={id:string;intake_version:number;linked_by_admin:string|null;created_at:string;expires_at:string;revoked_at:string|null;accepted_at:string|null;send_state:string};
type Fields={company_name:string;contact_name:string;email:string;title:string;description:string;production_category:string;desired_deadline:string;quote_deadline:string;quote_items:QuoteItem[]|null};
type Intake=Fields&{id:string;project_id:string;version:number;accepted_at:string|null;registered_customer:{id:string;email:string;confirmed:boolean}|null;invitations:Invitation[];files:{id:string;file_name:string;storage_path:string}[]};
const blank=():Fields=>({company_name:'',contact_name:'',email:'',title:'',description:'',production_category:'technical',desired_deadline:'',quote_deadline:'',quote_items:null});
const api='/api/cs-works/intakes';
const date=(s:string)=>new Date(s).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
function status(v:Invitation){if(v.accepted_at)return '案件紐付け完了';if(v.revoked_at)return '取消済み';if(new Date(v.expires_at).getTime()<=Date.now())return '招待期限切れ';return ({processing:'送信結果確認中',captured:'テスト捕捉済み（未送信）',sent:'招待メール送信済み',failed:'送信失敗',unknown:'送信結果不明'} as Record<string,string>)[v.send_state]||v.send_state}
function memberStatus(intake: Intake) {
 if (intake.accepted_at) return '案件紐付け完了';
 if (!intake.registered_customer) return '会員未登録';
 return intake.registered_customer.confirmed ? '会員登録済み・案件未紐付け' : '会員登録済み・メール認証待ち';
}
function linkableInvitation(intake: Intake) {
 const invite = intake.invitations[0];
 if (intake.accepted_at || !intake.registered_customer?.confirmed || !invite) return null;
 return invite.send_state === 'sent' && !invite.revoked_at && !invite.accepted_at &&
  invite.intake_version === intake.version && Date.parse(invite.expires_at) > Date.now() ? invite : null;
}
export default function IntakesPage(){
 const router=useRouter();const [rows,setRows]=useState<Intake[]>([]),[selected,setSelected]=useState<Intake|null>(null),[form,setForm]=useState<Fields>(blank),[dirty,setDirty]=useState(false),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[preview,setPreview]=useState<{to:string;text:string;url:string}|null>(null);
 async function reload(){const r=await invitationRequest(api);setRows(r.intakes);return r.intakes as Intake[]}
 useEffect(()=>{if(!invitationUIEnabled)return;let active=true;(async()=>{try{const db=getSupabaseBrowserClient();const {data}=await db.auth.getUser();if(!data.user){router.replace('/login');return}const {data:p}=await db.from('profiles').select('role').eq('id',data.user.id).single();if(p?.role!=='admin'){router.replace('/mypage');return}await reload();
 const bookingId=new URLSearchParams(window.location.search).get('consultation');
 if(bookingId&&process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING==='true'){
  const {data:session}=await db.auth.getSession();const response=await fetch('/api/admin/consultations',{headers:{Authorization:'Bearer '+session.session?.access_token},cache:'no-store'});
  if(!response.ok)throw Error('相談内容を取得できません。');const bookings=await response.json();const b=bookings.bookings.find((r:{id:string})=>r.id===bookingId);
  if(b?.project_id){router.replace('/admin/projects/'+b.project_id);return;}
  if(b&&active){setForm({...blank(),company_name:b.company_name||'',contact_name:b.contact_name||'',email:b.customer_email||'',title:b.title,description:b.notes||''});setDirty(true);}
 }
 if(active)setReady(true)}catch(e){if(active)setError((e as Error).message)}})();return()=>{active=false}},[]);
 useEffect(()=>{const guard=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',guard);return()=>window.removeEventListener('beforeunload',guard)},[dirty]);
 function open(i:Intake|null){if(dirty&&!confirm('未保存の変更を破棄しますか？'))return;setSelected(i);setForm(i?{...i,desired_deadline:i.desired_deadline||'',quote_deadline:i.quote_deadline||''}:blank());setDirty(false);setError('');setNotice('');setPreview(null)}
 function change<K extends keyof Fields>(k:K,v:Fields[K]){setForm(x=>({...x,[k]:v}));setDirty(true);setPreview(null)}
 async function save(){if(busy)return;setBusy(true);setError('');setNotice('');try{if(form.quote_items)quoteTotals(form.quote_items);const r=await invitationRequest(api,{action:'save',id:selected?.id??null,version:selected?.version??0,data:form});const bookingId=new URLSearchParams(window.location.search).get('consultation');
 if(bookingId&&!selected&&process.env.NEXT_PUBLIC_CSWORKS_PUBLIC_BOOKING==='true'){const {data:session}=await getSupabaseBrowserClient().auth.getSession();const link=await fetch('/api/admin/consultation-rules',{method:'POST',headers:{Authorization:'Bearer '+session.session?.access_token,'Content-Type':'application/json'},body:JSON.stringify({action:'link',bookingId,intakeId:r.intake.id})});if(!link.ok)setNotice('案件は保存しましたが、相談との紐づけを確認してください。');}
 const all=await reload();const i=all.find(x=>x.id===r.intake.id)!;setSelected(i);setForm({...i,desired_deadline:i.desired_deadline||'',quote_deadline:i.quote_deadline||''});setDirty(false);setPreview(null);setNotice('受付案件を保存しました。既存の招待がある場合は失効しました。')}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function linkCustomer() {
  if (!selected || busy || dirty) return;
  const invite = linkableInvitation(selected);
  const customer = selected.registered_customer;
  if (!invite || !customer) return;
  if (!confirm(`案件「${selected.title}」を、認証済みの ${customer.email} に紐付けます。案件と保存済みの正式見積書がこの会員に公開されます。よろしいですか？`)) return;
  setBusy(true);
  setError('');
  setNotice('');
  try {
   await invitationRequest(api, { action: 'link', id: selected.id, invitationId: invite.id, customerId: customer.id });
   const all = await reload();
   setSelected(all.find(item => item.id === selected.id) || null);
   setNotice('案件を認証済み会員に紐付けました。');
  } catch (e) { setError((e as Error).message); }
  finally { setBusy(false); }
 }
 async function action(kind:'send'|'revoke'){if(!selected||busy||dirty)return;if(!confirm(kind==='send'?`${selected.email} 宛に、この保存内容で招待を作成しますか？再送時は以前のリンクが失効します。`:'現在の招待を取り消しますか？'))return;setBusy(true);setError('');setNotice('');setPreview(null);try{const r=await invitationRequest(api,{action:kind,id:selected.id,version:selected.version});setPreview(r.preview||null);setNotice(kind==='revoke'?'招待を取り消しました。':r.captured?'テスト用に捕捉しました。メールは送信していません。':'招待メールの送信を受け付けました。');}catch(e){setError((e as Error).message)}finally{try{const all=await reload();setSelected(all.find(x=>x.id===selected.id)||null)}catch{}setBusy(false)}}
 async function upload(file:File){if(!selected||busy)return;setBusy(true);setError('');const db=getSupabaseBrowserClient();const path=selected.project_id+'/'+crypto.randomUUID()+'-'+file.name.replace(/[^a-zA-Z0-9._-]/g,'_');let uploaded=false;try{if(file.size<1||file.size>50*1024*1024)throw Error('ファイルは1バイト〜50MBです。');const {error}=await db.storage.from('project-files').upload(path,file,{upsert:false});if(error)throw Error('資料を保存できません。');uploaded=true;const {error:recordError}=await (db as any).rpc('csworks_register_intake_file',{p_intake_id:selected.id,p_name:file.name,p_path:path,p_size:file.size,p_mime:file.type});if(recordError){throw Error('資料情報の登録結果を確認できません。再読み込みして履歴を確認してください。');}const all=await reload();setSelected(all.find(x=>x.id===selected.id)||null);setNotice('資料を保存しました。承諾前はお客様に公開されません。');}catch(e){setError((e as Error).message+(uploaded?'':' 操作は未完了です。'))}finally{setBusy(false)}}
 let totals:ReturnType<typeof quoteTotals>|null=null;try{if(form.quote_items)totals=quoteTotals(form.quote_items)}catch{}
 if(!invitationUIEnabled)return <main className="authPage"><p>現在この機能は利用できません。</p></main>;
 return <main style={{maxWidth:1100,margin:'32px auto',padding:'0 20px 60px'}}><Link href="/admin">← 管理画面</Link><h1>新規案件登録・顧客招待</h1><p>ホームページやメールのお問い合わせを登録します。お客様が承諾するまでは管理者だけが内容を確認できます。</p>
 {error&&<p role="alert" className="errorBox">{error}</p>}{notice&&<p role="status" style={{padding:14,background:'#eaf5ef'}}>{notice}</p>}
 {!ready?<p>管理者権限を確認中…</p>:<><section style={{padding:20,border:'1px solid #dbe3ec',borderRadius:12,marginBottom:24}}><h2>受付案件</h2><button disabled={busy} onClick={()=>open(null)}>＋ 新しい受付案件</button><div style={{overflowX:'auto'}}><table style={{width:'100%',minWidth:640,textAlign:'left',borderCollapse:'collapse'}}><thead><tr><th>会社・案件</th><th>招待先</th><th>招待状況</th><th>会員・案件紐付け</th><th></th></tr></thead><tbody>{rows.map(i=><tr key={i.id}><td style={{padding:'12px 0'}}>{i.company_name}<br/><strong>{i.title}</strong></td><td>{i.email}</td><td>{i.invitations[0]?status(i.invitations[0]):'招待メール未送信'}</td><td>{memberStatus(i)}</td><td><button disabled={busy} onClick={()=>open(i)}>開く</button></td></tr>)}</tbody></table></div></section>
 <section style={{padding:24,border:'1px solid #dbe3ec',borderRadius:12}}><h2>{selected?'受付案件の詳細':'新規案件登録'}</h2>{selected?.accepted_at?<p>案件紐付け完了。<Link href={'/admin/projects/'+selected.project_id}>既存の案件画面を開く →</Link></p>:null}
 <form onSubmit={e=>{e.preventDefault();void save()}}><fieldset disabled={busy||!!selected?.accepted_at} style={{border:0,padding:0,minWidth:0}}><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(240px,1fr))',gap:16}}>
 {([['company_name','会社名'],['contact_name','担当者名'],['email','メールアドレス'],['title','案件名']] as const).map(([k,label])=><label key={k}>{label}<input required type={k==='email'?'email':'text'} value={form[k]} maxLength={k==='email'?254:200} onChange={e=>change(k,e.target.value)} style={{display:'block',width:'100%',boxSizing:'border-box'}}/></label>)}
 <label>制作区分<select value={form.production_category} onChange={e=>change('production_category',e.target.value)} style={{display:'block',width:'100%'}}>{Object.entries({technical:'テクニカルイラスト',photo_trace:'写真トレース',realistic:'リアルイラスト','3dcg':'3DCG',animation:'アニメーション',manual:'マニュアル',other:'その他'}).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>希望納期<input type="date" value={form.desired_deadline} onChange={e=>change('desired_deadline',e.target.value)} style={{display:'block'}}/></label></div>
 <label style={{display:'block',marginTop:16}}>依頼内容<textarea value={form.description} maxLength={10000} rows={5} onChange={e=>change('description',e.target.value)} style={{display:'block',width:'100%',boxSizing:'border-box'}}/></label>
 <h3>正式見積りの準備</h3><p>明細を準備した場合、招待を承諾したお客様にこの内容を提示します。見積りなしで招待し、後から既存の案件画面で提示することもできます。</p>
 <CheckboxRow checked={form.quote_items!==null} onChange={e=>change('quote_items',e.target.checked?[]:null)}
 description="オンにすると、正式見積りの明細と納期を入力できます。">招待と合わせて正式見積りを準備する</CheckboxRow>
 {form.quote_items!==null&&<><QuoteItemsEditor items={form.quote_items} onChange={xs=>change('quote_items',xs)}/><p>税抜 {totals?.subtotal.toLocaleString()??'—'}円 ／ 税込 {totals?.total.toLocaleString()??'—'}円 ／ {totals?.hours??'—'}時間</p><label>正式見積りの納期<input required type="date" value={form.quote_deadline} onChange={e=>change('quote_deadline',e.target.value)}/></label></>}
 <p><button className="primaryButton" type="submit">{busy?'処理中…':'受付案件を保存'}</button></p></fieldset></form>
 {dirty&&<p>未保存の変更があります。招待する前に保存してください。</p>}{selected&&!selected.accepted_at&&<div style={{display:'flex',gap:16,flexWrap:'wrap'}}><button className="primaryButton" disabled={busy||dirty} onClick={()=>action('send')}>招待を送信・再送</button><button disabled={busy||dirty} onClick={()=>action('revoke')}>招待を取り消す</button></div>}
 {selected&&!selected.accepted_at&&<section>
  <h3>会員・案件紐付け</h3><p>{memberStatus(selected)}</p>
  {selected.registered_customer?.confirmed&&<p>認証済みメールアドレス <strong>{selected.registered_customer.email}</strong></p>}
  {linkableInvitation(selected)&&<button type="button" className="primaryButton" disabled={busy||dirty} onClick={linkCustomer}>認証済み会員に案件を紐付ける</button>}
 </section>}
 {selected&&<section><h3>制作資料</h3><p>最大30ファイル、各50MB。招待承諾前は管理者だけが閲覧できます。</p>{!selected.accepted_at&&<label>資料を追加<input type="file" style={{maxWidth:"100%"}} disabled={busy||dirty} onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value=''}}/></label>}{selected.files?.map(f=><p key={f.id}><button disabled={busy} onClick={async()=>{const {data,error}=await getSupabaseBrowserClient().storage.from('project-files').createSignedUrl(f.storage_path,60,{download:f.file_name});if(error||!data){setError('資料を取得できません。');return}window.open(data.signedUrl,'_blank','noopener,noreferrer')}}>{f.file_name}</button></p>)}</section>}
 {preview&&<section style={{padding:16,background:'#fff6df',marginTop:20}}><strong>検証用メール（実送信なし）</strong><p>宛先：{preview.to}</p><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{preview.text}</pre><a href={preview.url} target="_blank" rel="noreferrer">テスト招待を開く</a></section>}
 {selected?.invitations.length?<><h3>招待履歴</h3>{selected.invitations.map(v=><p key={v.id}>{date(v.created_at)} — {status(v)} ／ 期限 {date(v.expires_at)}{v.accepted_at?(v.linked_by_admin?' ／ 管理者紐付け ':' ／ 承諾 ')+date(v.accepted_at):''}</p>)}</>:null}</section></>}
 </main>;
}
