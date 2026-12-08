import { loadReviewEmailAttachments } from '@/lib/cs-works/review-email-attachments-server';
import { emailDb, emailEnabled, emailMembers, replyAddress } from '@/lib/cs-works/project-email-server';
import { uuid } from '@/lib/cs-works/invitations-server';
import { issueProjectFileShares } from '@/lib/cs-works/file-share-server';
import { illustrationsEnabled } from '../../../../lib/cs-works/illustrations';
import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { sendCsWorksEmail, type CsWorksMailPayload } from '@/lib/email';

export const runtime = 'nodejs';

type NotifyBody = {
  type: CsWorksMailPayload['type'];
  projectId: string;
  message?: string;
  illustrationOperationId?: string;
  fileId?: string;
  includeExternalShare?: boolean;
  includeReviewAttachments?: boolean;
  messageId?: string;
  notifyParticipants?: boolean;
};

const allowedTypes: CsWorksMailPayload['type'][] = [
  'quote_requested',
  'quote_presented',
  'review_requested',
  'review_file_uploaded',
  'ordered',
  'revision_requested',
  'approved',
  'delivered',
  'material_uploaded',
  'customer_message',
  'admin_message',
  'invoice_requested',
  'invoice_issued',
  'payment_completed',
  'project_declined',
];

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as NotifyBody;

    if (!body.projectId || !allowedTypes.includes(body.type)) {
      return NextResponse.json(
        { ok: false, error: 'Invalid request' },
        { status: 400 }
      );
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { ok: false, error: 'Supabase environment variables are missing' },
        { status: 500 }
      );
    }

    const authHeader = request.headers.get('authorization');

    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: {
        headers: {
          Authorization: authHeader,
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(authHeader.slice(7));

    if (userError || !user) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('role,contact_name')
      .eq('id', user.id)
      .single();

    const isAdmin = callerProfile?.role === 'admin';

    // 管理者だけが送れる通知
    if (
      (
        body.type === 'quote_presented' ||
        body.type === 'review_requested' ||
        body.type === 'review_file_uploaded' ||
        body.type === 'delivered' ||
        body.type === 'admin_message' ||
        body.type === 'invoice_issued' ||
        body.type === 'payment_completed'
      ) &&
      !isAdmin
    ) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select(`
        id,
        project_code,
        user_id,
        title,
        status,
        quoted_amount,
        coupon_zero_delivery,
        confirmed_deadline
      `)
      .eq('id', body.projectId)
      .single();

    if (projectError || !project) {
      return NextResponse.json(
        { ok: false, error: 'Project not found' },
        { status: 404 }
      );
    }

    // 顧客通知は本人の案件だけ許可
    if (
      (
        body.type === 'quote_requested' ||
        body.type === 'ordered' ||
        body.type === 'revision_requested' ||
        body.type === 'approved' ||
        body.type === 'material_uploaded' ||
        body.type === 'customer_message' ||
        body.type === 'invoice_requested' ||
        body.type === 'project_declined'
      ) &&
      project.user_id !== user.id
    ) {
      return NextResponse.json(
        { ok: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    let verifiedIllustrationOperation = false;
    let reviewSelection: { illustrationIds: string[]; createdAt: string } | undefined;
    let notificationMessage = body.message;
    if (body.illustrationOperationId) {
      if (!illustrationsEnabled || !/^[0-9a-f-]{36}$/i.test(body.illustrationOperationId)) {
        return NextResponse.json({ ok: false, error: 'Invalid operation' }, { status: 400 });
      }
      const { data: operation, error: operationError } = await supabase.from('project_illustration_operations').select('project_id,actor_id,notification_type,message_id,payload,created_at').eq('id', body.illustrationOperationId).single();
      if (operationError || !operation || operation.project_id !== project.id || operation.actor_id !== user.id || operation.notification_type !== body.type) {
        return NextResponse.json({ ok: false, error: 'Operation does not match' }, { status: 403 });
      }
      const { data: reviewMessage, error: messageError } = await supabase.from('project_messages').select('message').eq('id', operation.message_id).eq('project_id', project.id).single();
      if (messageError || !reviewMessage) return NextResponse.json({ ok: false, error: 'Operation message not found' }, { status: 409 });
      notificationMessage = reviewMessage.message;
      if (body.type === 'review_requested' && Array.isArray(operation.payload) && operation.payload.length) {
        reviewSelection = { illustrationIds: operation.payload, createdAt: operation.created_at };
      }
      verifiedIllustrationOperation = true;
    }

    // 通知種別と現在ステータスを照合
    const validStatus = verifiedIllustrationOperation ||
      (body.type === 'quote_requested' && project.status === 'quote_requested') ||
      (body.type === 'quote_presented' && project.status === 'quote_presented') ||
      (body.type === 'review_requested' && project.status === 'customer_review') ||
      (body.type === 'review_file_uploaded' && ['in_production', 'revision'].includes(project.status)) ||
      (body.type === 'ordered' && project.status === 'ordered') ||
      (body.type === 'revision_requested' && project.status === 'revision') ||
      (body.type === 'approved' && project.status === 'approved') ||
      (body.type === 'delivered' && (project.status === 'delivered' || (project.status === 'completed' && project.coupon_zero_delivery))) ||
      (body.type === 'invoice_requested' && project.status === 'invoice_requested') ||
      (body.type === 'invoice_issued' && project.status === 'invoiced') ||
      (body.type === 'payment_completed' && project.status === 'completed') ||
      (body.type === 'project_declined' && project.status === 'cancelled') ||
      (
        (body.type === 'customer_message' || body.type === 'admin_message') &&
        !['cancelled'].includes(project.status)
      ) ||
      (
        body.type === 'material_uploaded' &&
        ['ordered', 'in_production', 'customer_review', 'revision', 'approved'].includes(
          project.status
        )
      );

    if (!validStatus) {
      return NextResponse.json(
        { ok: false, error: 'Project status does not match notification type' },
        { status: 409 }
      );
    }

    let reviewFiles: CsWorksMailPayload['reviewFiles'];
    if (body.type === 'review_file_uploaded') {
      if (typeof body.fileId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.fileId)) {
        return NextResponse.json({ ok: false, error: 'Invalid file ID' }, { status: 400 });
      }
      const { data: file, error: fileError } = await supabase.from('project_files')
        .select('id,file_name,mime_type').eq('project_id', project.id).eq('id', body.fileId)
        .eq('uploaded_by', user.id).in('file_type', ['review', 'revision']).maybeSingle();
      if (fileError || !file) return NextResponse.json({ ok: false, error: 'Review file not found' }, { status: 404 });
      reviewFiles = [file];
    } else if (reviewSelection) {
      // The start-review RPC creates the batches and operation in one transaction,
      // so their database-generated now() timestamps match even after a later revision.
      const { data: batches, error: batchError } = await supabase.from('project_review_batches')
        .select('id').eq('project_id', project.id).eq('created_by', user.id)
        .eq('created_at', reviewSelection.createdAt).in('illustration_id', reviewSelection.illustrationIds);
      if (batchError) throw batchError;

      const batchIds = (batches ?? []).map(batch => batch.id);
      if (batchIds.length) {
        const { data: targets, error: targetError } = await supabase.from('project_review_batch_files')
          .select('file_id').in('batch_id', batchIds);
        if (targetError) throw targetError;

        const fileIds = [...new Set((targets ?? []).map(target => target.file_id))];
        if (fileIds.length) {
          const { data: files, error: fileError } = await supabase.from('project_files')
            .select('id,file_name,mime_type').eq('project_id', project.id)
            .in('id', fileIds).in('file_type', ['review', 'revision']).order('file_name');
          if (fileError) throw fileError;
          reviewFiles = files ?? [];
        }
      }
    }

    let attachments: CsWorksMailPayload['attachments'];
    if (body.includeReviewAttachments === true) {
      if (!isAdmin || !['review_file_uploaded', 'review_requested'].includes(body.type)) {
        return NextResponse.json({ ok: false, error: '添付できるのは管理者の確認用通知のみです。' }, { status: 403 });
      }
      const { data: settings, error: settingsError } = await supabase.from('projects')
        .select('review_email_attachments_allowed').eq('id', project.id).single();
      if (settingsError) throw settingsError;
      if (!settings.review_email_attachments_allowed) {
        return NextResponse.json({ ok: false, error: 'この案件では確認用データのメール添付が許可されていません。' }, { status: 403 });
      }
      attachments = await loadReviewEmailAttachments(supabase, project.id, reviewFiles?.map(file => file.id) ?? []);
      if (!attachments) {
        return NextResponse.json({ ok: false, error: 'メール添付はPDF・JPEG・PNGを最大4件、合計8MBまでです。' }, { status: 422 });
      }
    }

    const { data: customerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('contact_name, email')
      .eq('id', project.user_id)
      .single();

    if (profileError || !customerProfile) {
      return NextResponse.json(
        { ok: false, error: 'Customer profile not found' },
        { status: 404 }
      );
    }

    let externalSharePaths: Record<string, string> | undefined;
    let shareIds: string[] = [];
    let shareAdmin: SupabaseClient | undefined;
    if (body.includeExternalShare === true) {
      if (!isAdmin || !['review_file_uploaded', 'review_requested'].includes(body.type)) {
        return NextResponse.json({ ok: false, error: 'External sharing is unavailable for this notification' }, { status: 403 });
      }
      if (!reviewFiles?.length || !customerProfile.email) {
        return NextResponse.json({ ok: false, error: 'No files or recipient available for sharing' }, { status: 409 });
      }
      const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!secret) throw new Error('Missing file share configuration');
      shareAdmin = createClient(supabaseUrl, secret, { auth: { persistSession: false, autoRefreshToken: false } });
      const shares = await issueProjectFileShares(shareAdmin, project.id, user.id, reviewFiles.map(file => file.id));
      shareIds = shares.map(share => share.id);
      externalSharePaths = Object.fromEntries(shares.map(share => [share.fileId, share.path]));
    }

    let server: ReturnType<typeof emailDb> | undefined;
    let emailMode: string | undefined;
    if (emailEnabled() && isAdmin) {
      server = emailDb();
      const { data, error } = await server.from('projects').select('email_mode').eq('id', project.id).single();
      if (error) throw error;
      emailMode = data.email_mode;
    }

    const adminMessage = body.type === 'admin_message' && uuid(body.messageId);
    if (body.type === 'admin_message' && body.messageId && !adminMessage) {
      return NextResponse.json({ ok: false, error: 'Invalid message ID' }, { status: 400 });
    }
    if (adminMessage) {
      const { data, error } = await supabase.from('project_messages').select('message,created_at')
        .eq('project_id', project.id).eq('id', body.messageId).eq('user_id', user.id)
        .eq('sender_type', 'admin').eq('message_type', 'message').maybeSingle();
      if (error) throw error;
      if (!data) return NextResponse.json({ ok: false, error: 'Message not found' }, { status: 404 });
      // Leave a margin inside Resend's 24-hour deduplication window.
      if (Date.now() - Date.parse(data.created_at) >= 23 * 60 * 60 * 1000) {
        return NextResponse.json({ ok: false, error: 'Email retry window expired' }, { status: 409 });
      }
      notificationMessage = data.message;
    }

    const members = server && emailMode && emailMode !== 'off' ? await emailMembers(server, project.id) : [];
    const owner = members.find(member => member.is_owner);
    if (body.notifyParticipants === true && (!adminMessage || !owner || !replyAddress(project.id, owner))) {
      return NextResponse.json({ ok: false, error: 'Participant email is unavailable' }, { status: 409 });
    }
    const payload: CsWorksMailPayload = {
      type: body.type,
      projectCode: project.project_code,
      projectId: project.id,
      projectTitle: project.title ?? undefined,
      customerName: customerProfile.contact_name ?? undefined,
      customerEmail: customerProfile.email ?? undefined,
      quotedAmount: project.quoted_amount,
      couponZeroDelivery: project.coupon_zero_delivery,
      confirmedDeadline: project.confirmed_deadline,
      message: notificationMessage,
      reviewFiles,
      externalSharePaths,
      attachments,
      senderName: callerProfile?.contact_name ?? undefined,
      replyAddress: owner ? replyAddress(project.id, owner) : undefined,
      repliesAcceptImages: emailMode === 'attachments',
      idempotencyKey: adminMessage ? `csworks/${body.messageId}/${project.user_id}` : undefined,
    };

    if (owner && payload.replyAddress) payload.customerEmail = owner.email;
    const guests = adminMessage && body.notifyParticipants === true ? members.filter(member => !member.is_owner) : [];
    const results = await Promise.all([
      sendCsWorksEmail(payload),
      ...guests.map(member => sendCsWorksEmail({
        ...payload,
        customerName: undefined,
        customerEmail: member.email,
        replyAddress: replyAddress(project.id, member),
        projectPageUrl: `https://estimate.create-support.co.jp/mypage/shared-projects?project=${project.id}`,
        idempotencyKey: `csworks/${body.messageId}/${member.id}`,
      })),
    ]);
    const result = { ok: results.every(item => item.ok) };
    if (server && adminMessage && results.some(item => item.ok)) {
      const { error } = await server.from('project_messages').update({ email_source: 'outgoing' })
        .eq('project_id', project.id).eq('id', body.messageId);
      if (error) throw error;
    }

    if (!result.ok) {
      if (shareAdmin) {
        const { error } = await shareAdmin.from('project_file_shares').update({ revoked_at: new Date().toISOString() })
          .eq('project_id', project.id).in('id', shareIds);
        if (error) console.error('Could not revoke unmailed file shares:', error);
      }
      return NextResponse.json(
        { ok: false, error: 'Email send failed' },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('CS Works notification API error:', error);

    return NextResponse.json(
      { ok: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
