import type { SupabaseClient } from '@supabase/supabase-js';

// Filter in the same statement as the delete so a concurrent publication wins.
export async function removeExpiredReviews(db: SupabaseClient, now = Date.now()) {
  const cutoff = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { error } = await db.from('homepage_reviews').delete()
    .in('status', ['pending', 'offline', 'rejected']).lte('changed_at', cutoff);
  if (error) throw new Error('Review cleanup failed');
}
