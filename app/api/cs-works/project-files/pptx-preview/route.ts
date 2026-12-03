import { createClient } from '@supabase/supabase-js';
import { Sandbox } from '@vercel/sandbox';
import { NextRequest } from 'next/server';

export const runtime = 'nodejs';
export const maxDuration = 300;

const maxSourceBytes = 50 * 1024 * 1024;
const maxPdfBytes = 30 * 1024 * 1024;
const noStore = { 'Cache-Control': 'private, no-store' };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function failure(status: number, error: string) {
  return Response.json({ error }, { status, headers: noStore });
}

export async function POST(request: NextRequest) {
  const authorization = request.headers.get('authorization');
  if (!authorization?.startsWith('Bearer ')) return failure(401, 'ログインし直してください。');

  const fileId = request.nextUrl.searchParams.get('fileId');
  if (!fileId || !uuid.test(fileId)) return failure(400, 'ファイルが指定されていません。');

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return failure(503, 'プレビューを作成できませんでした。');

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });

  try {
    const { data: auth, error: authError } = await supabase.auth.getUser(authorization.slice(7));
    if (authError || !auth.user) return failure(401, 'ログインし直してください。');

    const { data: file, error: fileError } = await supabase.from('project_files')
      .select('file_name,storage_path,file_size').eq('id', fileId).eq('file_type', 'reference').maybeSingle();
    if (fileError || !file) return failure(404, '資料が見つからないか、閲覧権限がありません。');
    if (!/\.pptx$/i.test(file.file_name)) return failure(415, 'PPTX形式の資料を選択してください。');
    if (file.file_size > maxSourceBytes) return failure(413, '50MB以下のPPTXをプレビューできます。');

    const { data: source, error: storageError } = await supabase.storage.from('project-files').download(file.storage_path);
    if (storageError || !source) return failure(404, '資料ファイルを取得できませんでした。');
    if (source.size > maxSourceBytes) return failure(413, '50MB以下のPPTXをプレビューできます。');

    const sandbox = await Sandbox.create({ persistent: false, timeout: 240_000, resources: { vcpus: 1 } });
    try {
      const update = await sandbox.runCommand({ cmd: 'apt-get', args: ['update', '-qq'], sudo: true });
      if (update.exitCode !== 0) throw new Error('Package index unavailable');
      const install = await sandbox.runCommand({
        cmd: 'apt-get',
        args: ['install', '-qq', '-y', '--no-install-recommends', 'libreoffice-impress', 'fonts-noto-cjk', 'fonts-liberation'],
        env: { DEBIAN_FRONTEND: 'noninteractive' },
        sudo: true,
      });
      if (install.exitCode !== 0) throw new Error('Preview converter unavailable');

      // The document is only copied into the sandbox after outbound access is disabled.
      await sandbox.updateNetworkPolicy('deny-all');
      await sandbox.writeFiles([{ path: 'source.pptx', content: Buffer.from(await source.arrayBuffer()) }]);
      // File methods resolve relative paths against the session's reported working directory.
      // Managed images can use a different directory than older runtimes.
      const workspace = sandbox.cwd;
      const converted = await sandbox.runCommand({
        cmd: 'libreoffice',
        cwd: workspace,
        args: [
          '-env:UserInstallation=file:///tmp/csworks-lo', '--headless', '--convert-to', 'pdf:impress_pdf_Export',
          '--outdir', workspace, workspace + '/source.pptx',
        ],
      });
      if (converted.exitCode !== 0) {
        console.error('LibreOffice PPTX conversion exited', converted.exitCode);
        return failure(422, 'このPPTXをプレビューできませんでした。元のPPTXをダウンロードできます。');
      }
      const pdf = await sandbox.readFileToBuffer({ path: workspace + '/source.pdf' });
      if (!pdf || pdf.subarray(0, 5).toString() !== '%PDF-') return failure(422, 'このPPTXをプレビューできませんでした。');
      if (pdf.length > maxPdfBytes) return failure(413, 'プレビューが大きすぎます。元のPPTXをダウンロードしてください。');

      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let offset = 0; offset < pdf.length; offset += 64 * 1024) {
            controller.enqueue(pdf.subarray(offset, offset + 64 * 1024));
          }
          controller.close();
        },
      });
      return new Response(body, { headers: { ...noStore, 'Content-Type': 'application/pdf', 'X-Content-Type-Options': 'nosniff' } });
    } finally {
      await sandbox.stop().catch(() => console.error('Could not stop PPTX preview sandbox'));
    }
  } catch (error) {
    console.error('PPTX preview generation failed', error instanceof Error ? error.name : 'unknown');
    return failure(503, 'プレビューを作成できませんでした。元のPPTXをダウンロードできます。');
  }
}
