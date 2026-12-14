import type { APIRoute } from 'astro';
import { isTrustedFormOrigin } from '../../../lib/adminAuth';
import { availabilityFromForm, AvailabilityInputError } from '../../../lib/availabilityRules';
import { saveAvailabilityRules } from '../../../lib/practiceStore';
import { practiceSaveResponse } from '../../../lib/practiceSaveResponse';

const savedPath = '/praktijk/beschikbaarheid?saved=1';
export const prerender = false;
export const POST: APIRoute = async ({ request, locals }) => {
  if (!isTrustedFormOrigin(request)) return new Response('Ongeldige aanvraag.', { status: 403 });
  const user = locals.currentUser!;
  try {
    const form = await request.formData();
    await saveAvailabilityRules(user.practitionerId!, user.sub, availabilityFromForm(form), form.get('schedule_snapshot'));
    return practiceSaveResponse(request, savedPath) ?? new Response(null, { status: 303, headers: { location: savedPath } });
  } catch (cause) {
    let message = 'We konden het opslaan van je weekschema niet bevestigen. Controleer je schema en probeer het opnieuw.';
    if (cause instanceof AvailabilityInputError) message = cause.message;
    else if (cause instanceof Error && cause.message === 'availability_audit_failed') {
      message = 'Je weekschema is opgeslagen, maar de wijziging kon niet in het logboek worden geregistreerd. Meld dit aan de beheerder.';
    }
    return practiceSaveResponse(request, savedPath, message) ?? new Response(null, { status: 303, headers: { location: `/praktijk/beschikbaarheid?${new URLSearchParams({ error: message })}` } });
  }
};
export const ALL: APIRoute = () => new Response('Methode niet toegestaan.', { status: 405 });
