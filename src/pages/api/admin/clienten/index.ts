import {clientRecordError} from '../../../../lib/clientRecordErrors';
import { clientRecordsBaseForRequest } from '../../../../lib/clientRecordNavigation';
import type { APIRoute } from 'astro';
import { isTrustedFormOrigin } from '../../../../lib/adminAuth';
import { auditActor } from '../../../../lib/securityAudit';
import { createPatient, createPatientFromBooking } from '../../../../lib/clientRecords';

export const prerender = false;

export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const recordsBase = clientRecordsBaseForRequest(request);
  if (!isTrustedFormOrigin(request)) return new Response('Ongeldige aanvraag.', { status: 403 });
  const user = locals.currentUser!; const form = await request.formData();
  const actor = auditActor(user, locals.requestId, '/api/admin/clienten');
  try {
    const operation = String(form.get('operation') || '');
    // A tab left open before the review step was introduced must not create a link.
    if (operation === 'from_customer') return redirect(recordsBase + '#client-account-create',303);
    const patientId = operation === 'from_booking'
      ? await createPatientFromBooking(String(form.get('booking_id') || ''), user, actor)
      : await createPatient({ firstName: form.get('first_name'), lastName: form.get('last_name'), email: form.get('email'), assigneeUserId: form.get('assignee_user_id'), details: Object.fromEntries(form.entries()) }, user, actor);
    const destination = new URLSearchParams({ melding: operation === 'from_booking' ? 'afspraak' : 'aangemaakt' });
    if (operation === 'from_booking') destination.set('boeking', String(form.get('booking_id') || ''));
    return redirect(`${recordsBase}/${encodeURIComponent(patientId)}?${destination}${operation === 'from_booking' ? '#nieuw-verslag' : ''}`, 303);
  } catch (error) {
    const destination = new URLSearchParams({ fout: clientRecordError(error) });
    if (form.get('booking_id')) destination.set('boeking', String(form.get('booking_id')));
    return redirect(`${recordsBase}?${destination}`, 303);
  }
};

export const ALL: APIRoute = () => new Response('Methode niet toegestaan.', { status: 405 });
