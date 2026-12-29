export type BookingOutcome = { cancellationCategory?: string; noShowBilling?: string };
export const bookingStatusLabels = {
  pending: 'Aanvraag', confirmed: 'Bevestigd', declined: 'Afgewezen',
  cancelled: 'Geannuleerd', completed: 'Afgerond', no_show: 'Niet verschenen',
};

export function supportBookingActions(booking: {status:string; startsAt:string; endsAt:string}, now = Date.now()) {
  if (booking.status === 'pending') return [['confirmed', 'Bevestigen'], ['declined', 'Afwijzen'], ['cancelled', 'Annuleren']];
  if (booking.status !== 'confirmed') return [];
  const actions = [];
  if (Date.parse(booking.endsAt) <= now) actions.push(['completed', 'Afronden']);
  if (Date.parse(booking.startsAt) <= now) actions.push(['no_show', 'Niet verschenen']);
  actions.push(['cancelled', 'Annuleren']);
  return actions;
}

export function bookingListReturn(form: FormData, result: 'updated' | 'update_failed' | 'invalid_transition') {
  const params = new URLSearchParams();
  const filter = String(form.get('list_status') || '');
  const page = Number(form.get('pagina'));
  if (Object.hasOwn(bookingStatusLabels, filter)) params.set('status', filter);
  if (Number.isSafeInteger(page) && page > 1 && page <= 10000) params.set('pagina', String(page));
  params.set(result === 'updated' ? 'message' : 'error', result);
  return '/admin/boekingen?' + params;
}
export function bookingOutcomeLabel(booking: BookingOutcome & { status: string }) {
  if (booking.status === 'cancelled') return ({ timely: 'Tijdig geannuleerd', late: 'Laattijdig geannuleerd' } as Record<string, string>)[booking.cancellationCategory || ''] || 'Geannuleerd';
  if (booking.status === 'no_show') return ({ invoiced: 'No-show — gefactureerd', not_invoiced: 'No-show — niet gefactureerd' } as Record<string, string>)[booking.noShowBilling || ''] || 'No-show — facturatie te beoordelen';
  return ({ pending: 'Oude aanvraag', confirmed: 'Bevestigd', completed: 'Afgerond', declined: 'Geweigerd' } as Record<string, string>)[booking.status] || booking.status;
}
