export const bookingMailLabels: Record<string, string> = {
  pending: 'Wacht op verzending', sending: 'Wordt verstuurd', sent: 'Aangeboden aan de maildienst',
  failed: 'Verzending mislukt', suppressed: 'Uitgezet in de mailvoorkeuren',
  superseded: 'Niet meer van toepassing', unknown: 'Verzendstatus onbekend',
};

type BookingMailRow = {
  status: string;
  sent_at: string | null;
  next_attempt_at: string;
  created_at: string;
  scheduled_for: string;
  booking_mail_disposition: string;
};

export function bookingMailDisplay(job: BookingMailRow) {
  const decision = job.booking_mail_disposition;
  const uncertain = decision === 'unconfirmed';
  const blocked = decision === 'recipient_changed';
  const pending = job.status === 'pending';
  const accepted = job.status === 'sent' && job.sent_at;
  const planned = pending && !blocked && !uncertain && decision !== 'obsolete';
  const label = uncertain ? bookingMailLabels.unknown
    : blocked && !accepted ? 'Verzending geblokkeerd'
    : planned && decision === 'scheduled' ? 'Ingepland'
    : pending && decision === 'obsolete' ? bookingMailLabels.superseded
    : bookingMailLabels[job.status] || bookingMailLabels.unknown;
  const note = uncertain ? 'Controleer eerst of de mail is aangekomen. We versturen hem niet automatisch opnieuw.'
    : blocked ? 'Controleer het dossier en het e-mailadres. We mailen niet meer naar het oorspronkelijke adres.'
    : '';
  return {
    label, note,
    canRetry: decision === 'ready' && ['sent', 'failed'].includes(job.status),
    at: accepted || (planned ? decision === 'scheduled' ? job.scheduled_for : job.next_attempt_at : job.created_at),
    when: accepted ? 'Verzonden' : planned ? 'Gepland' : 'Aangemaakt',
  };
}
