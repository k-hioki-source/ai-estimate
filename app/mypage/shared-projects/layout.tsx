import type { Metadata } from 'next';

export const metadata: Metadata = { title: '共有された案件｜CS Works', referrer: 'no-referrer', robots: { index: false, follow: false } };
export default function SharedProjectsLayout({ children }: { children: React.ReactNode }) { return children; }
