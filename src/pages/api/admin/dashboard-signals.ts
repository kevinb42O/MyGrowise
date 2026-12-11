import type { APIRoute } from 'astro';
import { getUnreadNotifications } from '../../../lib/internalMessaging';
import { getAdminAttention } from '../../../lib/adminAttention';
import { hasPermission } from '../../../lib/adminAuth';
import { getSupabaseAdmin } from '../../../lib/supabase/server';

export const prerender = false;

async function unreadUpdates(actor: string) {
  const { data, error } = await getSupabaseAdmin().rpc('list_platform_updates', {
    p_actor: actor,
    p_filter: 'all',
    p_query: '',
    p_offset: 0,
    p_unread: true,
    p_audience: 'all',
  });
  if (error) throw error;
  return { total: data?.[0]?.total_count || 0, items: data?.length ? [{ title: data[0].title }] : [] };
}

export const GET: APIRoute = async ({ locals }) => {
  const headers = { 'Cache-Control': 'private, no-store' };
  const user = locals.adminUser;
  if (!user || !hasPermission(user, 'dashboard.read') || !hasPermission(user, 'internal_messages.read')) {
    return new Response(null, { status: 403, headers });
  }
  const checkedAt = new Date().toISOString();
  const [notifications, attention, updates] = await Promise.all([
    getUnreadNotifications(user.sub, hasPermission(user, 'support.read'), checkedAt)
      .then((result) => ({ ...result, checkedAt }))
      .catch(() => null),
    getAdminAttention(user, 'admin', locals.requestId).catch(() => null),
    hasPermission(user, 'updates.read') ? unreadUpdates(user.sub).catch(() => null) : null,
  ]);
  return Response.json({ notifications, attention, updates }, { headers });
};
