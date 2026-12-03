import { createHash, randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

const shareLifetime = 7 * 86_400_000;

export function hashFileShareToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function issueProjectFileShares(
  admin: SupabaseClient,
  projectId: string,
  actorId: string,
  fileIds: string[],
) {
  const expiresAt = new Date(Date.now() + shareLifetime).toISOString();
  const links = fileIds.map(fileId => {
    const token = randomBytes(32).toString('base64url');
    return { fileId, tokenHash: hashFileShareToken(token), path: '/api/cs-works/file-share/' + token };
  });
  const { data, error } = await admin.from('project_file_shares').insert(links.map(link => ({
    file_id: link.fileId,
    project_id: projectId,
    token_hash: link.tokenHash,
    created_by: actorId,
    expires_at: expiresAt,
  }))).select('id,file_id');
  if (error || !data) throw new Error('Could not create project file shares');
  const paths = new Map(links.map(link => [link.fileId, link.path]));
  return data.map(({ id, file_id: fileId }: { id: string; file_id: string }) => ({
    id, fileId, path: paths.get(fileId)!, expiresAt,
  }));
}
