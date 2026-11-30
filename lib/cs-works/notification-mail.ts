export const notificationFooter = 'このメールは送信専用です。確認・返信は上記のCS Worksページからお願いします。';

export function notificationAddress(fallback = 'onboarding@resend.dev') {
  const replyTo = process.env.CSWORKS_NO_REPLY_EMAIL || 'no-reply@create-support.co.jp';
  return { from: process.env.CSWORKS_NOTIFICATION_FROM_EMAIL || fallback, replyTo };
}
