import { getSupabaseAdmin } from './supabase/server';
import { readAdminPage } from './adminPagination';
import type { ReviewPage, ReviewState, rejectionReasons } from './reviews';

export async function publishedReviews(offset = 0): Promise<ReviewPage | null> {
  try {
    const { data, error } = await getSupabaseAdmin().rpc('homepage_review_page', { p_offset: offset })
      .abortSignal(AbortSignal.timeout(2500));
    if (error || !data) return null;
    return data as ReviewPage;
  } catch {
    return null;
  }
}

type AdminReview = {
  id: string; status: ReviewState; name: string | null; body: string | null; rating: number | null;
  reason: keyof typeof rejectionReasons | null; created_at: string; changed_at: string;
};
export function reviewQueue(status: ReviewState, page: string | null) {
  return readAdminPage<AdminReview>((start, end) => getSupabaseAdmin().from('homepage_reviews')
    .select('id,status,name,body,rating,reason,created_at,changed_at', { count: 'exact' })
    .eq('status', status).order('changed_at', { ascending: status === 'pending' })
    .order('id', { ascending: status === 'pending' }).range(start, end), page, 10);
}
