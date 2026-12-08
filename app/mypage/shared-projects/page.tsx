'use client';

import Link from 'next/link';
import { EmailBadge, EmailAttachments } from '@/components/cs-works/ProjectMessageEmail';
import { projectEmailRequest, type EmailMessageFields } from '@/lib/cs-works/project-email-client';
import { useEffect, useState } from 'react';
import ProjectImageAnnotations from '@/components/cs-works/ProjectImageAnnotations';
import { readParticipantInvite, storeParticipantInvite, participantRequest, sharedProjectsPath } from '@/lib/cs-works/participants-client';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { SavedAnnotation } from '@/lib/cs-works/image-annotations';

type ProjectSummary = { id: string; title: string; project_code: string };
type Annotation = SavedAnnotation & { author: string; mine: boolean; updated_at: string };
type ReviewFile = { id: string; name: string; mime: string | null; batchId: string; round: number; open: boolean; annotations: Annotation[] };
type Project = ProjectSummary & {
 canAnnotate: boolean;
 phases: { id: string; name: string; starts_on: string; ends_on: string; progress: number }[];
 files: ReviewFile[];
};

type Message = EmailMessageFields & { id: string; message: string; sender_type: string; created_at: string };

function SharedMessages({ projectId }: { projectId: string }) {
 const [items, setItems] = useState<Message[]>([]);
 const [error, setError] = useState('');
 useEffect(() => {
  let active = true;
  async function load() {
   try {
    const messages = await projectEmailRequest<Message[]>('history', projectId);
    if (active) { setItems(messages); setError(''); }
   } catch {
    if (active) setError('メッセージ履歴を読み込めませんでした。');
   }
  }
  void load();
  window.addEventListener('focus', load);
  return () => { active = false; window.removeEventListener('focus', load); };
 }, [projectId]);
 if (!error && !items.length) return null;
 return <section className="dashboardCard">
  <h2>案件メッセージ</h2>
  {error && <p role="alert">{error}</p>}
  <div className="chatList">{items.map(item => <div className="chatRow other" key={item.id}>
   <div className="chatMeta"><strong>{item.sender_type === 'admin' ? 'クリエイトサポート' : item.email_sender || 'お客様'}</strong>
    <EmailBadge source={item.email_source} />
    <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString('ja-JP', {timeZone:'Asia/Tokyo'})}</time>
   </div>
   <div className="chatBubble">{item.message}<EmailAttachments projectId={projectId} message={item} /></div>
  </div>)}</div>
 </section>;
}

export default function SharedProjectsPage() {
 const [returnTo, setReturnTo] = useState(sharedProjectsPath);
 const [email, setEmail] = useState('');
 const [token, setToken] = useState('');
 const [project, setProject] = useState<Project | null>(null);
 const [projects, setProjects] = useState<ProjectSummary[]>([]);
 const [ready, setReady] = useState(false);
 const [busy, setBusy] = useState(false);
 const [error, setError] = useState('');
 const [preview, setPreview] = useState<{ file: ReviewFile; url: string; annotation?: Annotation; editable: boolean } | null>(null);

 useEffect(() => {
  let active = true;
  const fragment = window.location.hash.slice(1);
  if (/^[A-Za-z0-9_-]{43}$/.test(fragment)) {
   storeParticipantInvite(fragment);
   history.replaceState(null, '', location.pathname + location.search);
  }
  setToken(/^[A-Za-z0-9_-]{43}$/.test(fragment) ? fragment : readParticipantInvite());
  const id = new URLSearchParams(location.search).get('project');
  if (id) setReturnTo(sharedProjectsPath + '?project=' + encodeURIComponent(id));
  void (async () => {
   try {
    const { data } = await getSupabaseBrowserClient().auth.getUser();
    if (!active || !data.user) return;
    setEmail(data.user.email ?? '');
    if (id) {
     const result = await participantRequest<Project>('shared', { projectId: id });
     if (active) setProject(result);
    } else {
     const result = await participantRequest<ProjectSummary[]>('shared');
     if (active) setProjects(result);
    }
   } catch (e) { if (active) setError((e as Error).message); }
   finally { if (active) setReady(true); }
  })();
  return () => { active = false; };
 }, []);

 async function accept() {
  setBusy(true);
  setError('');
  try {
   const result = await participantRequest<{ projectId: string }>('accept', { token });
   storeParticipantInvite('');
   location.assign(sharedProjectsPath + '?project=' + result.projectId);
  } catch (e) { setError((e as Error).message); }
  finally { setBusy(false); }
 }

 async function openFile(file: ReviewFile, editable: boolean, annotation?: Annotation) {
  if (!project) return;
  setBusy(true);
  setError('');
  try {
   const { url } = await participantRequest<{ url: string }>('preview', { projectId: project.id, batchId: file.batchId, fileId: file.id });
   setPreview({ file, url, annotation, editable });
  } catch (e) { setError((e as Error).message); }
  finally { setBusy(false); }
 }

 async function reloadProject(id: string) {
  try { setProject(await participantRequest<Project>('shared', { projectId: id })); }
  catch (e) { setError((e as Error).message); }
 }

 return <main className="myPageShell">
  <header className="myPageHeader"><div><div className="authBrand">CS Works</div><h1>{project?.title || '共有された案件'}</h1></div><Link href="/mypage">My Pageへ</Link></header>
  {error && <p role="alert" className="errorBox">{error}</p>}
  {!ready ? <p>読み込み中…</p> : !email ? <section className="dashboardCard">
   <h2>案件の招待を受け取る</h2><p>招待先と同じメールアドレスでログイン、または会員登録してください。</p>
   <Link href={'/login?returnTo=' + encodeURIComponent(returnTo)}>ログイン</Link>{' ／ '}
   <Link href="/signup">無料会員登録</Link>
   <p>メール認証後は、元の招待リンクからも再開できます。</p>
  </section> : <>
   {token && !project && <section className="dashboardCard">
    <h2>案件へのご招待</h2><p>ログイン中のメールアドレス {email}</p>
    <button type="button" className="primaryButton" disabled={busy} onClick={accept}>招待を受け取る</button>{' '}
    <button type="button" disabled={busy} onClick={() => { storeParticipantInvite(''); setToken(''); }}>閉じる</button>
   </section>}
   {!project && <section className="dashboardCard">
    <h2>参加している案件</h2>
    {projects.length ? <ul>{projects.map(p => <li key={p.id}><a href={sharedProjectsPath + '?project=' + p.id}>{p.title || p.project_code}</a></li>)}</ul> : <p>参加している共有案件はありません。</p>}
   </section>}
   {project && <>
    <p>{project.project_code}</p>
    <SharedMessages key={project.id} projectId={project.id} />
    <section className="dashboardCard">
     <h2>公開スケジュール</h2>
     {project.phases.length ? <ul>{project.phases.map(p => <li key={p.id}>{p.name}　{p.starts_on} ～ {p.ends_on}　{p.progress}%</li>)}</ul> : <p>公開された工程はありません。</p>}
    </section>
    <section className="dashboardCard">
     <h2>確認用イラスト・赤入れ</h2>
     {project.files.length ? <ul>{project.files.map(file => <li key={file.batchId + file.id}>
      <strong>{file.name}</strong>（確認回 {file.round}）{' '}
      <button type="button" disabled={busy} onClick={() => void openFile(file, false)}>プレビュー</button>{' '}
      {project.canAnnotate && file.open && file.mime?.startsWith('image/') && <button type="button" disabled={busy} onClick={() => void openFile(file, true, file.annotations.find(a => a.mine))}>自分の赤入れを編集</button>}
      {!!file.annotations.length && <ul>{file.annotations.map((annotation, index) => <li key={index}>
       <button type="button" disabled={busy} onClick={() => void openFile(file, false, annotation)}>{annotation.mine ? '自分' : annotation.author}の赤入れを見る</button>
       {' '}<time dateTime={annotation.updated_at}>{new Date(annotation.updated_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}</time>
      </li>)}</ul>}
     </li>)}</ul> : <p>公開された確認用イラストはありません。</p>}
    </section>
   </>}
  </>}
  {preview && project && (preview.file.mime?.startsWith('image/') ?
   <ProjectImageAnnotations key={preview.file.batchId + preview.file.id} projectId={project.id} batchId={preview.file.batchId}
    file={{ id: preview.file.id, file_name: preview.file.name }} url={preview.url} editable={preview.editable} saved={preview.annotation}
    onClose={() => setPreview(null)} onSaved={() => void reloadProject(project.id)}
    saveDocument={(version, document) => participantRequest<{ version: number }>('annotate', {
     projectId: project.id, batchId: preview.file.batchId, fileId: preview.file.id, version, document,
    })} /> :
   <section className="dashboardCard">
    <h2>{preview.file.name}</h2><a href={preview.url} target="_blank" rel="noopener noreferrer">別タブでファイルを開く</a>{' '}
    <button type="button" onClick={() => setPreview(null)}>閉じる</button>
   </section>)}
 </main>;
}
