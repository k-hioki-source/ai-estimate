'use client';

import {useEffect,useState} from 'react';
import {getSupabaseBrowserClient} from '@/lib/supabase/client';

type Item={id:number;title:string;date:string;link:string;body:string;partial:boolean};
const date=(s:string)=>new Date(s).toLocaleDateString('ja-JP',{timeZone:'Asia/Tokyo'});

type Proposal={before:string;after:string;note:string;created:string;modified:string;paragraph:number};
function readList(key:string):Proposal[]{
  const items=JSON.parse(window.localStorage.getItem(key)??'[]');
  if(!Array.isArray(items)||items.some(x=>!x||!Number.isInteger(x.paragraph)||
    ![x.before,x.after,x.note,x.created,x.modified].every(v=>typeof v==='string')))throw Error();
  return items;
}
export default function WebManager(){
  const [owner,setOwner]=useState(''),[note,N]=useState(''),[feedback,F]=useState('');
  const [versions,V]=useState<Proposal[]>([]);

  const [site,S]=useState('cs'),[kind,K]=useState('pages'),[search,Q]=useState(''),[query,submit]=useState('');
  const [rows,R]=useState<Item[]>([]),[status,M]=useState('取得中…'),[retry,reload]=useState(0);
  const [current,C]=useState<Item>(),[part,P]=useState(0),[draft,D]=useState('');
  useEffect(()=>{
    const ctrl=new AbortController();
    R([]); M('取得中…');
    async function load(){
      const client=getSupabaseBrowserClient();
      const {data:{session}}=await client.auth.getSession();
      if (!session) throw Error('CS Works にログインしてください。');
      const res=await fetch('/api/admin/web-manager?'+new URLSearchParams({site,kind,search:query}),{
        headers:{Authorization:'Bearer '+session.access_token},signal:ctrl.signal,cache:'no-store'
      });
      const data=await res.json();
      if(ctrl.signal.aborted) return;
      if(!res.ok) throw Error(data.error||'取得に失敗しました');
      setOwner(session.user.id);R(data.items); M(data.items.length?'':'該当するページはありません。');
    }
    load().catch(e=>{if(!ctrl.signal.aborted) M(e.message)});
    return ()=>ctrl.abort();
  },[site,kind,query,retry]);
  const parts=current?.body.split(/\n{2,}/).filter(Boolean)??[];
  const original=parts[part]??'';
  const key=current&&owner?'cswm:review:v1:'+owner+':'+site+':'+kind+':'+current.id:'';
  useEffect(()=>{
    F(''); V([]);
    if(key)try{V(readList(key))}catch{F('履歴を読めません。JSON保存をご利用ください。')}
  },[key]);
  const changed=draft!==original||!!note.trim();
  const saved=versions.some(x=>x.modified===current?.date&&x.paragraph===part+1&&x.before===original&&x.after===draft&&x.note===note);
  const discard=()=>!changed||saved||window.confirm('保存していない変更案を破棄しますか？');
  function remember(){
    if(!key||!current||!draft.trim()||saved||!changed)return;
    try{
      const item={before:original,after:draft,note,paragraph:part+1,modified:current.date,created:new Date().toISOString()};
      const next=[item,...readList(key)].slice(0,10);
      window.localStorage.setItem(key,JSON.stringify(next)); V(next); F('この端末に保存しました。');
    }catch{F('保存できません。JSON保存をご利用ください。')}
  }
  function reopen(x:Proposal){
    if(!discard())return;
    P(x.paragraph-1); D(x.after); N(x.note); F('変更案を読み込みました。公開内容に変更はありません。');
  }
  function download(){
    if(!current)return;
    const data={note,page:current.link,id:current.id,modified:current.date,title:current.title,
      paragraph:part+1,before:original,after:draft,created:new Date().toISOString()};
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    a.download='CS-'+site+'-'+current.id+'-'+(part+1)+'.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return <main className="cswm">
    <style>{`
      .cswm{max-width:860px;margin:auto;padding:24px 16px 80px;color:#102e42;font:16px/1.65 system-ui;overflow-wrap:anywhere}
      .cswm h1,.cswm h2{font-size:clamp(21px,4vw,30px);line-height:1.4;margin:16px 0}
      .cswm a{color:#006688;text-decoration:underline}
      .cswm form{display:flex;gap:8px;flex-wrap:wrap;margin:20px 0}
      .cswm :is(input,select,button,textarea){font:inherit;padding:10px;border:1px solid #9aafbd;background:white;color:inherit;min-width:0;max-width:100%;box-sizing:border-box}
      .cswm :is(input,select){flex:1 1 140px}
      .cswm button{cursor:pointer;background:#10344c;color:white}
      .cswm button:disabled{opacity:.5;cursor:default}
      .cswm .row{border:0;border-top:1px solid #cbd8df;text-align:left;background:white;color:#15354a;width:100%;display:block;padding:15px 0}
      .cswm .row:hover{background:#eef7fa}
      .cswm small{display:block;color:#48697b;letter-spacing:.04em}
      .cswm .pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr));gap:16px;margin:20px 0}
      .cswm textarea,.cswm pre{width:100%;height:280px;overflow:auto;padding:14px;box-sizing:border-box;font:inherit;white-space:pre-wrap;margin:4px 0}
      .cswm pre{background:#eef5f7}
    `}</style>
    {current?<><button onClick={()=>{if(discard()) C(undefined)}}>← 一覧へ戻る</button>
      <h2>{current.title}</h2><a href={current.link} target="_blank" rel="noopener noreferrer">公開ページを確認 ↗</a>
      <p>表示用に抽出した文章です。{current.partial?'冒頭5万文字まで表示。':''}このブラウザに記事ごとに最新10件を保存できます。共有端末では機密情報を入力しないでください。</p>
      {parts.length?<><label>修正する段落　<select value={part} onChange={e=>{if(discard()){const i=Number(e.target.value);P(i);D(parts[i]);N('');F('')}}}>
      {parts.map((v,i)=><option key={i} value={i}>{i+1}　{v.slice(0,36)}</option>)}</select></label>
      <div className="pair"><div>公開中の文章<pre>{original}</pre></div><label>変更案<textarea value={draft} onChange={e=>{D(e.target.value);F('')}}/></label></div>
      <label>修正指示（任意）<textarea style={{height:90}} value={note} placeholder="例　分解図の見積りに必要な資料を追記" onChange={e=>{N(e.target.value);F('')}}/></label>
      <button disabled={!changed||saved||!draft.trim()} onClick={remember}>{saved?'端末に保存済み':'この端末に保存'}</button>{' '}
      <button disabled={!changed||!draft.trim()} onClick={download}>変更案を保存（JSON）</button> <button onClick={()=>{if(discard()){D(original);N('');F('')}}}>原文に戻す</button>
      <p role="status">{feedback}</p>
      <h2>この端末の変更履歴（{versions.length}/10）</h2>
      <small>このブラウザのデータを消すと履歴も消えます。長期保管にはJSON保存をご利用ください。修正指示はメモとして保存されます。</small>
      {versions.map((x,i)=>{
        const match=current.date===x.modified&&parts[x.paragraph-1]===x.before;
        return <details key={x.created} style={{borderBottom:'1px solid #bcd1da',padding:'12px 0'}}>
          <summary style={{cursor:'pointer'}}>第{x.paragraph}段落　{new Date(x.created).toLocaleString('ja-JP')}　{(x.note||x.after).slice(0,26)}</summary>
          <p>{x.note}</p><p style={{whiteSpace:'pre-wrap'}}>保存時の原文　{x.before}</p>
          <p style={{whiteSpace:'pre-wrap'}}>変更案　{x.after}</p>
          {match?<button onClick={()=>reopen(x)}>この案を読み込む</button>:<strong>記事の更新日時または原文が異なるため、閲覧のみです。</strong>}
        </details>
      })}</>:<p>本文を抽出できませんでした。</p>}
    </>:<>
      <a href="/admin">← 案件管理</a><h1>CS Works　サイト管理</h1>
      <p><a href="/admin/web-manager/pilot">WordPressの下書き接続テスト →</a></p>
      <small>公開データの閲覧・変更案の作成専用 ｜ WordPressへの書き込みなし</small>
      <form onSubmit={e=>{e.preventDefault();submit(search.trim());reload(n=>n+1)}}>
        <select aria-label="サイト" value={site} onChange={e=>S(e.target.value)}><option value="cs">クリエイトサポート</option><option value="trace">写真トレース</option></select>
        <select aria-label="種類" value={kind} onChange={e=>K(e.target.value)}><option value="pages">固定ページ</option><option value="posts">投稿</option></select>
        <input aria-label="検索語" maxLength={80} placeholder="例　分解図" value={search} onChange={e=>Q(e.target.value)}/><button>検索・更新</button>
      </form>
      <p role="status">{status||((query?'「'+query+'」の検索結果　':'')+'更新順・最大10件')}</p>
      {rows.map(r=><button key={r.link} className="row" onClick={()=>{C(r);P(0);N('');D(r.body.split(/\n{2,}/).filter(Boolean)[0]??'')}}>
        <small>{date(r.date)}　#{r.id}</small><strong>{r.title}　→</strong></button>)}
    </>}
  </main>
}
