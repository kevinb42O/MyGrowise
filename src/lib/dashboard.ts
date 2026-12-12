import { getSupabaseAdmin } from './supabase/server';
import { hasPermission, type UserSession } from './adminAuth';

export const periods = { alles: 'Alle tijd', '30d': 'Laatste 30 dagen', '7d': 'Laatste 7 dagen', jaar: 'Dit jaar' };
export type Period = keyof typeof periods;
export function readPeriod(url: URL): Period {
  const key = url.searchParams.get('periode') || '';
  return Object.hasOwn(periods, key) ? (key as Period) : 'alles';
}

type Revenue = {
  hasSales: boolean;
  unit: 'year' | 'month' | 'day';
  buckets: { date: string; total: number; count: number }[];
};
export async function dashboardRevenue(user: UserSession, period: Period): Promise<Revenue> {
  if (!hasPermission(user, 'dashboard.read') || !hasPermission(user, 'orders.read')) throw Error('forbidden');
  const { data, error } = await getSupabaseAdmin().rpc('dashboard_revenue', { p_period: period });
  if (error || !Array.isArray(data?.buckets)) throw Error('revenue_unavailable');
  return data;
}

async function count(query: PromiseLike<{ count: number | null; error: unknown }>) {
  const result = await query;
  if (result.error || result.count === null) throw Error('count_unavailable');
  return result.count;
}
async function orders() {
  const { data, error } = await getSupabaseAdmin()
    .from('orders')
    .select('id,status,total_cents,currency,created_at')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(4);
  if (error) throw error;
  return data ?? [];
}
export async function dashboardBookings(user: UserSession, range?: { from: string; until: string }) {
  if (!hasPermission(user, 'dashboard.read') || !hasPermission(user, 'bookings.read')) throw Error('forbidden');
  const records = user.roles.includes('super_admin') && hasPermission(user, 'client_records.read');
  const query = getSupabaseAdmin()
    .from('bookings')
    .select(records
      ? 'id,patient_id,client_name,starts_at,ends_at,status,practitioners(name)'
      : 'id,client_name,starts_at,ends_at,status,practitioners(name)')
    .in('status', range ? ['pending', 'confirmed', 'completed'] : ['pending', 'confirmed']);
  if (range) query.gte('starts_at', range.from).lt('starts_at', range.until);
  else query.gt('ends_at', new Date().toISOString());
  const { data, error } = await query.order('starts_at')
    .order('id')
    .limit(range ? 51 : records ? 12 : 4);
  if (error) throw error;
  return data ?? [];
}

// Start each authorized read immediately. A failed or slow source only affects its own panel.
export function dashboardPanels(user: UserSession, period: Period) {
  if (!hasPermission(user, 'dashboard.read')) throw Error('forbidden');
  const db = getSupabaseAdmin();
  const exact = { count: 'exact', head: true } as const;
  const reads = {
    revenue: hasPermission(user, 'orders.read') && dashboardRevenue(user, period),
    orders: hasPermission(user, 'orders.read') && orders(),
    bookings: hasPermission(user, 'bookings.read') && dashboardBookings(user),
    pending:
      hasPermission(user, 'bookings.read') && count(db.from('bookings').select('id', exact).eq('status', 'pending')),
    analytics:
      hasPermission(user, 'analytics.read') &&
      count(
        db
          .from('analytics_events')
          .select('id', exact)
          .eq('consented', true)
          .eq('environment', 'production')
          .eq('event_name', 'page_view')
          .not('path', 'like', '/account%')
          .not('path', 'like', '/admin%')
          .not('path', 'like', '/praktijk%')
          .not('path', 'like', '/api%')
          .gte('occurred_at', new Date(Date.now() - 30 * 86400000).toISOString()),
      ),
    products:
      hasPermission(user, 'operations.manage') &&
      hasPermission(user, 'products.read') &&
      count(db.from('products').select('id', exact).eq('status', 'published')),
    tasks:
      hasPermission(user, 'operations.manage') &&
      count(db.from('admin_work_items').select('id', exact).in('status', ['open', 'in_progress', 'blocked'])),
  };
  type Key = keyof typeof reads;
  type Panel = { [K in Key]: { key: K; value: Awaited<Exclude<(typeof reads)[K], false>> | null } }[Key];
  const jobs = new Map<Key, Promise<Panel>>();
  for (const key of Object.keys(reads) as Key[]) {
    const job = reads[key];
    if (!job) continue;
    jobs.set(
      key,
      job.then(
        (value) => ({ key, value }) as Panel,
        () => {
          console.error('[admin.dashboard] Panel unavailable', key);
          return { key, value: null };
        },
      ),
    );
  }
  // Astro streams siblings in document order. Assign the first finished result to the first slot.
  async function* settled() {
    while (jobs.size) {
      const panel = await Promise.race(jobs.values());
      jobs.delete(panel.key);
      yield panel;
    }
  }
  const stream = settled();
  return Array.from({ length: jobs.size }, async () => (await stream.next()).value!);
}
