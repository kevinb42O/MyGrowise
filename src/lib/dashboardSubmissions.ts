import { getSupabaseAdmin } from './supabase/server';

// Only native text forms that issue a new submission ID on each render.
// Search, enhanced forms and file uploads must never be buffered here.
export const requiresSubmissionId = (path: string) => {
  const route = path.replace(/\/$/, '');
  if (route === '/api/account/support/claim') return false;
  return (
    /^\/api\/(?:internal\/messages|account\/support|admin\/(?:privacy|work-items))(?:\/[^/]+)?$/.test(route) ||
    /^\/api\/admin\/support\/[^/]+$/.test(route) ||
    route === '/api/admin/mail'
  );
};

const problem = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'private, no-store' },
  });

export async function claimDashboardSubmission(request: Request) {
  const form = await request
    .clone()
    .formData()
    .catch(() => null);
  const id = form?.get('submission_id');
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
    return problem(400, 'Dit formulier is verouderd. Vernieuw de pagina en probeer opnieuw.');
  }
  // The primary key arbitrates concurrent attempts across server instances.
  // Never release on a timeout. The operation may already have committed.
  try {
    const { error } = await getSupabaseAdmin().from('dashboard_form_submissions').insert({ id });
    if (!error) return null;
    if (error.code === '23505') {
      return problem(
        409,
        'Dit formulier is al verzonden. Controleer het resultaat in het overzicht voordat je opnieuw begint.',
      );
    }
  } catch {
    /* A missing receipt must stop the mutation. */
  }
  return problem(503, 'De verzending kon niet worden gecontroleerd. Controleer eerst het overzicht.');
}
