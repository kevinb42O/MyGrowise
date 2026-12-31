import { sendWebsiteEmail, websiteMailReady } from './commerce/websiteMail';
import { getSupabaseAdmin } from './supabase/server';
import { bookingMailContent, type BookingMailPayload } from './bookingMailContent';
import { definitiveFailure } from './practiceMail';
import { saveCopy } from './mailbox/saveCopy';

type Job = {
  id: string;
  lease_token: string;
  kind: string;
  recipient: string;
  attempts: number;
  payload: BookingMailPayload;
};

async function deliverJob(db: ReturnType<typeof getSupabaseAdmin>, job: Job) {
  // A lost response must never let this worker overwrite a later claim or a completed send.
  const finish = async (values: Record<string, unknown>) => {
    try {
      const { data, error } = await db.from('booking_mail_jobs').update({ ...values, lease_until: null, lease_token: null })
        .eq('id', job.id).eq('status', 'sending').eq('lease_token', job.lease_token).select('id').maybeSingle();
      return Boolean(data && !error);
    } catch {
      return false;
    }
  };

  let attempted = false;
  try {
    // Re-check the recipient and current booking after claiming, immediately before SMTP.
    const { data, error } = await db.from('booking_mail_jobs').select('booking_mail_disposition')
      .eq('id', job.id).eq('status', 'sending').eq('lease_token', job.lease_token).maybeSingle();
    if (error) throw new Error('mail_check_failed');
    if (!data) return 'lost';
    const disposition = data.booking_mail_disposition;
    if (disposition === 'obsolete') {
      await finish({ status: 'superseded' });
      return 'superseded';
    }
    if (disposition === 'recipient_changed' || disposition === 'unconfirmed') {
      await finish({ status: 'failed', last_error: disposition === 'recipient_changed' ? 'recipient_changed' : 'lease_expired' });
      return 'failed';
    }
    if (disposition !== 'ready') throw new Error('mail_not_ready');

    const mail = bookingMailContent(job.kind, job.payload, import.meta.env.PUBLIC_SITE_URL);
    attempted = true;
    await sendWebsiteEmail(job.recipient, mail.subject, mail.text, import.meta.env.SUPPORT_FROM_EMAIL,
      `<booking-${job.id}@mygrowise.be>`, mail.html);
    if (await finish({ status: 'sent', sent_at: new Date().toISOString(), last_error: null })) {
      await saveCopy(db, {queue:'booking_mail_jobs', jobId:job.id, mail});
      return 'sent';
    }
  } catch (error) {
    if (!attempted || definitiveFailure(error)) {
      await finish({
        status: job.attempts >= 6 ? 'failed' : 'pending',
        next_attempt_at: new Date(Date.now() + Math.min(2 ** job.attempts * 60000, 21600000)).toISOString(),
        last_error: 'delivery_failed',
      });
      return 'failed';
    }
  }

  // The provider may already have the message. If storage remains unavailable, the claim
  // function also quarantines the expired lease instead of delivering the message again.
  await finish({ status: 'failed', last_error: 'lease_expired' });
  return 'failed';
}

export async function deliverBookingMail(limit = 20, bookingId?: string) {
  if (!websiteMailReady()) return { sent: 0, failed: 0, configured: false };
  const db = getSupabaseAdmin();
  const maximum = Math.min(100, Math.max(1, Math.floor(limit)));
  const deadline = Date.now() + 45_000;
  let sent = 0, failed = 0, processed = 0;
  while (processed < maximum && Date.now() < deadline) {
    const { data: jobs, error } = await db.rpc('claim_booking_mail', {
      p_limit: Math.min(4, maximum - processed), p_booking: bookingId || null,
    });
    if (error) throw new Error('mail_claim_failed');
    if (!jobs?.length) break;
    processed += jobs.length;
    const results = await Promise.all(jobs.map((job: Job) => deliverJob(db, job)));
    sent += results.filter(result => result === 'sent').length;
    failed += results.filter(result => result === 'failed').length;
  }
  return { sent, failed, configured: true, processed, limited: processed >= maximum || Date.now() >= deadline };
}

export async function attemptAgendaBookingMail(bookingId: string, retryJobId?: string) {
  try {
    await deliverBookingMail(1, bookingId);
  } catch {
    // Read the durable status even if the worker could not finish.
  }
  try {
    const query = getSupabaseAdmin().from('booking_mail_jobs').select('status,last_error,sent_at')
      .eq('booking_id', bookingId);
    // The trigger can create a confirmation and its future reminder in the same transaction.
    if (retryJobId) query.eq('id', retryJobId);
    else query.neq('kind', 'reminder');
    const { data, error } = await query.order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error || !data || data.last_error === 'lease_expired' ||
        data.status === 'superseded' || (data.status === 'sent' && !data.sent_at)) return 'unknown';
    return data.status;
  } catch {
    return 'unknown';
  }
}
