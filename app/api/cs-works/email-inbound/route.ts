import { randomUUID } from 'node:crypto';
import { convert } from 'html-to-text';
import sharp from 'sharp';
import { NextRequest } from 'next/server';
import { reply, uuid } from '@/lib/cs-works/invitations-server';
import { emailDb, emailEnabled, emailMembers, mailbox, replyAddress, replyProject, resendReceive, sameSecret, verifyInbound } from '@/lib/cs-works/project-email-server';

export const runtime = 'nodejs';
export const maxDuration = 120;
const maxBytes = 5 * 1024 * 1024;
type Attachment = { filename: string; content_type: string; content_disposition?: string; size?: number; download_url: string };
type SavedFile = { id: string; name: string; path: string };

async function image(file: Attachment) {
  if (file.content_disposition?.startsWith('inline') || (file.size ?? 0) > maxBytes
    || !['image/jpeg', 'image/png'].includes(file.content_type)) return;
  const url = new URL(file.download_url);
  if (url.origin !== 'https://cdn.resend.app' || url.username || url.password) return;
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12000) });
  if (!response.ok || !response.body) throw Error('Attachment download failed');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); return; }
    chunks.push(value);
  }
  try {
    const input = sharp(Buffer.concat(chunks), { limitInputPixels: 16000000, failOn: 'warning' });
    const { format } = await input.metadata();
    if (format !== (file.content_type === 'image/png' ? 'png' : 'jpeg')) return;
    const content = await input.rotate().resize({ width: 3200, height: 3200, fit: 'inside', withoutEnlargement: true }).toFormat(format).toBuffer();
    if (content.length <= maxBytes) return content;
  } catch {
    return;
  }
}

const accepted = () => reply({ ok: true });
function plainText(text: string) {
  return text.replace(/\r\n?/g, '\n').split(/\n\s*(?:>[^\n]*|On [^\n]+ wrote:|[-]+\s*Original Message\s*[-]+|差出人:|[^\n]*さんは書きました[:：])/i)[0]
    .replace(/\u0000/g, '').trim().slice(0, 30000);
}

export async function POST(request: NextRequest) {
  if (!emailEnabled()) return reply({ error: 'Disabled' }, 404);
  const raw = await request.text();
  if (raw.length > 200000 || !verifyInbound(raw, request.headers)) return reply({ error: 'Invalid signature' }, 401);
  const saved: SavedFile[] = [];
  let storage: ReturnType<ReturnType<typeof emailDb>['storage']['from']> | undefined;
  let commitAttempted = false;
  try {
    const event = JSON.parse(raw);
    if (event.type !== 'email.received' || !uuid(event.data?.email_id)) return accepted();
    const { email_id: providerId, from, to } = event.data;
    const sender = mailbox(from);
    const destinations = Array.isArray(to) ? [...new Set(to.map(mailbox).filter(Boolean))] as string[] : [];
    const projectAddresses = destinations.filter(replyProject);
    if (!sender || projectAddresses.length !== 1) return accepted();
    const address = projectAddresses[0];
    const projectId = replyProject(address)!;
    const db = emailDb();
    const { data: project, error } = await db.from('projects').select('email_mode,status').eq('id', projectId).maybeSingle();
    if (error) throw error;
    if (!project || project.email_mode === 'off' || project.status === 'cancelled') return accepted();
    const member = (await emailMembers(db, projectId)).find(candidate => {
      const expected = replyAddress(projectId, candidate);
      return candidate.email === sender && expected && sameSecret(address, expected);
    });
    if (!member) return accepted();

    const email = await resendReceive<{
      text: string | null; html: string | null; message_id: string | null;
      headers: Record<string, string> | null; attachments: unknown[] | null;
      authentication: { dkim?: string; dmarc?: string } | null;
    }>(providerId + '?html_format=cid');
    if (email.authentication?.dmarc !== 'pass' && email.authentication?.dkim !== 'pass') return accepted();
    const headers = Object.fromEntries(Object.entries(email.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)]));
    if ((headers['auto-submitted'] && headers['auto-submitted'].trim().toLowerCase() !== 'no')
      || /^(bulk|list|junk)$/i.test(headers.precedence ?? '') || headers['list-id']
      || headers['x-csworks-notification']) return accepted();

    storage = db.storage.from('csworks-email');
    let omitted = Boolean(email.attachments?.length && project.email_mode !== 'attachments');
    if (project.email_mode === 'attachments' && email.attachments?.length) {
      const { data } = await resendReceive<{ data: Attachment[] }>(providerId + '/attachments');
      omitted = data.length > 4 || data.length < email.attachments.length;
      for (const file of data.slice(0, 4)) {
        const content = await image(file);
        if (!content) { omitted = true; continue; }
        const id = randomUUID();
        const path = `${projectId}/${providerId}/${id}`;
        const { error: uploadError } = await storage.upload(path, content, { contentType: file.content_type });
        if (uploadError) throw uploadError;
        const suffix = file.content_type === 'image/png' ? '.png' : '.jpg';
        const name = (file.filename || 'image').replace(/[\x00-\x1f/\\]/g, '_').replace(/\.[^.]+$/, '').slice(0, 120) + suffix;
        saved.push({ id, path, name });
      }
    }
    const message = plainText(email.text?.trim() || convert((email.html ?? '').slice(0, 250000), {
      wordwrap: false,
      selectors: [
        { selector: 'blockquote', format: 'skip' },
        { selector: '.gmail_quote', format: 'skip' },
        { selector: 'img', format: 'skip' },
        { selector: 'a', options: { ignoreHref: true } },
      ],
    }));
    if (!message && !saved.length && !omitted) return accepted();
    commitAttempted = true;
    const { data: inserted, error: insertError } = await db.rpc('csworks_receive_project_email', {
      p_project: projectId, p_member: member.id, p_sender: sender, p_provider: providerId,
      p_message_id: (email.message_id || event.data.message_id || '').trim().slice(0, 998) || null,
      p_body: [message, omitted ? '［取り込めなかった添付ファイルがあります。必要に応じてCS Worksからアップロードしてください。］' : ''].filter(Boolean).join('\n\n') || '画像を受信しました。',
      p_attachments: saved,
    });
    if (insertError) throw insertError;
    if (!inserted && saved.length) await storage.remove(saved.map(file => file.path));
    return accepted();
  } catch {
    if (!commitAttempted && storage && saved.length) await storage.remove(saved.map(file => file.path));
    console.error('CS Works inbound email processing failed');
    return reply({ error: 'Email processing failed' }, 503);
  }
}
