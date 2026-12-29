import {auditActor} from './securityAudit';
import {clientRecordError} from './clientRecordErrors';
import type { AstroGlobal } from 'astro';
import { hasPermission, isTrustedFormOrigin } from './adminAuth';
import { createPatient, auditPatientDirectoryAccess, getBookingForPatientCreation, getPatientReference, getPatientStaff, listPatientRecords, listUnlinkedCustomerAccounts } from './clientRecords';
export async function loadClientDirectoryPage(context: Pick<AstroGlobal, 'locals' | 'params' | 'url' | 'request' | 'redirect'>) {
  const practice = context.url.pathname.startsWith('/praktijk');
  const recordsBase = practice ? '/praktijk/clienten' : '/admin/clienten';

  const user = context.locals.currentUser!;
  const canWrite = hasPermission(user, 'client_records.write');
  const canAssign = hasPermission(user, 'client_records.assign');
  let directorySearch = '';
  let sort = 'original', page = '1';
  let customerSearch = '';
  let accountSearchOpen = false;
  let requestedStatus = context.url.searchParams.get('status') || 'active';
  let createError = '';
  let submitted: Record<string,string> = {};
  if (context.request.method === 'POST') {
    if (!isTrustedFormOrigin(context.request)) return new Response('Geen toegang.', {status:403});
    const form = await context.request.formData();
    const operation = form.get('operation');
    if (operation === 'directory_search') {
      if (!hasPermission(user, 'client_records.read')) return new Response('Geen toegang.', {status:403});
      page = String(form.get('page') || '1');
      sort = String(form.get('sort') || 'original');
      directorySearch = String(form.get('q') || '').trim().slice(0, 80);
      requestedStatus = String(form.get('status') || 'active');
    } else if (operation === 'account_search') {
      if (!canAssign) return new Response('Geen toegang.', {status:403});
      accountSearchOpen = true;
      customerSearch = String(form.get('klantzoek') || '').trim().slice(0, 80);
    } else {
      if (operation !== null || form.has('q') || form.has('klantzoek')) return new Response('Ongeldige actie.', {status:400});
      if (!canWrite) return new Response('Geen toegang.', {status:403});
      submitted = Object.fromEntries([...form.entries()].map(([k,v])=>[k,String(v)]));
      try {
        const id = await createPatient({firstName:form.get('first_name'),lastName:form.get('last_name'),email:form.get('email'),assigneeUserId:form.get('assignee_user_id'),details:submitted},user,auditActor(user,context.locals.requestId,'/api/admin/clienten'));
        return context.redirect(`${recordsBase}/${id}?melding=aangemaakt`,303);
      } catch (error) { createError = clientRecordError(error); }
    }
  }
  const status = ['active', 'archived', 'all'].includes(requestedStatus) ? requestedStatus as 'active' | 'archived' | 'all' : 'active';
  await auditPatientDirectoryAccess(user, context.locals.requestId);
  const directory = await listPatientRecords(user, directorySearch, status, sort, page);
  const staff = canAssign ? await getPatientStaff() : [];
  const customerAccounts = canAssign ? await listUnlinkedCustomerAccounts(user, customerSearch) : [];
  const bookingId = context.url.searchParams.get('boeking') || '';
  const booking = bookingId ? await getBookingForPatientCreation(user, bookingId) : null;
  const linkedPatient = booking?.patientId ? await getPatientReference(user, booking.patientId, context.locals.requestId) : null;
  const bookingEmailMatches = booking && !booking.patientId && booking.clientEmail
    ? (await listPatientRecords(user, booking.clientEmail, 'active')).items.filter((client) => client.email?.toLowerCase() === booking.clientEmail.toLowerCase())
        .filter((client) => !client.customerUserId || client.customerUserId === booking.customerUserId)
    : [];
  const showBookingError = Boolean(bookingId && !booking);
  const formError = createError || context.url.searchParams.get('fout') || '';
  const errors: Record<string, string> = {
    invalid_input: 'Controleer de ingevulde cliëntgegevens, zoals naam, datums, telefoonnummer en e-mailadres.', invalid_patient: 'Controleer de ingevulde cliëntgegevens, zoals naam, datums, telefoonnummer en e-mailadres.', not_found: 'De afspraak bestaat niet of je hebt er geen toegang toe.',
    not_allowed: 'Je hebt geen toegang tot deze dossieractie.',
    booking_not_ready: 'Deze afspraak is nog niet bevestigd of afgerond.',
    booking_already_linked: 'Deze afspraak is al aan een dossier gekoppeld.',
    booking_patient_mismatch: 'Deze afspraakgegevens komen niet overeen met het cliëntendossier.',
    patient_archived: 'Herstel het dossier uit het archief voor je de afspraak koppelt.',
    dossier_niet_gevonden: 'De afspraak of het dossier is niet gevonden.',
    customer_not_found: 'Dit klantaccount is niet beschikbaar of heeft al een dossier.',
    potential_patient_match: 'Er is al een dossier met dit e-mailadres. Open het en koppel daar het account als het om dezelfde cliënt gaat.',
    invalid_assignee: 'Kies een medewerker met toegang tot cliëntendossiers.',
  };
  const date = (value: string) => new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', dateStyle: 'medium' }).format(new Date(value));
  const dateTime = (value: string) => new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

  const defaultAssignee = staff.some(member=>member.id===user.sub) ? user.sub : '';
  return { directorySearch, accountSearchOpen, defaultAssignee, submitted, canWrite, canAssign, status, directory, sort, staff, customerSearch, customerAccounts, bookingId, booking, linkedPatient, bookingEmailMatches, showBookingError, formError, errors, date, dateTime, practice, recordsBase };
}
export type ClientDirectoryData = Exclude<Awaited<ReturnType<typeof loadClientDirectoryPage>>, Response>;
