'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { participantRequest, sharedProjectsPath } from '@/lib/cs-works/participants-client';

type Invite = { id: string; email: string; expires_at: string; accepted_at: string | null; revoked_at: string | null };
const format = (date: string) => new Date(date).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' });

export default function ProjectParticipants({ projectId }: { projectId: string }) {
 const [open, setOpen] = useState(false);
 const [invites, setInvites] = useState<Invite[]>([]);
 const [email, setEmail] = useState('');
 const [url, setUrl] = useState('');
 const [issuedTo, setIssuedTo] = useState('');
 const [error, setError] = useState('');
 const [notice, setNotice] = useState('');
 const [busy, setBusy] = useState(false);

 useEffect(() => {
  if (!open) return;
  let active = true;
  participantRequest<Invite[]>('list', { projectId }).then(rows => { if (active) setInvites(rows); })
   .catch(e => { if (active) setError(e.message); });
  return () => { active = false; };
 }, [open, projectId]);

 async function change(action: 'issue' | 'revoke', invite?: Invite) {
  if (action === 'revoke' && !confirm(`${invite?.email} の招待または閲覧権限を取り消しますか？`)) return;
  setBusy(true);
  setError('');
  setNotice('');
  try {
   const result = await participantRequest<{ url?: string }>(action, { projectId, email, inviteId: invite?.id });
   setUrl(result.url ?? '');
   setIssuedTo(result.url ? email.trim() : '');
   setInvites(await participantRequest<Invite[]>('list', { projectId }));
   if (action === 'revoke') setNotice('招待または閲覧権限を取り消しました。');
  } catch (e) { setError((e as Error).message); }
  finally { setBusy(false); }
 }

 return <details className="scheduleDisclosure" onToggle={e => setOpen(e.currentTarget.open)}>
  <summary>確認担当者の招待・管理</summary>
  <section style={{ padding: '0 20px 20px' }}>
   <p>招待した方は、公開スケジュール、確認用イラスト、赤入れを確認できます。見積書・発注・請求は案件の担当アカウントで扱います。</p>
   <Link href={sharedProjectsPath + '?project=' + projectId}>参加者の赤入れを見る →</Link>
   <form onSubmit={e => { e.preventDefault(); void change('issue'); }}>
    <label>招待先メールアドレス <input type="email" value={email} maxLength={254} onChange={e => setEmail(e.target.value)} required /></label>{' '}
    <button type="submit" disabled={busy}>招待リンクを発行</button>
   </form>
   {url && <p><label>招待リンク <input value={url} readOnly onFocus={e => e.target.select()} /></label>{' '}
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(url); setNotice('コピーしました。'); } catch { setNotice('リンク欄からコピーしてください。'); } }}>コピー</button>{' '}
    <a href={`mailto:${encodeURIComponent(issuedTo)}?subject=${encodeURIComponent('CS Works 確認担当者のご招待')}&body=${encodeURIComponent('次のリンクを開き、このメールの宛先と同じアドレスでログインまたは会員登録して、案件への招待を受け取ってください。\n\n' + url + '\n\n招待リンクの有効期限は発行から7日です。')}`}>メールを作成</a></p>}
   {notice && <p role="status">{notice}</p>}
   {error && <p role="alert" className="errorBox">{error}</p>}
   <ul>{invites.map(invite => <li key={invite.id}>
    {invite.email} — {invite.revoked_at ? '取消済み' : invite.accepted_at ? '参加済み' : Date.parse(invite.expires_at) <= Date.now() ? '期限切れ' : '承諾待ち（期限 ' + format(invite.expires_at) + '）'}
    {!invite.revoked_at && <> <button type="button" disabled={busy} onClick={() => void change('revoke', invite)}>取り消す</button></>}
   </li>)}</ul>
  </section>
 </details>;
}
