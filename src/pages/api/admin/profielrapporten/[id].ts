import type { APIRoute } from 'astro';
import { isTrustedFormOrigin } from '../../../../lib/adminAuth';
import { isUuid } from '../../../../lib/catalog/pricing';
import { deliverCommerceMail } from '../../../../lib/catalog/mail';
import { privateHeaders } from '../../../../lib/commerce/purchases';
import { listProfilePurchases, reportBucket, reportPath } from '../../../../lib/commerce/profileReports';
import { getSupabaseAdmin } from '../../../../lib/supabase/server';

const reply = (data: object, status = 200) => Response.json(data, {status, headers:privateHeaders});
const conflict = () => reply({error:'De aankoop of het rapport is gewijzigd. Vernieuw de pagina en controleer de bestelling.'},409);

export const POST: APIRoute = async ({request, params, locals}) => {
  const actor = locals.adminUser;
  if (!actor?.roles.includes('super_admin') || !isTrustedFormOrigin(request)) return reply({error:'Geen toegang.'},403);
  const item = params.id;
  const body = await request.json().catch(() => null);
  if (!isUuid(item) || !isUuid(body?.order) || (body.customer !== null && !isUuid(body.customer))
    || (body.previous !== null && !isUuid(body.previous))
    || !(body.action === 'start' || (body.action === 'publish' && isUuid(body.report)))) {
    return reply({error:'Ongeldige aanvraag. Vernieuw de pagina.'},400);
  }
  try {
    const [profile] = await listProfilePurchases({orders:[body.order]}, {item});
    if (!profile || profile.customer_user_id !== body.customer) return conflict();
    if (body.action === 'publish' && profile.report_id === body.report) return reply({report:profile.report_id});
    if (profile.report_id !== body.previous) return conflict();
    const db = getSupabaseAdmin();
    const bucket = db.storage.from(reportBucket);
    if (body.action === 'start') {
      // The binary goes directly into private storage, outside the serverless request body.
      const report = crypto.randomUUID();
      const {data, error} = await bucket.createSignedUploadUrl(reportPath(item, report), {upsert:false});
      if (error || !data) throw new Error('upload_unavailable');
      return reply({report, uploadUrl:data.signedUrl});
    }

    const path = reportPath(item, body.report);
    const {data:file, error} = await bucket.download(path);
    if (error || !file) throw new Error('upload_missing');
    if (file.size > 15*1024*1024 || await file.slice(0,5).text() !== '%PDF-' ||
        !(await file.slice(-1024).text()).includes('%%EOF')) {
      await bucket.remove([path]);
      return reply({error:'Kies een geldig PDF-bestand van maximaal 15 MB.'},400);
    }
    const result = await db.rpc('publish_profile_report', {
      p_actor:actor.sub, p_item:item, p_order:profile.order_id, p_customer:profile.customer_user_id,
      p_previous:profile.report_id, p_report:body.report,
    });
    if (result.error) {
      if (['profile_changed','profile_unavailable'].includes(result.error.message)) return conflict();
      throw new Error('publish_failed');
    }
    // A mail failure leaves the committed report and its queued notification intact.
    await deliverCommerceMail(4, profile.order_id).catch(() => undefined);
    return reply({report:body.report});
  } catch {
    return reply({error:'Publicatie niet bevestigd. Vernieuw de pagina en controleer of het rapport beschikbaar is.'},503);
  }
};
