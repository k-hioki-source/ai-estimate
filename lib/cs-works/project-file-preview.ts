const uuidPattern = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const previewPathPattern = new RegExp(`^/mypage/projects/${uuidPattern}\\?preview=${uuidPattern}$`, 'i');

export function isProjectFilePreviewPath(path: string) {
  return previewPathPattern.test(path);
}

export function previewKind(fileName: string, mimeType?: string | null): 'image' | 'pdf' | null {
  const type = (mimeType ?? '').trim().toLowerCase().split(';')[0];
  const name = fileName.trim().toLowerCase();
  if (type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (type.startsWith('image/') || /(?:\.|[-_])(png|jpe?g|gif|webp)$/.test(name)) return 'image';
  return null;
}
