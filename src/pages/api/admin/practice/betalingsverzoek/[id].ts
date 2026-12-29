import type { APIRoute } from 'astro';
import { isTrustedFormOrigin } from '../../../../../lib/adminAuth';
import { agendaInstant, agendaUuid } from '../../../../../lib/agendaData';
import { renderMessage } from '../../../../../lib/emailTemplate';
import { patientGreeting } from '../../../../../lib/patientSalutation';
import {
  canRequestPayment, paymentAmount, paymentContact, paymentEuros, paymentIban, paymentIntro,
  paymentRecipient, paymentReference, type PaymentBooking,
} from '../../../../../lib/paymentRequest';
import { deliverPracticeMail, getPracticeMailStatus, practiceSender } from '../../../../../lib/practiceMail';
import { getSupabaseAdmin } from '../../../../../lib/supabase/server';
import { getWiseManualDetails } from '../../../../../lib/wiseCheckout';

export const prerender = false;
const reply = (value: object, status = 200) =>
  Response.json(value, { status, headers: { 'cache-control': 'private, no-store' } });

export const POST: APIRoute = async ({ request, locals, params }) => {
  const user = locals.currentUser;
  // The account belongs to the practice. Being allowed to manage appointments alone is insufficient.
  if (!user?.roles.includes('super_admin') || !isTrustedFormOrigin(request)) return reply({ error: 'Geen toegang.' }, 403);
  const bookingId = params.id || '';
  if (!agendaUuid.test(bookingId) || !/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) {
    return reply({ error: 'Ongeldige aanvraag.' }, 400);
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.requestKey !== 'string' || !agendaUuid.test(body.requestKey) || !agendaInstant(body.revision) ||
      body.confirmed !== true) return reply({ error: 'Controleer de gegevens en vink de bevestiging aan.' }, 400);
  const cents = paymentAmount(body.amount);
  const reference = paymentReference(body.reference);
  if (!cents || !reference) return reply({ error: 'Controleer het bedrag en de mededeling.' }, 400);

  try {
    const bank = getWiseManualDetails();
    const sender = practiceSender(user);
    if (!bank || !sender) return reply({ error: 'De betaalgegevens of het afzenderadres ontbreken.' }, 503);
    if (bank.iban !== body.iban || bank.accountName !== body.beneficiary) {
      return reply({ error: 'De bankgegevens zijn gewijzigd. Vernieuw de pagina en controleer ze opnieuw.' }, 409);
    }

    const { data, error } = await getSupabaseAdmin().from('bookings')
      .select('id,patient_id,client_name,client_email,starts_at,status,no_show_billing,updated_at,patients(full_name,email,status,salutation)')
      .eq('id', bookingId).maybeSingle();
    if (error) throw error;
    if (!data) return reply({ error: 'Afspraak niet gevonden.' }, 404);
    const booking: PaymentBooking = data;
    const contact = paymentContact(booking);
    if (!canRequestPayment(booking) || booking.status !== body.status || booking.updated_at !== body.revision ||
        !paymentRecipient(contact.email) || contact.email !== body.recipient) {
      return reply({ error: 'Controleer de afspraak, de status en het e-mailadres opnieuw. Vernieuw eerst de pagina.' }, 409);
    }
    // The shared delivery reservation rechecks the booking under lock, including concurrent sends.
    const previous = await getPracticeMailStatus('payment', bookingId);
    if (previous && previous.status !== 'failed') return reply(previous);
    const patient = Array.isArray(data.patients) ? data.patients[0] : data.patients;
    const mail = renderMessage('Je betalingsverzoek — MyGrowise', {
      title: 'Je betalingsverzoek',
      preheader: 'Hier vind je de gegevens voor je overschrijving.',
      greeting: patientGreeting(contact.name, patient?.salutation),
      paragraphs: [paymentIntro(booking), 'Wil je het bedrag overschrijven met de mededeling hieronder?'],
      details: [
        ['Bedrag', paymentEuros(cents)], ['Begunstigde', bank.accountName],
        ['IBAN', paymentIban(bank.iban)], ['Mededeling', reference],
      ],
      note: 'Heb je al betaald? Dan hoef je niets meer te doen. Heb je een vraag over het bedrag? Antwoord gerust op deze mail.',
      signature: sender.signature,
    });
    const receipt = await deliverPracticeMail({
      kind: 'payment', targetId: bookingId, requestKey: body.requestKey, user, to: contact.email,
      bookingRevision: booking.updated_at, bookingStatus: booking.status, ...mail,
    });
    return reply(receipt);
  } catch {
    return reply({ error: 'De verzending kon niet worden bevestigd. Vernieuw de pagina en controleer de verzendstatus.' }, 503);
  }
};
