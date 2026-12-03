'use client';

import { useEffect, useState } from 'react';
import { annotationImage, annotationsEnabled } from '../../lib/cs-works/image-annotations';
import { previewKind } from '../../lib/cs-works/project-file-preview';
import { getSupabaseBrowserClient } from '../../lib/supabase/client';
import { ReviewAnnotationButton } from './ProjectReviewAnnotations';

type Props = {
  url?: string | null;
  referenceStoragePath?: string;
  fileName: string;
  mimeType?: string | null;
  projectId?: string;
  fileId?: string;
  fileType?: string;
  annotationEditable?: boolean;
  initiallyOpen?: boolean;
};

export default function ProjectFilePreview({ url: initialUrl, referenceStoragePath, fileName, mimeType, projectId, fileId, fileType, annotationEditable = false, initiallyOpen = false }: Props) {
  const [open, setOpen] = useState(initiallyOpen);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const url = previewUrl ?? initialUrl ?? undefined;
  const isPptxReference = !!referenceStoragePath && !!fileId && /\.pptx$/i.test(fileName);
  const kind = isPptxReference ? 'pdf' : previewKind(fileName, mimeType);

  useEffect(() => {
    return () => {
      if (previewUrl?.startsWith('blob:')) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !window.document.querySelector('[data-csworks-annotation-dialog]')) setOpen(false);
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  async function accessReference(action: 'preview' | 'download' | 'open') {
    if (!referenceStoragePath || busy) return;
    setError('');
    if (action === 'preview' && isPptxReference) {
      if (previewUrl) {
        setOpen(true);
        return;
      }
      setBusy(true);
      try {
        const { data } = await getSupabaseBrowserClient().auth.getSession();
        if (!data.session) throw new Error('ログインし直してください。');
        const response = await fetch('/api/cs-works/project-files/pptx-preview?fileId=' + encodeURIComponent(fileId!), {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + data.session.access_token },
          cache: 'no-store',
        });
        if (!response.ok) {
          const result = await response.json().catch(() => null);
          throw new Error(result?.error || 'PPTXをプレビューできませんでした。');
        }
        setPreviewUrl(URL.createObjectURL(await response.blob()));
        setOpen(true);
      } catch (error) {
        setError(error instanceof Error ? error.message : 'PPTXをプレビューできませんでした。');
      } finally {
        setBusy(false);
      }
      return;
    }
    const tab = action === 'open' ? window.open('', '_blank') : null;
    if (action === 'open' && !tab) {
      setError('新しいタブを開けませんでした。ブラウザーのポップアップ設定をご確認ください。');
      return;
    }
    if (tab) tab.opener = null;
    setBusy(true);
    try {
      const { data, error: signingError } = await getSupabaseBrowserClient().storage
        .from('project-files').createSignedUrl(referenceStoragePath, 3600, action === 'download' ? { download: fileName } : undefined);
      if (signingError || !data?.signedUrl) throw new Error('Signed URL unavailable');
      if (tab) {
        tab.location.replace(data.signedUrl);
      } else if (action === 'download') {
        const link = document.createElement('a');
        link.href = data.signedUrl;
        link.download = fileName;
        document.body.append(link);
        link.click();
        link.remove();
      } else {
        setPreviewUrl(data.signedUrl);
        setOpen(true);
      }
    } catch {
      tab?.close();
      setError('ファイルを開けませんでした。画面を再読み込みしてお試しください。');
    } finally {
      setBusy(false);
    }
  }

  if (!url && !referenceStoragePath) return null;
  const downloadUrl = url ? new URL(url) : null;
  downloadUrl?.searchParams.set('download', fileName);
  const controlStyle = { display: 'inline-flex', flex: '0 0 auto', width: 'auto', marginRight: 10, padding: '6px 12px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', color: '#1e40af', fontSize: 13, whiteSpace: 'nowrap' as const, textDecoration: 'none' };

  return (
    <>
      {referenceStoragePath ? (
        <button type="button" disabled={busy} style={controlStyle} onClick={() => void accessReference('download')}>ダウンロード</button>
      ) : (
        <a href={downloadUrl?.toString()} download={fileName} target="_blank" rel="noopener noreferrer" style={controlStyle}>ダウンロード</a>
      )}
      {annotationsEnabled && projectId && fileId && ['review', 'revision'].includes(fileType ?? '') && annotationImage(fileName, mimeType) && <ReviewAnnotationButton projectId={projectId} fileId={fileId} fileName={fileName} mimeType={mimeType} url={url} editable={annotationEditable} />}
      {kind ? <button
        type="button"
        disabled={busy}
        onClick={() => referenceStoragePath ? void accessReference('preview') : setOpen(true)}
        style={{ display: 'inline-flex', flex: '0 0 auto', width: 'auto', alignItems: 'center', justifyContent: 'center', marginRight: 10, padding: '6px 12px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', color: '#1e40af', cursor: 'pointer', fontSize: 13, whiteSpace: 'nowrap' }}
      >
        {isPptxReference && busy ? '処理中…' : 'プレビュー'}
      </button> : <span style={{ fontSize: 12, color: '#64748b' }}>プレビュー非対応（ダウンロードをご利用ください）</span>}
      {referenceStoragePath && <button type="button" disabled={busy} style={controlStyle} onClick={() => void accessReference('open')}>ファイルを開く →</button>}
      {!open && error && <span role="alert">{error}</span>}
      {open && kind && url && (
        <div
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
          style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(15,23,42,.82)', display: 'flex', flexDirection: 'column', padding: 16 }}
        >
          <div style={{ display: 'flex', flexDirection: 'row', flexWrap: 'nowrap', alignItems: 'center', justifyContent: 'flex-end', gap: 12, color: '#fff', paddingBottom: 12, width: '100%' }}>
            <strong style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fileName}</strong>
            {annotationsEnabled && projectId && fileId && ['review', 'revision'].includes(fileType ?? '') && annotationImage(fileName, mimeType) && <ReviewAnnotationButton projectId={projectId} fileId={fileId} fileName={fileName} mimeType={mimeType} url={url} editable={annotationEditable} />}
            {referenceStoragePath && !isPptxReference ? (
              <button type="button" disabled={busy} style={controlStyle} onClick={() => void accessReference('open')}>別タブで開く</button>
            ) : (
            <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: '#bfdbfe', flex: '0 0 auto', width: 'auto', whiteSpace: 'nowrap', display: 'inline-flex' }}>別タブで開く</a>
            )}
            {error && <span role="alert">{error}</span>}
            <button type="button" onClick={() => setOpen(false)} aria-label="プレビューを閉じる" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: '0 0 auto', width: 'auto', minWidth: 'unset', whiteSpace: 'nowrap', border: 0, borderRadius: 6, padding: '8px 12px', background: '#fff', cursor: 'pointer' }}>閉じる ×</button>
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {kind === 'image' ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={fileName} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', background: '#fff' }} />
            ) : (
              <iframe src={url} title={fileName} style={{ width: '100%', height: '100%', border: 0, borderRadius: 8, background: '#fff' }} />
            )}
          </div>
        </div>
      )}
    </>
  );
}
