import type {APIRoute} from 'astro';
import {isTrustedFormOrigin} from '../../../../lib/adminAuth';
import {deliverCommerceMail} from '../../../../lib/catalog/mail';
import {getDelivery, deliveryStatusLabel} from '../../../../lib/catalog/server';
import {safeExternalUrl, isUuid} from '../../../../lib/catalog/pricing';
import {privateHeaders} from '../../../../lib/commerce/purchases';
import {reportBucket} from '../../../../lib/commerce/profileReports';
import {validReport} from '../../../../lib/commerce/reportFiles';
import {getSupabaseAdmin} from '../../../../lib/supabase/server';

const reply = (data: object, status = 200) => Response.json(data, {status, headers: privateHeaders});

export const POST: APIRoute = async ({request, params, locals}) => {
  const actor = locals.adminUser;
  const enhanced = request.headers.get('accept') === 'application/json';
  const fail = (error: string, status = 400) => enhanced ? reply({error}, status) : new Response(error, {status});
  if (!isTrustedFormOrigin(request) || !actor?.roles.includes('super_admin')) return fail('Geen toegang.', 403);
  if (!isUuid(params.id)) return fail('Afname niet gevonden.', 404);
  if (Number(request.headers.get('content-length')) > 128 * 1024) return fail('Vernieuw de pagina om een rapport toe te voegen.', 413);
  const form = await request.formData().catch(() => null);
  if (!form) return fail('Controleer je invoer.');
  const status = String(form.get('status') || '');
  const instructions = String(form.get('instructions') || '').trim();
  const rawUrl = String(form.get('externalUrl') || '').trim();
  const url = safeExternalUrl(rawUrl);
  const report = form.get('report');
  const action = form.get('action') ?? 'save';
  const changed = () => fail('Deze afname is intussen gewijzigd. Kopieer je tekst en vernieuw de pagina om de laatste versie te bekijken.', 409);
  if (!Object.hasOwn(deliveryStatusLabel, status) || instructions.length > 5000 || rawUrl.length > 2000 || url === null)
    return fail('Controleer de status, de instructies en de HTTPS-link.');
  if ((action !== 'start' && action !== 'save') || (report !== null && !isUuid(report)) ||
      ((action === 'start' || report) && !enhanced))
    return fail('Vernieuw de pagina om een rapport toe te voegen.');
  try {
    const existing = await getDelivery(params.id);
    if (!existing) return fail('Afname niet gevonden.', 404);
    if (form.get('version') !== existing.updated_at) return changed();
    const db = getSupabaseAdmin();
    let path: string | null = null;
    if (action === 'start' || report) {
      // Only a UUID comes from the browser. Always determine the buyer and delivery here.
      const bucket = db.storage.from(reportBucket);
      const id = report || crypto.randomUUID();
      path = `${existing.buyer_id}/${existing.id}/${id}.pdf`;
      if (action === 'start') {
        if (report) return fail('Ongeldige aanvraag.');
        const {data, error} = await bucket.createSignedUploadUrl(path, {upsert:false});
        if (error || !data) return fail('Uploaden lukt even niet. Probeer opnieuw.', 503);
        return reply({report:id, uploadUrl:data.signedUrl});
      }
      const {data:file, error} = await bucket.download(path);
      if (error || !file) return fail('Het rapport is niet ontvangen. Probeer opnieuw.', 409);
      if (!await validReport(file)) {
        if (path !== existing.report_path) await bucket.remove([path]);
        return fail('Kies een geldig PDF-bestand van maximaal 15 MB.');
      }
    }
    const {error} = await db.rpc('update_assessment_delivery_if_current', {
      p_actor:actor.sub, p_id:existing.id, p_status:status, p_instructions:instructions, p_url:url, p_report:path,
      p_version:existing.updated_at,
    });
    // Never delete a report after an uncertain commit or a failed mail delivery.
    if (error?.message === 'delivery_changed') return changed();
    if (error) throw new Error('save_failed');
    await deliverCommerceMail(4, existing.order_items.order_id).catch(() => undefined);
    const location = `/admin/afnames/${existing.id}?opgeslagen=1`;
    return enhanced ? reply({location}) : Response.redirect(new URL(location, request.url), 303);
  } catch {
    return fail('Opslaan is niet bevestigd. Controleer de afname voor je opnieuw probeert.', 503);
  }
};
