export const reviewEmailMaxBytes = 8 * 1024 * 1024;
export const reviewEmailMaxFiles = 4;

export function reviewEmailAttachmentType(filename: string) {
  if (/\.pdf$/i.test(filename)) return 'application/pdf';
  if (/\.png$/i.test(filename)) return 'image/png';
  if (/\.jpe?g$/i.test(filename)) return 'image/jpeg';
}
