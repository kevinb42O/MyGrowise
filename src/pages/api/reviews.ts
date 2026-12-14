import type { APIRoute } from 'astro';
import { createHash } from 'node:crypto';
import { isTrustedFormOrigin } from '../../lib/adminAuth';
import { rateLimitSupport } from '../../lib/supportMail';
import { getSupabaseAdmin } from '../../lib/supabase/server';
import { parseReview, tokenPattern } from '../../lib/reviews';
import { publishedReviews } from '../../lib/reviewsServer';

const reply = (status: number, body: unknown = {}) => Response.json(body, {
  status, headers: { 'Cache-Control': 'private, no-store' },
});

export const GET: APIRoute = async ({ url }) => {
  const offset = Number(url.searchParams.get('offset') || 0);
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483647) return reply(400);
  const page = await publishedReviews(offset);
  return page ? reply(200, page) : reply(503);
};

export const POST: APIRoute = async ({ request }) => {
  if (!isTrustedFormOrigin(request)) return reply(403);
  if (Number(request.headers.get('content-length')) > 16384) return reply(413);
  const form = await request.formData().catch(() => null);
  if (!form) return reply(400);
  if (form.get('website')) return reply(200);
  const token = form.get('token');
  if (typeof token !== 'string' || !tokenPattern.test(token)) return reply(400);
  const p_hash = createHash('sha256').update(token).digest('hex');
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  try {
    if (form.get('action') === 'withdraw') {
      if (!await rateLimitSupport('reviews-withdraw', ip, 30, 3600)) return reply(429);
      const { error } = await getSupabaseAdmin().rpc('withdraw_homepage_review', { p_hash });
      return reply(error ? 503 : 200);
    }
    const { errors, value } = parseReview(form);
    if (Object.keys(errors).length) return reply(422, { errors });
    if (!await rateLimitSupport('reviews-submit', ip, 5, 3600)) return reply(429);
    const { data, error } = await getSupabaseAdmin().rpc('submit_homepage_review', {
      p_hash, p_name: value.name, p_body: value.body, p_rating: value.rating, p_version: String(form.get('consent')).trim(),
    });
    return reply(error ? 503 : data ? 200 : 409);
  } catch {
    return reply(503);
  }
};
