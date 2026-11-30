import { getSupabaseBrowserClient } from '@/lib/supabase/client';
export async function invitationRequest(path: string, input?: unknown) {
 const { data } = await getSupabaseBrowserClient().auth.getSession();
 if (!data.session) throw Error('ログインしてください。');
 const r = await fetch(path, { method: input ? 'POST' : 'GET', cache: 'no-store', headers: { Authorization: 'Bearer ' + data.session.access_token, ...(input ? { 'Content-Type': 'application/json' } : {}) }, ...(input ? { body: JSON.stringify(input) } : {}) });
 const result = await r.json(); if (!r.ok) throw Error(result.error || '処理を完了できません。'); return result;
}
export const invitationUIEnabled = process.env.NEXT_PUBLIC_CSWORKS_INVITATIONS === 'true' && process.env.NEXT_PUBLIC_CSWORKS_ACCESS_HARDENING === 'true' && process.env.NEXT_PUBLIC_CSWORKS_FORMAL_QUOTES === 'true';

const pendingKey = 'csworks.pendingInvitation';

export function rememberInvitation(token: string) {
 const saved = JSON.stringify({ token, until: Date.now() + 7 * 86400000 });
 for (const scope of ['localStorage', 'sessionStorage'] as const) {
  try {
   window[scope].setItem(pendingKey, saved);
   return;
  } catch { /* Try the other browser storage scope. */ }
 }
}

export function pendingInvitation(): string {
 for (const scope of ['localStorage', 'sessionStorage'] as const) {
  try {
   const storage = window[scope];
   const saved = JSON.parse(storage.getItem(pendingKey) || 'null');
   if (saved?.until > Date.now() && /^[A-Za-z0-9_-]{43}$/.test(saved.token)) return saved.token;
   storage.removeItem(pendingKey);
  } catch { /* Continue if storage is unavailable. */ }
 }
 return '';
}

export function forgetInvitation(token: string) {
 for (const scope of ['localStorage', 'sessionStorage'] as const) {
  try {
   const storage = window[scope];
   if (JSON.parse(storage.getItem(pendingKey) || 'null')?.token === token) storage.removeItem(pendingKey);
  } catch { /* Continue if storage is unavailable. */ }
 }
}

export async function signupInvitationHash() {
 const token = pendingInvitation();
 if (!token) return undefined;
 const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
 return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
