import type { APIRoute } from 'astro';
import { createPrivacyRequest, REQUEST_TYPES, type RequestType } from '../../../../lib/adminPrivacy';
import { isTrustedFormOrigin } from '../../../../lib/adminAuth';
import { auditActor } from '../../../../lib/securityAudit';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals, url }) => {
  if (!isTrustedFormOrigin(request)) return new Response('Ongeldige aanvraag.', { status: 403 });
  const form = await request.formData();
  const customerUserId = String(form.get('customer_user_id') || '');
  const type = String(form.get('request_type') || '') as RequestType;
  const json = request.headers.get('accept')?.includes('application/json');
  const customer = `/admin/klanten/${encodeURIComponent(customerUserId)}`;
  try {
    await createPrivacyRequest({ customerUserId, type }, auditActor(locals.adminUser, locals.requestId, '/api/admin/privacy'));
    if (json) return Response.json({ created: true });
    return Response.redirect(new URL(`${customer}?privacy_request=created#privacy`, url), 303);
  } catch {
    if (json) return Response.json({ created: false }, { status: 503 });
    const selection = REQUEST_TYPES.includes(type) ? '&request_type=' + type : '';
    return Response.redirect(new URL(`${customer}?privacy_error=1${selection}#privacy`, url), 303);
  }
};

export const ALL: APIRoute = () => new Response('Methode niet toegestaan.', { status: 405 });
