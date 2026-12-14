import type { APIRoute } from 'astro';
import { hasPermission, isTrustedFormOrigin } from '../../../lib/adminAuth';
import { adminPage } from '../../../lib/adminPagination';
import { acceptedConsentVersions, moderationChange, reviewStates, type ReviewState } from '../../../lib/reviews';
import { getSupabaseAdmin } from '../../../lib/supabase/server';

export const POST: APIRoute = async ({ request, locals, redirect }) => {
  if (!hasPermission(locals.adminUser, 'reviews.manage') || !isTrustedFormOrigin(request)) {
    return new Response('Geen toegang.', { status: 403 });
  }
  const form = await request.formData();
  const id = String(form.get('id'));
  const status = String(form.get('status')) as ReviewState;
  const changedAt = String(form.get('changed_at'));
  const action = String(form.get('action'));
  if (!Object.hasOwn(reviewStates, status) || !/^[0-9a-f-]{36}$/.test(id) || !Number.isFinite(Date.parse(changedAt))) {
    return new Response('Ongeldige review.', { status: 400 });
  }
  const back = (result: string) => redirect(
    '/admin/reviews?status=' + status + '&pagina=' + adminPage(form.get('pagina')) + '&result=' + result, 303);
  const change = moderationChange(status, action, String(form.get('reason')), new Date().toISOString());
  if (!change && action !== 'delete') return back('invalid');
  try {
    const reviews = getSupabaseAdmin().from('homepage_reviews');
    const mutation = change ? reviews.update(change) : reviews.delete();
    // Never overwrite another moderator's decision or restore a withdrawn review.
    const target = mutation.eq('id', id).eq('status', status).eq('changed_at', changedAt);
    if (action === 'publish') target.in('consent_version', acceptedConsentVersions);
    const { error, data } = await target.select('id').maybeSingle();
    return back(error ? 'failed' : data ? action : 'changed');
  } catch {
    return back('failed');
  }
};
