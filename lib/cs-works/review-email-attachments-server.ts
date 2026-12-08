import type { SupabaseClient } from '@supabase/supabase-js';
import { reviewEmailAttachmentType, reviewEmailMaxBytes, reviewEmailMaxFiles } from './review-email-attachments';

export async function loadReviewEmailAttachments(db: SupabaseClient, projectId: string, ids: string[]) {
  if (!ids.length || ids.length > reviewEmailMaxFiles) return;
  const { data, error } = await db.from('project_files').select('file_name,file_size,storage_path')
    .eq('project_id', projectId).in('id', ids).in('file_type', ['review', 'revision']);
  if (error) throw error;
  if (data.length !== ids.length || data.some(file =>
    !reviewEmailAttachmentType(file.file_name) || !Number.isSafeInteger(file.file_size)
    || file.file_size < 1 || !file.storage_path?.startsWith(projectId + '/')
    || /(^|\/)\.\.?($|\/)|\\|\/\//.test(file.storage_path)
  ) || data.reduce((total, file) => total + file.file_size, 0) > reviewEmailMaxBytes) return;

  const attachments: { filename: string; content: string; contentType: string }[] = [];
  let total = 0;
  for (const file of data) {
    const { data: blob, error: downloadError } = await db.storage.from('project-files').download(file.storage_path);
    if (downloadError) throw downloadError;
    if (!blob || blob.size < 1 || blob.size !== file.file_size) return;
    total += blob.size;
    if (total > reviewEmailMaxBytes) return;
    const bytes = Buffer.from(await blob.arrayBuffer());
    const contentType = reviewEmailAttachmentType(file.file_name)!;
    const valid = contentType === 'application/pdf' ? bytes.subarray(0, 5).toString('ascii') === '%PDF-'
      : contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      : bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
    if (!valid) return;
    attachments.push({
      filename: file.file_name.replace(/[\x00-\x1f\x7f/\\]/g, '_'),
      content: bytes.toString('base64'),
      contentType,
    });
  }
  return attachments;
}
