import { getSupabaseAdmin } from '../supabase/server';
import { isUuid } from '../catalog/pricing';
import { privateHeaders } from './purchases';

export type ProfilePurchase = {
  item_id: string;
  product_title: string;
  order_id: string;
  customer_user_id: string | null;
  delivery_email?: string;
  created_at: string;
  provider_reference: string | null;
  report_id: string | null;
  published_at: string | null;
  assessments: { id: string; title: string; status: string }[];
};

export type ProfileScope = { customer: string } | { orders: string[] };
export const reportBucket = 'assessment-reports';
export const reportPath = (item: string, report: string) => `profiles/${item}/${report}.pdf`;

// Order IDs must come from verified purchase access or a privileged order lookup.
export async function listProfilePurchases(scope: ProfileScope, {item, includeRecipient = false}: {item?: string; includeRecipient?: boolean} = {}): Promise<ProfilePurchase[]> {
  if (item !== undefined && !isUuid(item)) return [];
  const fields = 'item_id,product_title,order_id,customer_user_id,created_at,provider_reference,report_id,published_at,assessments';
  const query = getSupabaseAdmin().from('active_profile_purchases').select(includeRecipient ? fields + ',delivery_email' : fields);
  if ('customer' in scope) {
    if (!isUuid(scope.customer)) return [];
    query.eq('customer_user_id', scope.customer);
  } else {
    if (!scope.orders.length) return [];
    query.in('order_id', scope.orders);
  }
  if (item) query.eq('item_id', item);
  const {data, error} = await query.order('created_at', {ascending:false}).order('item_id').returns<ProfilePurchase[]>();
  if (error) throw new Error('profile_purchases_unavailable');
  return data || [];
}

export async function downloadProfileReport(scope: ProfileScope, item: string) {
  const [profile] = await listProfilePurchases(scope, {item});
  if (!profile?.report_id) return new Response('Eindrapport niet beschikbaar.', {status:404, headers:privateHeaders});
  const {data, error} = await getSupabaseAdmin().storage.from(reportBucket)
    .createSignedUrl(reportPath(profile.item_id, profile.report_id), 60, {download:'MyGrowise-profiel.pdf'});
  if (error || !data) throw new Error('profile_download_failed');
  return new Response(null, {status:303, headers:{...privateHeaders, location:data.signedUrl}});
}
