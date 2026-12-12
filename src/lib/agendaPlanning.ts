import type { APIRoute } from 'astro';
import { hasPermission, isTrustedFormOrigin, type UserSession } from './adminAuth';
import { agendaError, agendaInstant, agendaUuid } from './agendaData';
import { getPatientReference } from './clientRecords';
import { getOfferSlots, listOffers } from './appointmentCatalog';
import { getSupabaseAdmin } from './supabase/server';
import { createStaffBooking, rescheduleStaffBooking } from './practiceStore';
import { bookNewPatient } from './staffBooking';
import { attemptAgendaBookingMail } from './bookingMail';

const json = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'cache-control': 'private, no-store' },
});
const missing = () => json({ error: 'Dit dossier of deze afspraak is niet beschikbaar.' }, 404);
const invalid = () => json({ error: 'Controleer de cliënt, de therapeut en het afspraaktype.' }, 400);
const validId = (id: unknown): id is string => typeof id === 'string' && agendaUuid.test(id);

async function followUp(user: UserSession, scope: string | undefined, body: Record<string, unknown>, requestId?: string) {
  const db = getSupabaseAdmin();
  let patientId = body.patientId;
  let practitionerId = scope;
  let offerId: string | undefined;
  let after: string | undefined;
  if (body.bookingId) {
    if (!validId(body.bookingId)) return missing();
    let query = db.from('bookings').select('patient_id,practitioner_id,offer_id,ends_at').eq('id', body.bookingId);
    if (scope) query = query.eq('practitioner_id', scope);
    const { data, error } = await query.maybeSingle();
    if (error) throw error;
    if (!data?.patient_id) return missing();
    patientId = data.patient_id;
    practitionerId = data.practitioner_id;
    offerId = data.offer_id;
    after = data.ends_at;
  }
  if (!validId(patientId)) return missing();
  const patient = await getPatientReference(user, patientId, requestId);
  if (patient?.status !== 'active') return missing();
  const { data, error } = await db.from('patients').select('email,customer_user_id').eq('id', patient.id).single();
  if (error) throw error;
  if (!practitionerId) {
    const assignments = await db.from('patient_assignments').select('user_id').eq('patient_id', patient.id).is('ended_at', null);
    if (assignments.error) throw assignments.error;
    const ids = (assignments.data || []).map(row => row.user_id);
    if (ids.length) {
      const people = await db.from('practitioners').select('id').in('user_id', ids).eq('active', true).limit(2);
      if (people.error) throw people.error;
      if (people.data?.length === 1) practitionerId = people.data[0].id;
    }
  }
  return json({ client: { id: patient.id, name: patient.fullName, email: data.email || '', accountLinked: Boolean(data.customer_user_id) },
    practitionerId, offerId, after });
}

// The route determines the scope. A practitioner cannot switch to another calendar via request data.
export function planningRoute(practice: boolean): APIRoute {
  return async ({ locals, url, request }) => {
    const user = locals.currentUser;
    if (!user || (practice ? !user.practitionerId || !user.roles.includes('practitioner')
      : !hasPermission(user, 'practice.manage') || !hasPermission(user, 'agenda.write'))) {
      return json({ error: 'Geen toegang.' }, 403);
    }
    const scope = practice ? user.practitionerId! : undefined;
    try {
      if (request.method === 'GET') {
        if (!practice && url.searchParams.has('offers')) {
          const offers = (await listOffers()).filter(o => o.active).map(({ id, name, duration, location, channel, practitionerId, practitionerName }) =>
            ({ id, name, duration, location, channel, practitionerId, practitionerName }));
          return json({ offers });
        }
        const id = url.searchParams.get('offer') || '';
        if (!agendaUuid.test(id)) return invalid();
        const offer = (await listOffers({ practitionerId: scope })).find(o => o.id === id && o.active);
        if (!offer) return invalid();
        if (!offer.bookable) return json({ slots: [], manualOnly: true });
        const slots = await getOfferSlots(offer, 90, undefined, 60);
        return json({ slots });
      }
      if (!isTrustedFormOrigin(request)) return json({ error: 'Geen toegang.' }, 403);
      const body = await request.json().catch(() => null);
      if (!body) return invalid();
      if (body.action === 'followup') return await followUp(user, scope, body, locals.requestId);
      // Practice writes continue through the existing practitioner-scoped agenda API.
      if (practice || !agendaInstant(body.startsAt) || !validId(body.practitionerId)) return invalid();
      const practitionerId = body.practitionerId;
      let id: string;
      if (body.action === 'reschedule') {
        if (!validId(body.id) || !agendaInstant(body.revision)) return invalid();
        id = body.id;
        await rescheduleStaffBooking(id, user.sub, body.startsAt, { practitionerId, revision: body.revision,
          requestId: locals.requestId, requestPath: url.pathname });
      } else if (body.action === 'manual') {
        const offer = (await listOffers({ practitionerId })).find(o => o.id === body.offerId && o.active);
        if (!offer) return invalid();
        const client = body.newPatient;
        if (client ? !validId(client.key) : !validId(body.patientId)) return invalid();
        id = client
          ? await bookNewPatient(user.sub, client.key, client.firstName, client.lastName, client.email, offer.id, body.startsAt, client.birthDate, locals.requestId)
          : await createStaffBooking(practitionerId, user.sub, body.patientId, body.startsAt, offer.id, locals.requestId);
      } else return invalid();
      return json({ ok: true, id, mail: await attemptAgendaBookingMail(id) });
    } catch (cause) {
      const { message, status } = agendaError(cause);
      return json({ error: message }, status);
    }
  };
}
