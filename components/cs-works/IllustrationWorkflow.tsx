'use client';
import CheckboxRow from '@/components/cs-works/CheckboxRow';
import { useCallback, useEffect, useRef, useState } from 'react';
import { illustrationsEnabled, type Illustration, type IllustrationContext, type IllustrationProject, type IllustrationResult } from '../../lib/cs-works/illustrations';
import { illustrationRequest, notifyIllustrationResult } from '../../lib/cs-works/illustrations-client';
import { hasUnsavedAnnotations } from '../../lib/cs-works/image-annotations-client';
import { getSupabaseBrowserClient } from '../../lib/supabase/client';
import type { ReviewFile } from '../../lib/cs-works/image-annotations';
import ProjectFilePreview from './ProjectFilePreview';
import { reviewEmailAttachmentType, reviewEmailMaxBytes, reviewEmailMaxFiles } from '../../lib/cs-works/review-email-attachments';
import { advanceEmailApprovedReview, advanceEmailApprovedIllustrations } from '../../lib/cs-works/email-approved-review';
import ProjectFileShare from './ProjectFileShare';
const labels = { in_production: '制作中', customer_review: 'お客様確認中', revision: '修正対応中', approved: '承認済み' };
const stateStyles = {
 in_production: { color: '#334155', background: '#f1f5f9', border: '#94a3b8' },
 customer_review: { color: '#92400e', background: '#fffbeb', border: '#f59e0b' },
 revision: { color: '#9a3412', background: '#fff7ed', border: '#f97316' },
 approved: { color: '#166534', background: '#f0fdf4', border: '#22c55e' },
};
const current = (i: Illustration) => i.versions.find(v => v.id === i.current_version_id);
const reviewKey = (i: Illustration) => current(i)?.id || i.id;
function FileActions({ file, editable = false, url: initial }: { file: ReviewFile; editable?: boolean; url?: string }) {
 const [url, setUrl] = useState(initial), [error, setError] = useState(''), [busy, setBusy] = useState(false);
 useEffect(() => { setUrl(initial); }, [file.id, initial]);
 async function open() { setBusy(true); setError(''); try { const { data, error } = await getSupabaseBrowserClient().storage.from('project-files').createSignedUrl(file.storage_path, 3600); if (error || !data) throw Error('ファイルを表示できません。'); setUrl(data.signedUrl); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
 return <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8 }}>
  <span style={{ overflowWrap: 'anywhere' }}>{file.file_name}</span>
  {url ? <ProjectFilePreview url={url} fileName={file.file_name} mimeType={file.mime_type} projectId={file.project_id} fileId={file.id} fileType={file.file_type} annotationEditable={editable} /> : <button type="button" disabled={busy} onClick={open}>{busy ? '読み込み中…' : 'ファイルを表示'}</button>}
  <ProjectFileShare fileId={file.id} projectId={file.project_id} fileType={file.file_type} />
  {error && <span role="alert">{error}</span>}
 </div>;
}
export default function IllustrationWorkflow({ project, isAdmin = false, customerEditor = false, reviewEmailAttachmentsAllowed = false, onProject }: { project: IllustrationProject; isAdmin?: boolean; customerEditor?: boolean; reviewEmailAttachmentsAllowed?: boolean; onProject: (p: any) => void }) {
 const [context, setContext] = useState<IllustrationContext | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState('');
 const [selected, setSelected] = useState<string[]>([]), [decisions, setDecisions] = useState<Record<string, 'approval' | 'revision_request'>>({}), [comments, setComments] = useState<Record<string, string>>({});
 const [finalBatches, setFinalBatches] = useState<string[]>([]);
 const [emailSelected, setEmailSelected] = useState<string[]>([]);
 const [includeExternalShare, setIncludeExternalShare] = useState(false);
 const [includeReviewAttachments, setIncludeReviewAttachments] = useState(false);
 useEffect(() => { setIncludeReviewAttachments(false); }, [project.id, reviewEmailAttachmentsAllowed]);
 const [files, setFiles] = useState<Record<string, File | null>>({}), [urls, setUrls] = useState<Record<string, string>>({});
 const fileInputs = useRef<Record<string, HTMLInputElement | null>>({});
 const pendingFiles = useRef<Record<string, { file: File; requestId: string; path: string; mime: string; uploaded: boolean }>>({});
 const request = useRef<{ signature: string; id: string } | null>(null);
 const reload = useCallback(async () => {
  const c = await illustrationRequest<IllustrationContext>(project.id); setContext(c); setSelected([]); setEmailSelected([]); setFinalBatches([]);
  const paths = c.items.flatMap(i => { const v = current(i); return v ? [v.file.storage_path] : []; });
  if (paths.length) { const r = await getSupabaseBrowserClient().storage.from('project-files').createSignedUrls(paths, 3600); if (!r.error && r.data) setUrls(Object.fromEntries(r.data.filter(x => x.signedUrl).map(x => [x.path!, x.signedUrl!]))); }
  return c;
 }, [project.id]);
 useEffect(() => { setContext(null); setError(''); setSelected([]); setEmailSelected([]); setFinalBatches([]); setComments({}); setDecisions({}); setUrls({}); setFiles({}); pendingFiles.current = {}; request.current = null;
  if (!illustrationsEnabled) return;
  let active = true;
  illustrationRequest<IllustrationContext>(project.id).then(c => { if (active) setContext(c); }).catch(e => { if (active) setError(e.message); });
  return () => { active = false; };
 }, [project.id]);
 if (!illustrationsEnabled) return <p role="alert">イラスト別の制作管理は現在利用できません。管理者へお問い合わせください。</p>;
 function operationId(body: Record<string, unknown>) { const signature = JSON.stringify(body); if (request.current?.signature !== signature) request.current = { signature, id: crypto.randomUUID() }; return request.current!.id; }
 async function setup(action: 'prepare' | 'begin') {
  if (busy || !window.confirm(action === 'prepare' ? '発注済みの明細からイラスト別の制作管理を準備しますか？' : '制作を開始しますか？')) return;
  setBusy(action); setError(''); setNotice('');
  try { const p = await illustrationRequest<IllustrationProject>(project.id, { action }); onProject(p); await reload(); setNotice(action === 'prepare' ? '発注明細を制作一覧へ引き継ぎました。' : '制作を開始しました。'); } catch (e) { setError((e as Error).message); } finally { setBusy(''); }
 }
 function prepareUpload(i: Illustration, file: File) {
  const extension = file.name.split('.').pop()?.toLowerCase();
  const mime = file.type || ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', pdf: 'application/pdf' } as Record<string, string>)[extension ?? ''];
  const extensions: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
  if (!extensions[mime] || file.size < 1 || file.size > 52428800 || file.name.length > 255) {
   throw new Error(`${i.number} ${i.name} のファイルは50MB以下のPNG・JPEG・PDFを選択してください。`);
  }
  const existing = pendingFiles.current[i.id];
  if (existing?.file === file) return existing;
  const requestId = crypto.randomUUID();
  const path = `${project.id}/illustrations/${i.id}/${requestId}.${extensions[mime]}`;
  const pending = { file, requestId, path, mime, uploaded: false };
  pendingFiles.current[i.id] = pending;
  return pending;
 }
 async function uploadToStorage(pending: ReturnType<typeof prepareUpload>) {
  if (pending.uploaded) return;
  const { error } = await getSupabaseBrowserClient().storage.from('project-files').upload(pending.path, pending.file, {
   contentType: pending.mime, upsert: false,
  });
  if (error) throw new Error(`${pending.file.name} をアップロードできませんでした。接続とファイルを確認してください。`);
  pending.uploaded = true;
 }
 function clearUploads(ids: string[]) {
  for (const id of ids) {
   delete pendingFiles.current[id];
   const input = fileInputs.current[id];
   if (input) input.value = '';
  }
  setFiles(previous => {
   const next = { ...previous };
   for (const id of ids) delete next[id];
   return next;
  });
  setEmailSelected(previous => previous.filter(id => !ids.includes(id)));
 }
 const emailBatch = (i: Illustration) => {
  const review = current(i)?.review;
  return isAdmin && i.state === 'customer_review' && review?.state === 'open' ? review : null;
 };
 async function sendEmailApprovedGroup() {
  if (busy || !context || !emailSelected.length) return;
  setError(''); setNotice('');
  const targets = context.items.filter(item => emailSelected.includes(item.id) && emailBatch(item));
  if (targets.length !== emailSelected.length || targets.length > 200) {
   setError('確認中のイラストを200点まで選択してください。');
   return;
  }
  if (!window.confirm(`${targets.length}点のメール承認を記録し、次の稿の確認依頼を1通にまとめて送りますか？`)) return;
  setBusy('email-bulk');
  let committed = false;
  try {
   const uploads = targets.map(item => {
    const file = files[item.id];
    if (!file) throw new Error(`${item.number} ${item.name} の次の稿を選択してください。`);
    return { item, batchId: emailBatch(item)!.id, pending: prepareUpload(item, file) };
   });
   const items = uploads.map(({ item, batchId, pending }) => ({
    illustrationId: item.id, batchId, fileId: pending.requestId,
    name: pending.file.name, path: pending.path, mime: pending.mime, size: pending.file.size,
   }));
   const requestId = operationId({ action: 'email-bulk', items });
   for (const { pending } of uploads) await uploadToStorage(pending);
   const result = await advanceEmailApprovedIllustrations(project.id, requestId, items);
   committed = true;
   request.current = null;
   clearUploads(targets.map(item => item.id));
   onProject(result.project);
   const sent = !result.replayed && await notifyIllustrationResult(project.id, result);
   await reload();
   setNotice(`${targets.length}点のメール承認と確認依頼を登録しました。`
    + (sent ? '確認依頼メールを1通送信しました。' : 'メールの送信状況を確認してください。'));
  } catch (e) {
   setError(committed ? '確認依頼は登録済みです。「最新の状態を取得」を押してください。' : (e as Error).message);
  } finally { setBusy(''); }
 }
 async function upload(i: Illustration, emailApprovedBatchId?: string) {
  const file = files[i.id];
  if (!file || busy) return;
  setError(''); setNotice('');
  if (emailApprovedBatchId && !window.confirm('現在の稿に対するメール承認を記録し、新しい稿のお客様確認を依頼しますか？')) return;
  setBusy(i.id);
  let attached = false;
  try {
   const pending = prepareUpload(i, file);
   const { mime } = pending;
   await uploadToStorage(pending);
   const result = emailApprovedBatchId
    ? await advanceEmailApprovedReview<IllustrationResult>(project.id, emailApprovedBatchId, pending.requestId, file, pending.path, mime)
    : null;
   if (!result) await illustrationRequest(project.id, { action: 'attach', illustrationId: i.id, requestId: pending.requestId, name: file.name, path: pending.path, mime, size: file.size });
   attached = true; clearUploads([i.id]);
   if (result) {
    onProject(result.project);
    const sent = !result.replayed && await notifyIllustrationResult(project.id, result);
    await reload();
    setNotice('メール承認を記録し、新しい稿の確認依頼を登録しました。' + (sent ? 'お客様へメール通知しました。' : 'メールの送信状況を確認してください。'));
   } else {
    await reload();
    setNotice(`${i.number} ${i.name} の新しい稿を登録しました。確認依頼する対象を選択してください。`);
   }
  } catch (e) { setError(attached ? '稿の登録は完了しています。「最新の状態を取得」を押してください。' : (e as Error).message + (pendingFiles.current[i.id]?.uploaded ? ' ファイルの送信は完了しています。同じファイルのまま再試行できます。' : '')); } finally { setBusy(''); }
 }
 async function send(action: 'start' | 'submit', ids: string[]) {
  if (busy) return; setError(''); setNotice('');
  if (hasUnsavedAnnotations(project.id)) { setError('未保存の赤入れを保存してから送信してください。'); return; }
  const items = context?.items.filter(i => ids.includes(i.id)) || [];
  if (!items.length) { setError('対象のイラストを選択してください。'); return; }
  const attach = action === 'start' && isAdmin && reviewEmailAttachmentsAllowed && includeReviewAttachments;
  if (attach) {
   const reviewFiles = items.map(i => current(i)?.file);
   if (reviewFiles.length > reviewEmailMaxFiles || reviewFiles.some(file =>
    !file || !reviewEmailAttachmentType(file.file_name) || !file.file_size
   ) || reviewFiles.reduce((total, file) => total + (file?.file_size ?? 0), 0) > reviewEmailMaxBytes) {
    setError('メール添付はPDF・JPEG・PNGを最大4件、合計8MBまでです。添付を外してリンクだけで送ることもできます。'); return;
   }
  }
  const body: Record<string, unknown> = action === 'start' ? { action, ids } : { action, items: items.map(i => ({ illustrationId: i.id, batchId: current(i)?.review_batch_id, action: decisions[reviewKey(i)] || 'approval', comment: comments[reviewKey(i)] || '' })) };
  if (action === 'submit' && items.some(i => decisions[reviewKey(i)] === 'revision_request' && !(comments[reviewKey(i)] || '').trim())) { setError('修正依頼するイラストにコメントを入力してください。'); return; }
  if (!window.confirm(action === 'start' ? `${items.length}点をお客様確認へ送りますか？` : `${items.length}点の確認結果を送信しますか？`)) return;
  setBusy(action); let committed = false;
  try {
   const r = await illustrationRequest<IllustrationResult>(project.id, { ...body, requestId: operationId(body) });
   committed = true; onProject(r.project); setSelected([]); request.current = null; const sent = await notifyIllustrationResult(project.id, r, action === 'start' && includeExternalShare, attach); if (action === 'start') { setIncludeExternalShare(false); setIncludeReviewAttachments(false); } await reload();
   setNotice((action === 'start' ? '確認依頼を送信しました。' : '確認結果を保存しました。') + (sent ? '' : 'メール通知のみ失敗しました。'));
  } catch (e) { setError(committed ? '送信内容は保存済みです。「最新の状態を取得」を押してください。' : (e as Error).message); } finally { setBusy(''); }
 }
 async function finalizeEmailApproval() {
  if (!isAdmin || busy || !context || context.project.status !== 'customer_review') return;
  const targets = context.items.filter(i => finalBatches.includes(emailBatch(i)?.id || ''));
  if (!targets.length || targets.length > 200 || targets.length !== finalBatches.length) return;
  const summary = targets.map(i => i.number + ' ' + i.name + ' 第' + current(i)?.revision + '稿');
  if (!window.confirm([
   'お客様のメールで最終OKを確認した ' + targets.length + '点を代理承認しますか？',
   ...summary.slice(0, 15), ...(targets.length > 15 ? ['ほか' + (targets.length - 15) + '点'] : []),
   '承認後はこの稿を変更できません。お客様にも見える履歴に記録されます。',
   'この操作でメール送信や納品は行いません。'
  ].join('\n'))) return;
  setBusy('final-email-approval'); setError(''); setNotice('');
  let recorded = false;
  try {
   const { data, error: failure } = await (getSupabaseBrowserClient().rpc as any)(
    'csworks_admin_finalize_email_approval', { p_project_id: project.id, p_batch_ids: finalBatches }
   );
   if (failure) {
    setError(failure.message?.includes('Annotation draft')
     ? '未送信の赤入れがあるため、選択分の承認を中止しました。お客様に内容をご確認ください。'
     : '代理承認の結果を確認できません。「最新の状態を取得」で対象の稿と承認状況をご確認ください。');
    return;
   }
   recorded = true;
   setFinalBatches([]);
   onProject({ id: data.id, status: data.status });
   await reload();
   setNotice(data.count + '点のメール承認を記録しました。' + (data.status === 'approved'
    ? '全点承認済みです。06 最終納品でファイルを登録できます。納品確定時にはお客様にメールが送られます。'
    : '残りのイラストの制作・確認を続けてください。'));
  } catch {
   setError(recorded ? '承認は記録済みです。画面を再読み込みしてください。' : '処理結果を確認できません。画面を再読み込みしてください。');
  } finally { setBusy(''); }
 }
 const waiting = isAdmin && context?.project.status === 'customer_review'
  ? context.items.filter(i => emailBatch(i)) : [];
 const editableProject = context && ['in_production', 'revision', 'customer_review'].includes(context.project.status);
 const selectable = (i: Illustration) => isAdmin ? !!editableProject && ['in_production', 'revision'].includes(i.state) && !!current(i) && !current(i)?.review_batch_id : customerEditor && i.state === 'customer_review' && current(i)?.review?.state === 'open';
 return <section aria-label="イラスト別の制作・確認" style={{ marginTop: 20, padding: 'clamp(12px, 3vw, 24px)', border: '2px solid #93b4fb', borderRadius: 18, background: '#f1f6ff', boxShadow: '0 4px 18px rgba(30, 64, 175, .08)' }}>
  <header style={{ marginBottom: 20 }}>
   <h4 style={{ margin: '0 0 8px', color: '#173d9a', fontSize: 22, fontWeight: 800, lineHeight: 1.5 }}>イラスト別の制作・確認</h4>
   <p style={{ margin: 0, color: '#334155', fontSize: 14, lineHeight: 1.8 }}>{isAdmin ? 'イラストごとに稿を登録し、お客様へ確認を依頼します。' : customerEditor ? '各イラストのファイルを確認し、承認または修正依頼を送信してください。' : 'イラストごとの制作状況と確認履歴を表示しています。'}</p>
  </header>
  {!context ? <p role={error ? 'alert' : 'status'}>{error || '制作一覧を読み込み中…'}</p> : !context.project.illustration_workflow ? <div>
    {isAdmin && ['ordered', 'in_production'].includes(context.project.status) ? <><p>発注が確定したイラスト明細を制作一覧へ引き継ぎます。</p><button type="button" disabled={!!busy} onClick={() => setup('prepare')}>発注明細から制作一覧を準備</button></> : <p>管理者が制作一覧を準備しています。</p>}
  </div> : <>
   <div aria-label="制作状況の集計" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 10, marginBottom: 22 }}>
    {[{ label: '全イラスト', count: context.items.length, color: '#1e40af', background: '#e0ebff', border: '#93b4fb' }, ...(['approved', 'customer_review', 'revision', 'in_production'] as const).map(state => ({ label: labels[state], count: context.items.filter(i => i.state === state).length, ...stateStyles[state] }))].map(stat => <div key={stat.label} style={{ padding: '12px 14px', border: `1px solid ${stat.border}`, borderRadius: 12, background: stat.background, color: stat.color }}><span style={{ display: 'block', fontSize: 13, fontWeight: 700 }}>{stat.label}</span><strong style={{ display: 'block', marginTop: 4, fontSize: 26, lineHeight: 1.3 }}>{stat.count}<span style={{ fontSize: 14, marginLeft: 4 }}>点</span></strong></div>)}
   </div>
   {waiting.length > 0 && <details style={{ background: '#fff', padding: 16, border: '1px solid #477761', borderRadius: 10, marginBottom: 20 }}>
    <summary style={{ cursor: 'pointer', color: '#135537', fontWeight: 700 }}>メールで最終OKを受領した場合の代理承認（確認中 {waiting.length}点）</summary>
    <p>お客様から最終OKをいただいた稿だけを選択してください。次の稿を提出する場合は、下の各イラストから操作してください。</p>
    <fieldset disabled={!!busy} style={{ border: 0, padding: 0, minWidth: 0 }}>
     <legend>最終承認するイラスト</legend>
     <button type="button" disabled={waiting.length > 200} onClick={() => setFinalBatches(waiting.map(i => emailBatch(i)!.id))}>確認中の全{waiting.length}点を選択</button>{' '}
     <button type="button" onClick={() => setFinalBatches([])}>選択解除</button>
     <div style={{ maxHeight: 320, overflowY: 'auto', marginBlock: 12 }}>
      {waiting.map(i => {
       const bid = emailBatch(i)!.id;
       return <label key={bid} style={{ display: 'block', padding: '8px 4px', borderBottom: '1px solid #e2e8f0', overflowWrap: 'anywhere' }}>
        <input type="checkbox" checked={finalBatches.includes(bid)} onChange={e => setFinalBatches(e.target.checked ? [...finalBatches, bid] : finalBatches.filter(id => id !== bid))} />
        {' '}{i.number} {i.name} ／ 第{current(i)?.revision}稿 ／ {current(i)?.file.file_name}
       </label>;
      })}
     </div>
     <p>履歴に管理者の代理承認として記録します。メール送信はありません。別途「06 最終納品」を確定するとお客様に通知されます。</p>
     <button type="button" disabled={!finalBatches.length || finalBatches.length > 200} onClick={finalizeEmailApproval}
      style={{ padding: '12px 16px', background: finalBatches.length ? '#176144' : '#586779', color: 'white', borderRadius: 8 }}>
      選択した{finalBatches.length}点を代理承認する
     </button>
    </fieldset>
   </details>}
   {isAdmin && (error || notice) && <p role={error ? 'alert' : 'status'} style={{ color: error ? '#b91c1c' : '#14532d' }}>{error || notice}</p>}
   {isAdmin && context.project.status === 'ordered' && <button type="button" disabled={!!busy} onClick={() => setup('begin')}>制作開始</button>}
   {isAdmin && reviewEmailAttachmentsAllowed && context.items.some(i => selectable(i)) && (
    <CheckboxRow checked={includeReviewAttachments} disabled={!!busy}
     onChange={event => setIncludeReviewAttachments(event.target.checked)}
     description="PDF・JPEG・PNGを最大4件、合計8MBまで。プレビューリンクも付きます。">
     今回の確認依頼メールに対象ファイルを添付する
    </CheckboxRow>
   )}
   <div style={{ display: 'grid', gap: 22 }}>
   {context.items.map(i => { const v = current(i); const canSelect = selectable(i); const emailBatchId = emailBatch(i)?.id; const canUpload = isAdmin && editableProject && ['in_production', 'revision'].includes(i.state); return <article key={i.id} style={{ minWidth: 0, padding: 'clamp(14px, 3vw, 22px)', border: `2px solid ${(selected.includes(i.id) || emailSelected.includes(i.id)) ? '#2563eb' : stateStyles[i.state].border}`, borderLeft: `6px solid ${stateStyles[i.state].border}`, borderRadius: 14, background: '#fff', boxShadow: '0 3px 10px rgba(15, 23, 42, .06)' }}>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', paddingBottom: 14, marginBottom: 14, borderBottom: '1px solid #dbe3ec' }}>
     {canSelect && <CheckboxRow accessibleLabel={`${i.number} ${i.name}を選択`} checked={selected.includes(i.id)} disabled={!!busy} onChange={e => setSelected(xs => e.target.checked ? [...xs, i.id] : xs.filter(id => id !== i.id))}>選択</CheckboxRow>}
     <strong style={{ overflowWrap: 'anywhere', fontSize: 18, color: '#0f172a' }}>{i.number} {i.name}</strong><span style={{ background: stateStyles[i.state].background, color: stateStyles[i.state].color, border: `1px solid ${stateStyles[i.state].border}`, fontWeight: 700, fontSize: 13, padding: '5px 10px', borderRadius: 999 }}>{labels[i.state]}</span>{v && <span>第{v.revision}稿</span>}
    </div>
    {v ? <FileActions key={v.file_id} file={v.file} url={urls[v.file.storage_path]} editable={customerEditor && !isAdmin && i.state === 'customer_review' && v.review?.state === 'open'} /> : <p>確認用ファイルはまだありません。</p>}
    {(canUpload || emailBatchId) && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}><input type="file" ref={node => { fileInputs.current[i.id] = node; }} aria-label={`${i.number} ${i.name}のファイル`} accept="image/png,image/jpeg,application/pdf" disabled={!!busy} onChange={e => setFiles(xs => ({ ...xs, [i.id]: e.target.files?.[0] || null }))} /><button type="button" disabled={!!busy || !files[i.id]} onClick={() => upload(i, emailBatchId)}>{busy === i.id ? '処理中…' : emailBatchId ? 'メール承認を記録して次の稿を提出' : '新しい稿をアップロード'}</button></div>}
    {emailBatchId && <CheckboxRow accessibleLabel={`${i.number} ${i.name}をメール承認の一括提出に選択`}
     checked={emailSelected.includes(i.id)} disabled={!!busy}
     onChange={e => setEmailSelected(ids => e.target.checked ? [...ids, i.id] : ids.filter(id => id !== i.id))}>
     メール承認の一括提出に含める
    </CheckboxRow>}
    {canSelect && isAdmin && <button type="button" disabled={!!busy} onClick={() => send('start', [i.id])} style={{ marginTop: 12 }}>このイラストの確認を依頼</button>}
    {canSelect && !isAdmin && <fieldset disabled={!!busy} style={{ marginTop: 20, padding: 16, border: '2px solid #93b4fb', borderRadius: 12, minWidth: 0, background: '#f1f6ff' }}><legend style={{ padding: '0 6px', fontWeight: 800, color: '#173d9a' }}>このイラストの確認結果</legend>
     <label>結果 <select style={{ marginLeft: 8, padding: '8px 10px', maxWidth: '100%', border: '1px solid #94a3b8', borderRadius: 8, background: '#fff', color: '#0f172a', font: 'inherit' }} aria-label={`${i.number} ${i.name}の確認結果`} value={decisions[reviewKey(i)] || 'approval'} onChange={e => setDecisions(xs => ({ ...xs, [reviewKey(i)]: e.target.value as 'approval' | 'revision_request' }))}><option value="approval">承認する</option><option value="revision_request">修正を依頼する</option></select></label>
     <textarea aria-label={`${i.number} ${i.name}のコメント`} placeholder="修正依頼の場合はコメントを入力してください。赤入れは画像から下書き保存して送信します。" value={comments[reviewKey(i)] || ''} maxLength={2000} rows={3} onChange={e => setComments(xs => ({ ...xs, [reviewKey(i)]: e.target.value }))} style={{ display: 'block', width: '100%', boxSizing: 'border-box', margin: '12px 0', padding: 12, border: '1px solid #94a3b8', borderRadius: 8, background: '#fff', color: '#0f172a', font: 'inherit', lineHeight: 1.7 }} />
     <button type="button" style={{ background: '#1d4ed8', color: '#fff', border: 0, borderRadius: 10, padding: '12px 16px', fontWeight: 700, lineHeight: 1.6 }} onClick={() => send('submit', [i.id])}>このイラストの確認結果を送信</button>
    </fieldset>}
    {i.versions.length > 0 && <details style={{ marginTop: 12 }}><summary>稿・修正指示の履歴</summary>{i.versions.map(old => <div key={old.id} style={{ marginTop: 12, paddingTop: 8, borderTop: '1px solid #e2e8f0' }}><strong>第{old.revision}稿</strong><span> ／ {old.review?.state === 'approval' ? (old.review.email_approval_next_file_id ? 'メール承認済み' : '承認済み') : old.review?.state === 'revision_request' ? '修正依頼済み' : old.review?.state === 'open' ? '確認中' : '確認依頼前'}</span><FileActions file={old.file} /></div>)}</details>}
   </article>; })}
   </div>
   {context.items.some(emailBatch) && <div style={{ marginTop: 18 }}>
    <button type="button" disabled={!!busy || !emailSelected.length || emailSelected.some(id => !files[id])}
     onClick={sendEmailApprovedGroup} style={{ padding: '12px 18px', borderRadius: 10 }}>
     {busy === 'email-bulk' ? '一括提出中…' : `メール承認を記録して一括提出（${emailSelected.length}点）`}
    </button>
    <p>対象にチェックを入れ、それぞれの次の稿を選ぶと、確認依頼メールを1通にまとめて送れます。</p>
   </div>}
   {isAdmin && context.items.some(i => selectable(i)) && <CheckboxRow checked={includeExternalShare} disabled={!!busy} onChange={event => setIncludeExternalShare(event.target.checked)}
    description="リンクを知っている方がログインなしで閲覧できます。有効期間は7日間です。">
    メールにエンドクライアント向け共有リンクを付ける
   </CheckboxRow>}
   {context.items.some(i => selectable(i)) && <button type="button" disabled={!!busy || !selected.length} onClick={() => send(isAdmin ? 'start' : 'submit', selected)} style={{ marginTop: 16, background: '#1d4ed8', color: '#fff', padding: '12px 18px', border: 0, borderRadius: 10 }}>{isAdmin ? '選択したイラストの確認を依頼' : '選択したイラストの確認結果を送信'}（{selected.length}点）</button>}
  </>}
  {error && context && <p role="alert" style={{ color: '#b91c1c' }}>{error}</p>}{notice && <p role="status">{notice}</p>}
  <button type="button" disabled={!!busy} onClick={() => { setError(''); reload().catch(e => setError(e.message)); }} style={{ marginTop: 14 }}>最新の状態を取得</button>
 </section>;
}
