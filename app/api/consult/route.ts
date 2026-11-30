import { NextResponse } from 'next/server';
import { productionConsultationPath } from '@/lib/cs-works/production-consultation';

export function POST() {
  return NextResponse.json({
    success: false,
    error: '制作相談はCS Worksにログインして送信してください。',
    consultationPath: productionConsultationPath,
  }, { status: 410 });
}
