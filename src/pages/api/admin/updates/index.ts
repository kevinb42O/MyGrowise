import type { APIRoute } from 'astro';
import { hasPermission, isTrustedFormOrigin } from '../../../../lib/adminAuth';
import { deliverUpdateFeedbackMail } from '../../../../lib/updateFeedbackMail';
import { getSupabaseAdmin } from '../../../../lib/supabase/server';
export const prerender = false;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
const uuid = (v: unknown) =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const pageOf = (value: string | null) =>
  Math.min(10000, Math.max(1, Number.parseInt(value || '1', 10) || 1));
export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.adminUser;
  if (!hasPermission(user, 'updates.read')) return json({ error: 'Geen toegang.' }, 403);
  try {
    const db = getSupabaseAdmin(),
      slug = url.searchParams.get('slug');
    if (slug) {
      const { data: item, error } = await db
        .from('platform_updates')
        .select('*')
        .eq('slug', slug)
        .eq('published', true)
        .maybeSingle();
      if (error) throw error;
      if (!item || !item.published)
        return json({ error: 'Deze update is niet gevonden.' }, 404);
      const eventPage = pageOf(url.searchParams.get('events')),
        commentPage = pageOf(url.searchParams.get('comments'));
      const [events, comments] = await Promise.all([
        db
          .from('platform_update_events')
          .select('*', { count: 'exact' })
          .eq('update_id', item.id)
          .order('position')
          .order('id')
          .range((eventPage - 1) * 20, eventPage * 20 - 1),
        db
          .from('platform_update_comments')
          .select('*,event:platform_update_events!event_id(id,title,position)', { count: 'exact' })
          .eq('update_id', item.id)
          .order('created_at')
          .order('id')
          .range((commentPage - 1) * 20, commentPage * 20 - 1),
      ]);
      if (events.error || comments.error) throw events.error || comments.error;
      return json({
        item,
        events: events.data,
        comments: comments.data,
        eventCount: events.count,
        commentCount: comments.count,
      });
    }
    const page = pageOf(url.searchParams.get('page')),
      filter = url.searchParams.get('filter') || 'all',
      q = (url.searchParams.get('q') || '').slice(0, 120);
    if (filter === 'drafts')
      return json({ error: 'Geen toegang.' }, 403);
    const result = await db.rpc('list_platform_updates', {
      p_actor: user!.sub,
      p_filter: filter,
      p_query: q,
      p_offset: (page - 1) * 12,
      p_unread: url.searchParams.get('unread') === '1',
      p_audience: ['website', 'dashboard'].includes(url.searchParams.get('audience') || '')
        ? url.searchParams.get('audience')
        : 'all',
    });
    if (result.error) throw result.error;
    return json({ items: result.data || [], total: result.data?.[0]?.total_count || 0, page });
  } catch {
    return json({ error: 'De updates konden niet worden geladen. Probeer het opnieuw.' }, 503);
  }
};
export const POST: APIRoute = async ({ locals, request }) => {
  const user = locals.adminUser;
  if (!hasPermission(user, 'updates.feedback')) return json({ error: 'Geen toegang.' }, 403);
  if (!isTrustedFormOrigin(request)) return json({ error: 'Ongeldige aanvraag.' }, 403);
  if (Number(request.headers.get('content-length')) > 24000)
    return json({ error: 'De tekst is te lang.' }, 413);
  let payload: any;
  try {
    const raw = await request.text();
    if (raw.length > 24000) return json({ error: 'De tekst is te lang.' }, 413);
    payload = JSON.parse(raw);
  } catch {
    return json({ error: 'Ongeldige aanvraag.' }, 400);
  }
  const { action, id, data } = payload || {};
  if (action !== 'comment' && action !== 'read') return json({ error: 'Geen toegang.' }, 403);
  if (!uuid(id) || !data || typeof data !== 'object' || Array.isArray(data))
    return json({ error: 'Ongeldige aanvraag.' }, 400);
  const valid = action === 'read'
    ? Number.isSafeInteger(data.revision) && data.revision > 0
    : typeof data.body === 'string' && data.body.trim().length > 0 && data.body.length <= 4000 &&
      uuid(data.token) && (!data.reply_to || uuid(data.reply_to)) && !data.event_id;
  if (!valid) return json({ error: 'Controleer de velden en de lengte van je tekst.' }, 400);
  try {
    const db = getSupabaseAdmin();
    const { data: published, error: lookupError } = await db.from('platform_updates')
      .select('id').eq('id', id).eq('published', true).maybeSingle();
    if (lookupError) throw lookupError;
    if (!published) return json({ error: 'Deze update is niet gevonden.' }, 404);
    const { data: result, error } = await db.rpc('mutate_platform_update', {
      p_actor: user!.sub,
      p_name: user!.name,
      p_action: action,
      p_id: id,
      p_data: data,
    });
    if (error) throw error;
    let notification: string | undefined;
    if (action === 'comment') {
      try {
        const delivery = await deliverUpdateFeedbackMail(1, data.token);
        notification = delivery.sent
          ? 'sent'
          : delivery.failed || !delivery.configured
            ? 'pending'
            : undefined;
      } catch {
        notification = 'pending';
      }
    }
    return json({ id: result, notification });
  } catch {
    return json({ error: 'Opslaan is niet gelukt. Je tekst blijft staan; probeer opnieuw.' }, 503);
  }
};
export const ALL: APIRoute = () => json({ error: 'Methode niet toegestaan.' }, 405);
