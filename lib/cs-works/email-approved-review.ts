import { getSupabaseBrowserClient } from '../supabase/client';

export async function advanceEmailApprovedReview<T>(
  projectId: string, batchId: string, requestId: string,
  file: File, path: string, mime: string,
): Promise<T> {
  const db = getSupabaseBrowserClient();
  // This RPC is installed independently of the generated client schema.
  const { data, error } = await (db.rpc as any)('csworks_advance_email_approved_review', {
    p_project_id: projectId,
    p_batch_id: batchId,
    p_request_id: requestId,
    p_name: file.name,
    p_path: path,
    p_mime: mime,
    p_size: file.size,
  });
  if (error?.code === '40001' || error?.code === '23505') {
    throw new Error('確認状態が更新されています。画面を再読み込みして確認してください。');
  }
  if (error) throw new Error('次の稿を登録できませんでした。時間をおいて再試行してください。');
  return data as T;
}
