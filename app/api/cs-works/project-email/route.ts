import { NextRequest } from 'next/server';
import { actor, body, failure, reply, uuid } from '@/lib/cs-works/invitations-server';
import { emailDb, emailEnabled, emailReceivingConfigured } from '@/lib/cs-works/project-email-server';

export async function POST(request: NextRequest) {
  try {
    const input = await body(request, 4096);
    const { action, projectId } = input;
    if (!uuid(projectId)) return failure('22023');
    const manage = action === 'settings' || action === 'outbound-attachments';
    const identity = await actor(request, manage);
    if (!identity) return failure('42501');
    const { db } = identity;

    if (action === 'outbound-attachments') {
      if (typeof input.allowed !== 'boolean') return failure('22023');
      const { data, error } = await emailDb().from('projects')
        .update({ review_email_attachments_allowed: input.allowed })
        .eq('id', projectId).select('id').single();
      return error || !data ? failure() : reply({ ok: true });
    }
    if (manage) {
      if (!emailEnabled()) return reply({ error: 'メール連携は準備中です。' }, 409);
      const mode = input.mode;
      if (!['off', 'text', 'attachments'].includes(mode)) return failure('22023');
      if (mode !== 'off' && !emailReceivingConfigured()) {
        return reply({ error: 'メール受信設定が完了していません。' }, 409);
      }
      const { data, error } = await emailDb().from('projects').update({ email_mode: mode })
        .eq('id', projectId).select('id').single();
      return error || !data ? failure() : reply({ ok: true });
    }
    if (action === 'history') {
      if (!emailEnabled()) return reply([]);
      const { data, error } = await db.rpc('csworks_project_email_history', { p_project: projectId });
      return error ? failure(error.code) : reply(data);
    }
    if (action !== 'attachment' || !uuid(input.messageId) || !uuid(input.attachmentId)) return failure('22023');
    const { data, error } = await db.rpc('csworks_project_email_attachment', {
      p_project: projectId, p_message: input.messageId, p_attachment: input.attachmentId,
    });
    if (error) return failure(error.code);
    if (!data?.path?.startsWith(projectId + '/')) return failure('42501');
    const signed = await emailDb().storage.from('csworks-email').createSignedUrl(data.path, 60, { download: data.name });
    return signed.error ? failure() : reply({ url: signed.data.signedUrl });
  } catch {
    return failure();
  }
}
