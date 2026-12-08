import { getSupabaseBrowserClient } from '@/lib/supabase/client';

export type EmailMode = 'off' | 'text' | 'attachments';
export type EmailMessageFields = {
  email_source?: 'incoming' | 'outgoing' | null;
  email_sender?: string | null;
  email_attachments?: { id: string; name: string }[];
};

export async function projectEmailRequest<T>(action: string, projectId: string, params: Record<string, string | boolean> = {}): Promise<T> {
  const { data } = await getSupabaseBrowserClient().auth.getSession();
  if (!data.session) throw Error('ログインしてください。');
  const response = await fetch('/api/cs-works/project-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + data.session.access_token },
    body: JSON.stringify({ action, projectId, ...params }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '処理を完了できませんでした。');
  return result;
}
