'use client';

import { useState } from 'react';
import { projectEmailRequest, type EmailMessageFields } from '@/lib/cs-works/project-email-client';

export function EmailBadge({ source }: { source: EmailMessageFields['email_source'] }) {
  return source ? <span aria-label={source === 'incoming' ? 'メールから受信' : 'メールで送信'} title={source === 'incoming' ? 'メールから受信' : 'メールで送信'}>✉</span> : null;
}

export function EmailAttachments({ projectId, message }: { projectId: string; message: EmailMessageFields & { id: string } }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function download(attachmentId: string) {
    setBusy(true);
    setError('');
    try {
      const { url } = await projectEmailRequest<{ url: string }>('attachment', projectId, { messageId: message.id, attachmentId });
      const link = document.createElement('a');
      link.href = url;
      link.rel = 'noreferrer';
      link.click();
    } catch {
      setError('添付画像をダウンロードできませんでした。');
    } finally {
      setBusy(false);
    }
  }
  if (!message.email_attachments?.length) return null;
  return <div>
    <ul>{message.email_attachments.map(file => <li key={file.id}><button type="button" disabled={busy} onClick={() => void download(file.id)}>{file.name} をダウンロード</button></li>)}</ul>
    {error && <p role="alert">{error}</p>}
  </div>;
}
