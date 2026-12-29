import type { PracticeMailStatus } from './practiceMail';

type PaymentPatient = {full_name: string; email: string | null; status: string};
export type PaymentBooking = {
  id: string;
  patient_id?: string | null;
  patients?: PaymentPatient | PaymentPatient[] | null;
  client_name: string;
  client_email: string;
  starts_at: string;
  updated_at: string;
  status: string;
  no_show_billing: string | null;
};

// An appointment may still contain the client's old address. Never fall back to it for a linked dossier.
export function paymentContact(booking: PaymentBooking) {
  const patient = Array.isArray(booking.patients) ? booking.patients[0] : booking.patients;
  if (!booking.patient_id) return {name:booking.client_name,email:booking.client_email,changed:false};
  const email = patient?.status === 'active' ? patient.email?.trim() || '' : '';
  return {name:patient?.full_name || booking.client_name,email,changed:email !== booking.client_email};
}

export type PaymentBank = { iban: string; accountName: string };
export type PaymentStatus = PracticeMailStatus;

export function paymentStatusText({ status, at }: PaymentStatus) {
  const time = new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(at));
  switch (status) {
    case 'sent': return `De maildienst heeft het betalingsverzoek aanvaard op ${time}. Dat zegt nog niets over de betaling.`;
    case 'sending': return `De verzending is gestart op ${time}. Vernieuw de pagina om de status te bekijken.`;
    case 'failed': return `Verzenden is mislukt op ${time}. Controleer de gegevens voor je opnieuw verstuurt.`;
    case 'unknown': return `De verzending van ${time} kon niet worden bevestigd. Controleer eerst of de mail is aangekomen. Een tweede verzoek is geblokkeerd.`;
  }
}

export function paymentAmount(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{1,9}([,.]\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fraction = ''] = value.trim().split(/[,.]/);
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

export const paymentEuros = (cents: number) =>
  new Intl.NumberFormat('nl-BE', { style: 'currency', currency: 'EUR' }).format(cents / 100);

export const paymentIban = (iban: string) => iban.replace(/(.{4})(?=.)/g, '$1 ');

export function paymentReference(value: unknown) {
  if (typeof value !== 'string' || !/^[\p{L}\p{M}\p{N} .,'’+()/:?\-]{1,140}$/u.test(value)) return null;
  return /[\p{L}\p{N}]/u.test(value) ? value.trim() : null;
}

export function canRequestPayment(booking: PaymentBooking): booking is PaymentBooking & {status: 'completed' | 'no_show'} {
  return booking.status === 'completed' ||
    (booking.status === 'no_show' && ['invoiced', 'unreviewed'].includes(booking.no_show_billing || ''));
}

// Only a single, plain mailbox is valid. In particular, never accept an address list.
export const paymentRecipient = (email: string) =>
  Boolean(email && email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/i.test(email));

export function paymentIntro(booking: PaymentBooking) {
  const day = new Intl.DateTimeFormat('nl-BE', {
    timeZone: 'Europe/Brussels', dateStyle: 'long',
  }).format(new Date(booking.starts_at));
  return booking.status === 'no_show'
    ? `Je kon er op ${day} niet bij zijn. Voor deze gemiste afspraak rekenen we het onderstaande bedrag aan.`
    : `Bedankt voor ons gesprek op ${day}. Hieronder vind je de gegevens voor je overschrijving.`;
}
