import { createClient } from '@supabase/supabase-js';
import { createHmac, timingSafeEqual } from 'node:crypto';

export const emailEnabled = () => process.env.CSWORKS_EMAIL_ENABLED === 'true';
export const emailDb = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
export type EmailMember = { id: string; email: string; is_owner: boolean };

export async function emailMembers(db: ReturnType<typeof emailDb>, projectId: string) {
  const { data, error } = await db.rpc('csworks_email_members', { p_project: projectId });
  if (error) throw error;
  return data as EmailMember[];
}

const inboundDomain = () => process.env.CSWORKS_EMAIL_INBOUND_DOMAIN?.trim().toLowerCase();
function replyConfig() {
  const secret = process.env.CSWORKS_EMAIL_REPLY_SECRET;
  const domain = inboundDomain();
  if (!emailEnabled() || !domain || !/^[a-z0-9.-]+\.[a-z]+$/.test(domain) || !secret || secret.length < 32) return;
  return { domain, secret };
}

export function emailReceivingConfigured() {
  return Boolean(replyConfig() && process.env.CSWORKS_EMAIL_WEBHOOK_SECRET?.startsWith('whsec_')
    && (process.env.CSWORKS_EMAIL_RECEIVING_API_KEY || process.env.RESEND_API_KEY));
}

export function replyAddress(projectId: string, member: EmailMember) {
  const config = replyConfig();
  if (!config) return;
  const { domain, secret } = config;
  const id = projectId.replace(/-/g, '').toLowerCase();
  const token = createHmac('sha256', secret).update(id + ':' + member.id + ':' + member.email).digest('hex').slice(0, 26);
  return `p-${id}-${token}@${domain}`;
}

export function mailbox(value: unknown) {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return '';
  const email = (value.match(/<([^<>]+)>\s*$/)?.[1] ?? value).trim().toLowerCase();
  return /^[^\s<>,@]+@[^\s<>,@]+$/.test(email) ? email : '';
}

export function replyProject(address: string) {
  const match = address.match(/^p-([a-f0-9]{8})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{4})([a-f0-9]{12})-[a-z0-9_-]{26}@(.+)$/);
  if (match && match[6] === inboundDomain()) return match.slice(1, 6).join('-');
}

export function sameSecret(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyInbound(raw: string, headers: Headers) {
  const secret = process.env.CSWORKS_EMAIL_WEBHOOK_SECRET;
  const id = headers.get('svix-id');
  const timestamp = headers.get('svix-timestamp');
  const signatures = headers.get('svix-signature');
  if (!secret?.startsWith('whsec_') || !id || !timestamp || !/^\d+$/.test(timestamp) || !signatures
      || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const expected = createHmac('sha256', Buffer.from(secret.slice(6), 'base64'))
    .update(`${id}.${timestamp}.${raw}`).digest('base64');
  return signatures.split(' ').some(value => value.startsWith('v1,') && sameSecret(value.slice(3), expected));
}

export async function resendReceive<T>(path: string): Promise<T> {
  const key = process.env.CSWORKS_EMAIL_RECEIVING_API_KEY || process.env.RESEND_API_KEY;
  if (!key) throw Error('Missing Resend receiving key');
  const response = await fetch('https://api.resend.com/emails/receiving/' + path, {
    headers: { Authorization: 'Bearer ' + key }, cache: 'no-store', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error('Resend receiving request failed');
  return response.json();
}
