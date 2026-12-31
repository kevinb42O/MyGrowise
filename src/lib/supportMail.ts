import { createHash, randomBytes } from 'node:crypto';
import nodemailer from 'nodemailer';
import { getSupabaseAdmin } from './supabase/server';
import { renderMessage } from './emailTemplate';
import { saveCopy } from './mailbox/saveCopy';

type Row = Record<string, any>;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
export const supportMailReady = () => Boolean(import.meta.env.SUPPORT_SMTP_VERIFIED === 'true' && import.meta.env.SUPPORT_SMTP_USER?.trim() && import.meta.env.SUPPORT_SMTP_PASSWORD?.trim() && import.meta.env.SUPPORT_FROM_EMAIL?.trim());
export const supportTokenHash = digest;
const siteOrigin = () => (import.meta.env.PUBLIC_SITE_URL || (import.meta.env.PROD ? 'https://www.mygrowise.be' : 'http://localhost:4321')).replace(/\/$/, '');

export const rateLimitSupport = async (kind: string, value: string, limit: number, seconds: number) => {
  const { data, error } = await getSupabaseAdmin().rpc('support_rate_limit', { p_key_hash: digest(`${kind}:${value}`), p_limit: limit, p_window_seconds: seconds });
  if (error) throw new Error('rate_limit_unavailable');
  return data === true;
};

const makeGuestLink = async (conversationId: string) => {
  const token = randomBytes(32).toString('base64url');
  const { error } = await getSupabaseAdmin().from('support_guest_tokens').insert({
    conversation_id: conversationId, token_hash: digest(token), expires_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  });
  if (error) throw new Error('token_create_failed');
  return `${siteOrigin()}/berichten/toegang?token=${encodeURIComponent(token)}`;
};

const sendEmail = async (to: string, subject: string, text: string, html: string) => {
  if (!supportMailReady()) throw new Error('mail_not_configured');
  const transport = nodemailer.createTransport({
    host: 'smtp.mail.webnode.com', port: 465, secure: true,
    auth: { user: import.meta.env.SUPPORT_SMTP_USER, pass: import.meta.env.SUPPORT_SMTP_PASSWORD },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 10_000,
  });
  try { await transport.sendMail({ from: `MyGrowise <${import.meta.env.SUPPORT_FROM_EMAIL}>`, to, replyTo: 'info@mygrowise.be', subject, text, html }); }
  finally { transport.close(); }
};

export const queueGuestAccessEmail = async (conversationId: string) => {
  const { error } = await getSupabaseAdmin().from('support_mail_jobs').insert({ conversation_id: conversationId, kind: 'access' });
  if (error) throw new Error('mail_queue_failed');
};

export const pendingSupportMailCount = async () => {
  const { count, error } = await getSupabaseAdmin().from('support_mail_jobs').select('id', { count: 'exact', head: true }).neq('status', 'sent');
  if (error) throw new Error('mail_queue_unavailable');
  return count || 0;
};

export const deliverSupportMail = async (limit = 10) => {
  if (!supportMailReady()) return { sent: 0, failed: 0 };
  const client = getSupabaseAdmin();
  const { data: jobs, error } = await client.rpc('claim_support_mail_jobs', { p_limit: limit });
  if (error) throw new Error('mail_claim_failed');
  let sent = 0; let failed = 0;
  for (const job of (jobs || []) as Row[]) {
    try {
      const { data: conversation, error: conversationError } = await client.from('support_conversations')
        .select('id,customer_user_id,guest_email,guest_name,public_reference').eq('id', job.conversation_id).single();
      if (conversationError || !conversation) throw new Error('conversation_missing');
      let recipient = String(conversation.guest_email || '');
      let recipientName = String(conversation.guest_name || '');
      if (!recipient && conversation.customer_user_id) {
        const { data, error: userError } = await client.auth.admin.getUserById(String(conversation.customer_user_id));
        if (userError || !data.user?.email) throw new Error('recipient_missing');
        recipient = data.user.email;
        recipientName = String(data.user.user_metadata?.full_name || data.user.user_metadata?.name || '').trim();
      }
      const link = conversation.guest_email
        ? await makeGuestLink(String(conversation.id))
        : `${siteOrigin()}/account/ondersteuning?conversation=${encodeURIComponent(String(conversation.id))}`;
      const reply = job.kind === 'reply';
      const access = job.kind === 'access';
      const title = reply ? 'We hebben je vraag beantwoord' : access ? 'Hier is je link naar het gesprek' : 'Bedankt voor je bericht';
      const mail = renderMessage(`${title} — MyGrowise`, {
        title, preheader: reply ? 'Je kan ons antwoord lezen in je gesprek.' : 'Hier vind je je gesprek terug.',
        paragraphs: [reply ? 'Je kan ons antwoord in je gesprek lezen. Zit je nog met een vraag? Schrijf ons daar gerust terug.'
          : access ? 'Met deze link kan je je berichten teruglezen en verder praten waar je gebleven was.'
          : 'Je vraag is goed bij ons aangekomen. Wil je nog iets toevoegen? Dat kan in hetzelfde gesprek. Daar vind je straks ook ons antwoord.'],
        details: conversation.public_reference ? [['Referentie',String(conversation.public_reference)]] : undefined,
        action: {label:reply?'Lees ons antwoord':'Open mijn gesprek',url:link},
        note: (conversation.guest_email ? 'Je persoonlijke link is 24 uur geldig. Deel hem met niemand. ' : '') +
          'Antwoorden op deze mail komen niet in je gesprek terecht. Reageer daarom in het gesprek zelf.',
      });
      await sendEmail(recipient, mail.subject, mail.text, mail.html);
      const { error: updateError, count } = await client.from('support_mail_jobs').update({
        status:'sent', recipient_email_snapshot:recipient, recipient_name_snapshot:recipientName||null,
        client_name_snapshot:recipientName||null, sent_at:new Date().toISOString(), lease_until:null, last_error:null,
      }, {count:'exact'}).eq('id', job.id);
      if (updateError) throw new Error('mail_status_failed');
      sent++;
      if (count === 1) await saveCopy(client, {queue:'support_mail_jobs', jobId:job.id, mail, privateLink:link});
    } catch (cause) {
      const code = cause instanceof Error ? cause.message.slice(0, 100) : 'unknown';
      const attempts = Number(job.attempts || 1);
      await client.from('support_mail_jobs').update({ status: attempts >= 6 ? 'failed' : 'pending', next_attempt_at: new Date(Date.now() + Math.min(2 ** attempts * 60_000, 6 * 60 * 60_000)).toISOString(), lease_until: null, last_error: code }).eq('id', job.id);
      failed++;
    }
  }
  return { sent, failed };
};
