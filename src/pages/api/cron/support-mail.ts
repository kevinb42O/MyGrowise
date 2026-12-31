import {deliverQueuedMail} from '../../../lib/mailWorker';
import {deliverTransferMail} from '../../../lib/transferDelivery';
import { getSupabaseAdmin } from '../../../lib/supabase/server';
import { removeExpiredReviews } from '../../../lib/reviewRetention';
import type {APIRoute} from 'astro';
export const prerender = false;
export const GET: APIRoute = async ({ request }) => {
  const secret = import.meta.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Geen toegang.', { status: 401 });
  const [mail, cleanup, transfer, copies] = await Promise.allSettled([
    deliverQueuedMail(),
    Promise.resolve().then(() => removeExpiredReviews(getSupabaseAdmin())),
    deliverTransferMail(),
    Promise.resolve().then(() => getSupabaseAdmin().from('mailbox_sent_copies').delete()
      .lt('created_at',new Date(Date.now()-365*86400000).toISOString())),
  ]);
  if (copies.status === 'rejected' || copies.value.error) console.error('mailbox_copy_cleanup_failed');
  if (cleanup.status === 'rejected') console.error('homepage_review_cleanup_failed');
  if (transfer.status === 'rejected') console.error('transfer_mail_processing_interrupted');
  if (mail.status === 'rejected') return new Response('Verzending tijdelijk niet beschikbaar.', { status: 503 });
  return Response.json({ ...mail.value, reviewCleanup: cleanup.status === 'fulfilled',
    transfer: transfer.status === 'fulfilled' ? transfer.value : {unavailable:true} }, {
    headers: { 'cache-control': 'no-store' },
  });
};
export const ALL: APIRoute = () => new Response('Methode niet toegestaan.', { status: 405 });
