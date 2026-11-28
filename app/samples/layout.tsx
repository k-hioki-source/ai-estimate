import type { Metadata } from 'next';
export const metadata: Metadata = {
  title: 'CS Works｜案件サンプル',
  description: 'ラフ確認・修正指示、制作スケジュール、正式見積りから納品までを体験できるサンプルです。',
  robots: { index: false, follow: false },
  alternates: { canonical: null },
};
export default function Layout({children}:{children:React.ReactNode}) { return children; }
