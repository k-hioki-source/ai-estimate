import { invitationRequest } from './invitations-client';

export const sharedProjectsPath = '/mypage/shared-projects';
const pendingKey = 'csworks.participant.invitation';
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function readParticipantInvite() {
 try {
  const saved = JSON.parse(localStorage.getItem(pendingKey) || 'null');
  if (saved?.until > Date.now() && tokenPattern.test(saved.token)) return saved.token as string;
  localStorage.removeItem(pendingKey);
 } catch { /* The original link can be reopened. */ }
 return '';
}

export function storeParticipantInvite(token: string) {
 try {
  if (!token) localStorage.removeItem(pendingKey);
  else localStorage.setItem(pendingKey, JSON.stringify({ token, until: Date.now() + 7 * 86400000 }));
 } catch { /* The original link can be reopened. */ }
}

export function participantRequest<T>(action: string, input: object = {}): Promise<T> {
 return invitationRequest('/api/cs-works/project-participants', { action, ...input });
}
