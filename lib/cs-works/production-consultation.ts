export const productionConsultationPath = '/mypage/support?production=1';
export const productionReceptionPath = '/admin/support?production=1';

export type ProductionConsultation = {
  status: 'pending' | 'converted' | 'spam';
  project_id: string | null;
};

export const consultationStatus = {
  pending: '受付中',
  converted: '案件化済み',
  spam: '迷惑相談',
};

export function isCsWorksDetailPath(path: string) {
  return /^\/(mypage|admin)\/(projects|support)\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(path);
}
