import {deliverQueuedMail} from '../../../lib/mailWorker';
import { getSupabaseAdmin } from '../../../lib/supabase/server';
import { removeExpiredReviews } from '../../../lib/reviewRetention';
import type {APIRoute} from 'astro';
export const prerender = false;
export const GET: APIRoute = async ({ request }) => {
  const secret = import.meta.env.CRON_SECRET?.trim();
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return new Response('Geen toegang.', { status: 401 });
  const [mail, cleanup] = await Promise.allSettled([
    deliverQueuedMail(),
    Promise.resolve().then(() => removeExpiredReviews(getSupabaseAdmin())),
  ]);
  if (cleanup.status === 'rejected') console.error('homepage_review_cleanup_failed');
  if (mail.status === 'rejected') return new Response('Verzending tijdelijk niet beschikbaar.', { status: 503 });
  return Response.json({ ...mail.value, reviewCleanup: cleanup.status === 'fulfilled' }, {
    headers: { 'cache-control': 'no-store' },
  });
};
export const ALL: APIRoute = () => new Response('Methode niet toegestaan.', { status: 405 });
