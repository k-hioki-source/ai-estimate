import { createHash, randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { actor, body, failure, reply, uuid } from '@/lib/cs-works/invitations-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export async function POST(req: NextRequest) {
 try {
  let input;
  try { input = await body(req); }
  catch { return reply({ error: '入力内容を確認してください。' }, 400); }
  const manage = ['list', 'issue', 'revoke'].includes(input.action);
  const identity = await actor(req, manage);
  if (!identity) return reply({ error: manage ? '管理者権限が必要です。' : 'ログインしてください。' }, manage ? 403 : 401);
  const { db } = identity;
  const project = input.projectId;
  if (input.action === 'accept') {
   if (typeof input.token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) return reply({ error: '招待リンクを確認してください。' }, 400);
   const { data, error } = await db.rpc('csworks_accept_project_participant', { p_hash: hash(input.token) });
   return error?.code === '42501' ? reply({ error: '招待先と同じ認証済みアカウントでログインし、有効期限をご確認ください。' }, 403) : error ? failure(error.code) : reply(data);
  }
  if (input.action === 'shared') {
   if (project != null && !uuid(project)) return failure('22023');
   const { data, error } = await db.rpc('csworks_shared_projects', { p_project: project ?? null });
   return error ? failure(error.code) : reply(data);
  }
  if (!uuid(project)) return failure('22023');
  if (manage) {
   if (input.action === 'issue' && typeof input.email !== 'string') return failure('22023');
   if (input.action === 'revoke' && !uuid(input.inviteId)) return failure('22023');
   const token = input.action === 'issue' ? randomBytes(32).toString('base64url') : null;
   const origin = token ? new URL(process.env.CSWORKS_APP_ORIGIN || '') : null;
   if (origin && (origin.protocol !== 'https:' || origin.username || origin.password)) return failure();
   const { data, error } = await db.rpc('csworks_manage_project_participants', {
    p_project: project, p_action: input.action, p_email: token ? input.email : null,
    p_hash: token ? hash(token) : null, p_invite: input.action === 'revoke' ? input.inviteId : null,
   });
   if (error?.code === '23505') return reply({ error: 'この方は参加済みです。' }, 409);
   return error ? failure(error.code) : reply(token ? { ...data, url: origin!.origin + '/mypage/shared-projects#' + token } : data);
  }
  if (!uuid(input.batchId) || !uuid(input.fileId)) return failure('22023');
  const scope = { p_project: project, p_batch: input.batchId, p_file: input.fileId };
  if (input.action === 'annotate') {
   if (!Number.isSafeInteger(input.version) || input.version < 0) return failure('22023');
   const { data, error } = await db.rpc('csworks_save_participant_annotations', { ...scope, p_version: input.version, p_document: input.document });
   return error ? failure(error.code) : reply(data);
  }
  if (input.action === 'preview') {
   const { data: path, error } = await db.rpc('csworks_shared_project_file', scope);
   if (error || !path) return failure(error?.code ?? '42501');
   const service = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
   const { data, error: signingError } = await service.storage.from('project-files').createSignedUrl(path, 120);
   return signingError ? failure() : reply({ url: data.signedUrl });
  }
  return failure('22023');
 } catch { return failure(); }
}
