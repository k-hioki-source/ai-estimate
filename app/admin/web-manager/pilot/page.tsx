'use client';
import {useState} from 'react';
import {getSupabaseBrowserClient} from '@/lib/supabase/client';

type Draft={id:number;body:string;version:string;previous:string|null};
export default function Pilot(){
  const [draft,setDraft]=useState<Draft>();
  const [body,setBody]=useState('');
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('接続を確認すると、専用下書きの本文を読み込みます。');
  const [fresh,setFresh]=useState(false);
  const [pending,ask]=useState<'save'|'restore'>();
  async function run(action:'read'|'save'|'restore'){
    if(busy)return;
    const write=action!=='read';
    const target=action==='save'?body:draft?.previous;
    if(write && (!draft || !fresh || !target || pending!==action))return;
    ask(undefined);
    if(!write && draft && draft.body!==body && !confirm('未保存の入力を破棄しますか？'))return;
    setBusy(true);setFresh(false);setMessage('確認しています…');
    try{
      const {data:{session}}=await getSupabaseBrowserClient().auth.getSession();
      if(!session)throw Error('CS Worksにログインしてください。');
      const request=async(post:boolean)=>{
        const r=await fetch('/api/admin/web-manager/pilot',{
          method:post?'POST':'GET',cache:'no-store',
          headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
          body:post?JSON.stringify({action,body:target,version:draft?.version}):undefined
        });
        const data=await r.json();
        if(!r.ok)throw Error(data.error||'接続を確認してください。');
        return data as Draft;
      };
      const result=await request(write);
      const actual=write?await request(false):result;
      if(write && (actual.body!==target || actual.previous!==draft?.body || actual.version!==result.version || actual.id!==draft?.id))
        throw Error('更新結果が一致しません。再読み込みしてください。');
      setDraft(actual);setBody(actual.body);setFresh(true);
      setMessage(action==='read'?'読み込みました。':action==='save'?'保存した本文と復元用の本文を再確認しました。':'復元した本文を再確認しました。');
    }catch(e){setMessage((e instanceof Error?e.message:'通信失敗')+' 更新前に接続を再確認してください。')}
    finally{setBusy(false)}
  }
  return <main className="csPilot">
    <style>{`
      .csPilot{max-width:720px;margin:auto;padding:24px 16px 80px;font:16px/1.7 system-ui;color:#133449}
      .csPilot h1{font-size:25px}.csPilot h2{font-size:18px}
      .csPilot pre,.csPilot textarea{white-space:pre-wrap;overflow-wrap:anywhere;background:#edf5f7;padding:14px;font:inherit;width:100%;box-sizing:border-box}
      .csPilot textarea{background:white;border:1px solid #617c8e}
      .csPilot button{padding:12px 18px;background:#10344c;color:white;border:0;font:inherit;cursor:pointer}
      .csPilot button:disabled{opacity:.45;cursor:default}
    `}</style>
    <a href="/admin/web-manager">← サイト管理</a>
    <h1>クリエイトサポート ｜ 下書き接続テスト</h1>
    <p>更新できるのは「CS Works 接続テスト」の本文のみです。公開はできません。復元できるのは直前の1回分です。</p>
    <button disabled={busy} onClick={()=>run('read')}>接続確認・読み直し</button>
    <p role="status">{message}</p>
    {draft&&<>
      <h2>読み込み時の本文　#{draft.id}</h2><pre>{draft.body}</pre>
      <label>変更案（文字のみ）<textarea rows={6} disabled={busy||!!pending} value={body} onChange={e=>setBody(e.target.value)}/></label>
      <button disabled={busy||!fresh||!body.trim()||body===draft.body} onClick={()=>ask('save')}>変更前を保存して下書き更新</button>
      {draft.previous!==null&&<><h2>復元用の本文</h2><pre>{draft.previous}</pre>
        <button disabled={busy||!fresh} onClick={()=>ask('restore')}>この本文に戻す</button></>}
      {pending&&<section role="alert" style={{padding:16,border:'2px solid #146676',marginTop:12}}>
        <strong>{pending==='save'?'更新前の本文を保存し、前回の復元データを上書きします。':'未保存の案を破棄して復元します。'}</strong>
        <pre>{pending==='save'?body:draft.previous}</pre>
        <button onClick={()=>ask(undefined)}>キャンセル</button>{' '}
        <button disabled={busy} onClick={()=>run(pending)}>{pending==='save'?'下書き更新を確定':'復元を確定'}</button>
      </section>}
    </>}
  </main>
}
