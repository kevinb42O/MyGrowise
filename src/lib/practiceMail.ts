import type { UserSession } from './adminAuth';
import { getSupabaseAdmin } from './supabase/server';
import { sendWebsiteEmail, websiteMailReady, type WebsiteMailAttachment } from './commerce/websiteMail';

export type PracticeMailStatus = { status: 'sending' | 'sent' | 'failed' | 'unknown'; at: string };
type PracticeMail = {
  user: UserSession;
  targetId: string;
  requestKey: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  attachments?: WebsiteMailAttachment[];
} & ({ kind: 'record' } | { kind: 'payment'; bookingRevision: string; bookingStatus: 'completed' | 'no_show' });

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// A single, unformatted mailbox, never an address list or a transport envelope.
const mailbox = /^[^\s\u0000-\u001f\u007f<>@,;:"()\\]+@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i;

export function practiceReplyTo() {
  if (!websiteMailReady()) return null;
  const replyTo = (import.meta.env.PRACTICE_REPLY_TO || import.meta.env.SUPPORT_FROM_EMAIL || 'info@mygrowise.be').trim();
  return mailbox.test(replyTo) && replyTo.length <= 254 ? replyTo : null;
}

export function practiceSender(user: UserSession) {
  const replyTo = practiceReplyTo();
  if (!replyTo || !user.roles.some(role => ['super_admin', 'employee', 'practitioner'].includes(role))) return null;
  const owner = user.roles.includes('super_admin');
  const signature = owner && import.meta.env.PRACTICE_OWNER_SIGNATURE?.trim().replace(/\\n/g, '\n')
    || (owner && /^Virginie\b/i.test(user.name) ? 'Hartelijke groeten,\nVirginie van MyGrowise' : 'Hartelijke groeten,\nHet MyGrowise-team');
  return { signature, replyTo };
}

export function statusOf(row: {status: PracticeMailStatus['status']; changed_at: string}): PracticeMailStatus {
  // A stopped process may never write the SMTP outcome. Never retry these automatically.
  const interrupted = row.status === 'sending' && Date.parse(row.changed_at) < Date.now() - 120_000;
  return { status: interrupted ? 'unknown' : row.status, at: row.changed_at };
}

// Call only after the parent page has checked access to this dossier or appointment.
export async function getPracticeMailStatus(kind: PracticeMail['kind'], targetId: string): Promise<PracticeMailStatus | null> {
  const {data, error} = await getSupabaseAdmin().from('practice_mail_receipts')
    .select('status,changed_at').eq('kind',kind).eq('target_id',targetId)
    .order('sequence_no',{ascending:false}).limit(1).maybeSingle();
  if (error) throw new Error('mail_history_unavailable');
  return data ? statusOf(data) : null;
}

export function definitiveFailure(error: unknown) {
  const e = error as {code?: string; responseCode?: number; errno?: string};
  return (e?.responseCode && e.responseCode >= 400 && e.responseCode < 600)
    || ['EAUTH', 'EENVELOPE', 'EDNS', 'ECONNREFUSED', 'ETLS'].includes(e?.code || '')
    || e?.errno === 'ECONNREFUSED';
}

export async function deliverPracticeMail(mail: PracticeMail): Promise<PracticeMailStatus> {
  const sender = practiceSender(mail.user);
  if (!sender || !uuid.test(mail.targetId) || !uuid.test(mail.requestKey)
    || !mailbox.test(mail.to) || mail.to.length > 254 || !mail.subject.trim() || /[\r\n\0]/.test(mail.subject)
    || (mail.kind === 'payment' && !mail.user.roles.includes('super_admin'))) {
    throw new Error('mail_unavailable');
  }
  const db = getSupabaseAdmin();
  const {data: receipt, error} = await db.rpc('claim_practice_mail', {
    p_kind: mail.kind, p_target: mail.targetId, p_actor: mail.user.sub, p_request: mail.requestKey,
    p_recipient: mail.to, p_revision: mail.kind === 'payment' ? mail.bookingRevision : null,
    p_outcome: mail.kind === 'payment' ? mail.bookingStatus : null,
  });
  if (error || !receipt?.id) throw new Error('mail_claim_failed');
  if (receipt.claimed !== true) return statusOf(receipt);

  let status: PracticeMailStatus['status'];
  try {
    await sendWebsiteEmail(mail.to, mail.subject, mail.text, sender.replyTo,
      `<practice-${receipt.id}@mygrowise.be>`, mail.html, mail.attachments || [], 587);
    status = 'sent';
  } catch (error) {
    status = definitiveFailure(error) ? 'failed' : 'unknown';
  }
  const at = new Date().toISOString();
  try {
    const saved = await db.from('practice_mail_receipts').update({status,changed_at:at})
      .eq('id',receipt.id).eq('status','sending').select('id').single();
    if (!saved.error && saved.data) return {status,at};
  } catch { /* SMTP may have succeeded even if storage failed. */ }
  return {status:'unknown',at};
}
