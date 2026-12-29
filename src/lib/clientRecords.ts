import { validatedNoteContent, type NoteDocument } from './noteDocument';
import { fromBrusselsLocalInput } from './brusselsTime';
import { parsePatientDetails, patientFields, type PatientDetails } from './patientDetails';
import { getSupabaseAdmin } from './supabase/server';
import { writeSecurityAudit, type AuditActor } from './securityAudit';
import type { UserSession } from './adminAuth';

type Row = Record<string, any>;
type PatientStatus = 'active' | 'archived';
type NoteStatus = 'draft' | 'final';
type NoteType = 'intake' | 'session' | 'follow_up' | 'other' | 'correction';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const noteTypes: NoteType[] = ['intake', 'session', 'follow_up', 'other', 'correction'];
const fail = (error: { message?: string } | null) => { if (error) throw new Error(error.message || 'client_records_error'); };
const canUseRecords = (user: UserSession) => user.roles.some((role) => ['super_admin', 'employee', 'practitioner'].includes(role));
const isOwner = (user: UserSession) => user.roles.includes('super_admin');
const normalizeName = (value: unknown) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const normalizeEmail = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim().toLowerCase() : null;
const parseBrusselsDateTime = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return new Date(Number.NaN);
  const target = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]));
  let candidate = new Date(target);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(candidate);
    const part = (type: string) => Number(parts.find((item) => item.type === type)?.value || 0);
    const rendered = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'));
    const difference = target - rendered;
    if (!difference) break;
    candidate = new Date(candidate.getTime() + difference);
  }
  const verify = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(candidate);
  const valueFor = (type: string) => verify.find((item) => item.type === type)?.value;
  const valid = valueFor('year') === match[1] && valueFor('month') === match[2] && valueFor('day') === match[3] && valueFor('hour') === match[4] && valueFor('minute') === match[5];
  return valid ? candidate : new Date(Number.NaN);
};
const audit = (actor: AuditActor, action: string, objectType: string, objectId: string, metadata: Record<string, unknown> = {}) =>
  writeSecurityAudit({ actor, action, objectType, objectId, metadata });

export type PatientDirectoryItem = {
  id: string;
  fullName: string;
  email: string | null;
  customerUserId: string | null;
  status: PatientStatus;
  createdAt: string;
  updatedAt: string;
  activeAssignments: string[];
  latestNoteAt: string | null;
  noteCount: number;
  nextAppointmentAt: string | null;
};

export type PatientBooking = {
  cancellationCategory?: string; noShowBilling?: string;
  appointmentName?: string;
  id: string;
  startsAt: string;
  endsAt: string;
  status: string;
  practitionerName: string;
};

export type PatientNoteVersion = {
  document?: NoteDocument | null;
  versionNumber: number;
  title: string;
  body: string;
  createdBy: string | null;
  createdAt: string;
};

export type PatientNote = {
  id: string;
  bookingId: string | null;
  type: NoteType;
  occurredAt: string;
  status: NoteStatus;
  currentVersion: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
  correctsNoteId: string | null;
  correctsNoteTitle: string | null;
  current: PatientNoteVersion;
  versions: PatientNoteVersion[];
};

export type PatientAssignment = {
  id: string;
  userId: string;
  name: string;
  assignedAt: string;
  endedAt: string | null;
};

export type PatientDetail = {
  details: PatientDetails;
  bookingPage: number;
  bookingPageCount: number;
  bookingFilterCount: number;
  id: string;
  fullName: string;
  email: string | null;
  customerUserId: string | null;
  status: PatientStatus;
  createdAt: string;
  updatedAt: string;
  canManageAssignments: boolean;
  canArchive: boolean;
  assignments: PatientAssignment[];
  notes: PatientNote[];
  bookings: PatientBooking[];
  noteCount: number;
  notePage: number;
  notePageCount: number;
  bookingCount: number;
  linkableBookings: PatientBooking[];
  linkedCustomer: { id: string; fullName: string } | null;
};

export type PatientStaffMember = { id: string; name: string; roles: string[] };
export type PatientSourceBooking = { id: string; patientId: string | null; customerUserId: string | null; clientName: string; clientEmail: string; startsAt: string; status: string; practitionerName: string };
export type PatientReference = { id: string; fullName: string; status: PatientStatus };
export type CustomerAccountCandidate = { id: string; fullName: string; email: string | null };

const assertRecordRole = (user: UserSession) => {
  if (!canUseRecords(user)) throw new Error('not_allowed');
};

export const auditPatientDirectoryAccess = async (user: UserSession, requestId?: string) => {
  assertRecordRole(user);
  await audit({ userId: user.sub, email: user.email, requestId, requestPath: '/admin/clienten' }, 'patient.directory_viewed', 'patient_directory', user.sub, { scope: isOwner(user) ? 'all' : 'assigned' });
};

const hasPatientAccess = async (user: UserSession, patientId: string) => {
  if (isOwner(user)) return true;
  if (!canUseRecords(user)) return false;
  const { data, error } = await getSupabaseAdmin().from('patient_assignments').select('id').eq('patient_id', patientId).eq('user_id', user.sub).is('ended_at', null).maybeSingle();
  fail(error);
  return Boolean(data);
};

export const getPatientReference = async (user: UserSession, patientId: string, requestId?: string): Promise<PatientReference | null> => {
  assertRecordRole(user);
  if (!uuidPattern.test(patientId) || !(await hasPatientAccess(user, patientId))) return null;
  const { data, error } = await getSupabaseAdmin().from('patients').select('id,full_name,status').eq('id', patientId).maybeSingle();
  fail(error);
  if (!data) return null;
  await audit({ userId: user.sub, email: user.email, requestId, requestPath: '/admin/clienten' }, 'patient.reference_viewed', 'patient', patientId, { status: String(data.status) });
  return { id: String(data.id), fullName: String(data.full_name), status: String(data.status) as PatientStatus };
};

export const getPatientForCustomerAccount = async (user: UserSession, customerUserId: string): Promise<PatientReference | null> => {
  if (!isOwner(user) || !uuidPattern.test(customerUserId)) return null;
  const { data, error } = await getSupabaseAdmin().from('patients').select('id,full_name,status').eq('customer_user_id', customerUserId).maybeSingle();
  fail(error);
  return data ? { id: String(data.id), fullName: String(data.full_name), status: String(data.status) as PatientStatus } : null;
};

export const listUnlinkedCustomerAccounts = async (user: UserSession, search = ''): Promise<CustomerAccountCandidate[]> => {
  if (!isOwner(user)) return [];
  const term = search.trim().slice(0, 80);
  const client = getSupabaseAdmin();
  const { data, error } = term
    ? await client.rpc('search_unlinked_customer_accounts', { p_search: term })
    : await client.from('patient_customer_candidates').select('id,full_name,email').order('full_name').limit(100);
  fail(error);
  const rows = (data || []) as Row[];
  return rows.sort((a, b) => String(a.full_name).localeCompare(String(b.full_name), 'nl')).map((row) => ({
    id: String(row.id), fullName: String(row.full_name || 'Naam ontbreekt'), email: row.email ? String(row.email) : null,
  }));
};

const assertPatientAccess = async (user: UserSession, patientId: string) => {
  if (!uuidPattern.test(patientId) || !(await hasPatientAccess(user, patientId))) throw new Error('not_found');
};

const accessiblePatientIds = async (user: UserSession) => {
  if (isOwner(user)) return null;
  if (!canUseRecords(user)) throw new Error('not_allowed');
  const { data, error } = await getSupabaseAdmin().from('patient_assignments').select('patient_id').eq('user_id', user.sub).is('ended_at', null);
  fail(error);
  return [...new Set(((data || []) as Row[]).map((row) => String(row.patient_id)))];
};

type DirectoryPage = { items: PatientDirectoryItem[]; total: number; page: number; pages: number };

export async function listPatientRecords(user: UserSession, search = '', status: PatientStatus | 'all' = 'active',
    sort = 'original', requested: unknown = 1): Promise<DirectoryPage> {
  assertRecordRole(user);
  const number = Number(requested);
  const {data,error} = await getSupabaseAdmin().rpc('patient_directory_page', {
    p_actor: user.sub, p_search: normalizeName(search).slice(0,80), p_status: status,
    p_sort: ['next','latest','name'].includes(sort) ? sort : 'original',
    p_page: Number.isSafeInteger(number) && number>0 ? Math.min(number,1000000) : 1,
  });
  fail(error);
  if (!Array.isArray(data?.items)) throw new Error('directory_unavailable');
  return data as DirectoryPage;
}

export async function bookingPatientMatches(user: UserSession, booking: PatientSourceBooking) {
  const email = normalizeEmail(booking.clientEmail);
  const matches: Pick<PatientDirectoryItem, 'id' | 'fullName' | 'email'>[] = [];
  if (!email || booking.patientId) return matches;
  // Keep the directory's access checks. A shared email or a long prefix can span pages.
  for (let page = 1; ; page++) {
    const result = await listPatientRecords(user, email, 'active', 'original', page);
    if (result.page < page) break;
    for (const client of result.items) {
      if (normalizeEmail(client.email) !== email) continue;
      if (client.customerUserId && client.customerUserId !== booking.customerUserId) continue;
      matches.push({ id: client.id, fullName: client.fullName, email: client.email });
    }
    if (page >= result.pages) break;
  }
  return matches;
}

const loadAssignments = async (patientId: string, showHistory: boolean): Promise<PatientAssignment[]> => {
  let query = getSupabaseAdmin().from('patient_assignments').select('id,user_id,assigned_at,ended_at').eq('patient_id', patientId).order('assigned_at', { ascending: false });
  if (!showHistory) query = query.is('ended_at', null);
  const { data, error } = await query;
  fail(error);
  const rows = (data || []) as Row[]; const userIds = [...new Set(rows.map((row) => String(row.user_id)))];
  const { data: profiles, error: profileError } = userIds.length ? await getSupabaseAdmin().from('profiles').select('id,full_name').in('id', userIds) : { data: [], error: null };
  fail(profileError);
  const names = new Map(((profiles || []) as Row[]).map((row) => [String(row.id), String(row.full_name || 'Medewerker')]));
  return rows.map((row) => ({ id: String(row.id), userId: String(row.user_id), name: names.get(String(row.user_id)) || 'Medewerker', assignedAt: String(row.assigned_at), endedAt: row.ended_at ? String(row.ended_at) : null }));
};

export const getPatientDetail = async (user: UserSession, patientId: string, historyNoteId = '', requestId?: string, requestedNotePage = 1, requestedBookingPage = 1, bookingStatus = '', bookingFrom = '', bookingTo = '', focusedDraftId = '', loadNotes = true): Promise<PatientDetail | null> => {
  assertRecordRole(user);
  if (!uuidPattern.test(patientId) || !(await hasPatientAccess(user, patientId))) return null;
  const client = getSupabaseAdmin();
  const { data: patient, error: patientError } = await client.from('patients').select('*').eq('id', patientId).maybeSingle();
  fail(patientError);
  if (!patient) return null;
  const { count: noteCount, error: noteCountError } = await client.from('patient_notes').select('id', { count: 'exact', head: true }).eq('patient_id', patientId);
  fail(noteCountError);
  const totalNoteCount = noteCount || 0;
  const notePageCount = Math.max(1, Math.ceil(totalNoteCount / 50));
  const notePage = Math.min(notePageCount, Math.max(1, Number.isInteger(requestedNotePage) ? requestedNotePage : 1));
  const filterBookings = (query: any) => {
    query=query.eq('patient_id',patientId);
    if (['pending','confirmed','completed','no_show','cancelled','declined'].includes(bookingStatus)) query=query.eq('status',bookingStatus);
    if (/^\d{4}-\d{2}-\d{2}$/.test(bookingFrom)) query=query.gte('starts_at',fromBrusselsLocalInput(`${bookingFrom}T00:00`));
    if (/^\d{4}-\d{2}-\d{2}$/.test(bookingTo)) query=query.lt('starts_at',fromBrusselsLocalInput(`${new Date(Date.parse(`${bookingTo}T12:00:00Z`)+86400000).toISOString().slice(0,10)}T00:00`));
    return query;
  };
  const filteredCount=await filterBookings(client.from('bookings').select('id',{count:'exact',head:true}));fail(filteredCount.error);
  const bookingPageCount=Math.max(1,Math.ceil((filteredCount.count||0)/50));
  const bookingPage=Math.min(bookingPageCount,Math.max(1,Number.isInteger(requestedBookingPage)?requestedBookingPage:1));
  const [{ data: noteRows, error: noteError }, { data: bookingRows, error: bookingError }, assignments, bookingCountResult] = await Promise.all([
    loadNotes ? client.from('patient_notes_current').select('id,booking_id,note_type,occurred_at,status,current_version,created_by,created_at,updated_at,finalized_at,corrects_note_id,title,body,body_document,version_created_at').eq('patient_id', patientId).order('occurred_at', { ascending: false }).order('created_at', { ascending: false }).range((notePage - 1) * 50, notePage * 50 - 1) : Promise.resolve({data: [], error: null}),
    filterBookings(client.from('bookings').select('id,appointment_name,starts_at,ends_at,status,cancellation_category,no_show_billing,practitioners(name)')).order('starts_at', { ascending: false }).order('id').range((bookingPage-1)*50,bookingPage*50-1),
    loadAssignments(patientId, isOwner(user)),
    client.from('bookings').select('id', { count: 'exact', head: true }).eq('patient_id', patientId),
  ]);
  fail(noteError); fail(bookingError); fail(bookingCountResult.error);
  const rawNotes = (noteRows || []) as Row[];
  // A workday task must remain reachable even when its draft is on an older page.
  if (loadNotes && uuidPattern.test(focusedDraftId) && !rawNotes.some(note => note.id === focusedDraftId)) {
    const query = client.from('patient_notes_current').select('id,booking_id,note_type,occurred_at,status,current_version,created_by,created_at,updated_at,finalized_at,corrects_note_id,title,body,body_document,version_created_at').eq('patient_id', patientId).eq('id', focusedDraftId);
    const { data, error } = await query.maybeSingle();
    fail(error);
    if (data) rawNotes.unshift(data);
  }
  const noteIds = rawNotes.map((row) => String(row.id));
  let versionRows: Row[] = [];
  if (historyNoteId && noteIds.includes(historyNoteId)) {
    const { data, error } = await client.from('patient_note_versions').select('note_id,version_number,title,body,body_document,created_by,created_at').eq('note_id', historyNoteId).order('version_number', { ascending: false }).limit(50);
    fail(error); versionRows = (data || []) as Row[];
  }
  const correctedNoteIds = [...new Set(rawNotes.map((row) => row.corrects_note_id ? String(row.corrects_note_id) : '').filter(Boolean))];
  let correctedNoteTitles = new Map<string, string>();
  if (correctedNoteIds.length) {
    const { data, error } = await client.from('patient_notes_current').select('id,title').eq('patient_id', patientId).in('id', correctedNoteIds);
    fail(error);
    correctedNoteTitles = new Map(((data || []) as Row[]).map((row) => [String(row.id), String(row.title)]));
  }
  const versionHistory = new Map<string, PatientNoteVersion[]>();
  versionRows.forEach((row) => versionHistory.set(String(row.note_id), [...(versionHistory.get(String(row.note_id)) || []), {
    versionNumber: Number(row.version_number), title: String(row.title), body: String(row.body), document: row.body_document || null, createdBy: row.created_by ? String(row.created_by) : null, createdAt: String(row.created_at),
  }]));
  const notes: PatientNote[] = rawNotes.map((row) => ({
    id: String(row.id), bookingId: row.booking_id ? String(row.booking_id) : null, type: String(row.note_type) as NoteType,
    occurredAt: String(row.occurred_at), status: String(row.status) as NoteStatus, currentVersion: Number(row.current_version),
    createdBy: row.created_by ? String(row.created_by) : null, createdAt: String(row.created_at), updatedAt: String(row.updated_at),
    finalizedAt: row.finalized_at ? String(row.finalized_at) : null, correctsNoteId: row.corrects_note_id ? String(row.corrects_note_id) : null,
    correctsNoteTitle: row.corrects_note_id ? correctedNoteTitles.get(String(row.corrects_note_id)) || null : null,
    current: { versionNumber: Number(row.current_version), title: String(row.title), body: String(row.body), document: row.body_document || null, createdBy: row.created_by ? String(row.created_by) : null, createdAt: String(row.version_created_at) },
    versions: versionHistory.get(String(row.id)) || [],
  }));
  const bookings: PatientBooking[] = ((bookingRows || []) as Row[]).map((row) => ({ id: String(row.id), appointmentName:String(row.appointment_name||'Afspraaktype nog te bepalen'), startsAt: String(row.starts_at), endsAt: String(row.ends_at), cancellationCategory: String(row.cancellation_category || 'unknown'), noShowBilling: String(row.no_show_billing || 'unreviewed'), status: String(row.status), practitionerName: String(row.practitioners?.name || 'Professional') }));
  let linkableBookings: PatientBooking[] = [];
  const practitionerId = user.practitionerId;
  if (patient.status === 'active' && (isOwner(user) || practitionerId)) {
    let query = client.from('bookings').select('id,customer_user_id,starts_at,ends_at,status,cancellation_category,no_show_billing,practitioners(name)').is('patient_id', null).in('status', ['confirmed', 'completed', 'no_show']).order('starts_at', { ascending: false }).limit(100);
    if (!isOwner(user)) query = query.eq('practitioner_id', practitionerId);
    if (patient.customer_user_id) query = query.eq('customer_user_id', patient.customer_user_id);
    else if (patient.email) query = query.eq('client_email', patient.email);
    else query = query.is('customer_user_id', null).eq('client_name', patient.full_name);
    const result = await query; fail(result.error);
    linkableBookings = ((result.data || []) as Row[]).map((row) => ({ id: String(row.id), appointmentName:String(row.appointment_name||'Afspraaktype nog te bepalen'), startsAt: String(row.starts_at), endsAt: String(row.ends_at), cancellationCategory: String(row.cancellation_category || 'unknown'), noShowBilling: String(row.no_show_billing || 'unreviewed'), status: String(row.status), practitionerName: String(row.practitioners?.name || 'Professional') }));
  }
  let linkedCustomer: PatientDetail['linkedCustomer'] = null;
  if (patient.customer_user_id) {
    const { data, error } = await client.from('profiles').select('id,full_name').eq('id', patient.customer_user_id).maybeSingle();
    fail(error); if (data) linkedCustomer = { id: String(data.id), fullName: String(data.full_name || 'Klantaccount') };
  }
  await audit({ userId: user.sub, email: user.email, requestId, requestPath: `/admin/clienten/${patientId}` }, 'patient.dossier_viewed', 'patient', patientId, { status: String(patient.status) });
  return {
    details:Object.fromEntries(patientFields.map(([key])=>[key,patient[key]||''])) as PatientDetails, bookingPage,bookingPageCount,bookingFilterCount:filteredCount.count||0,
    id: String(patient.id), fullName: String(patient.full_name), email: patient.email ? String(patient.email) : null,
    customerUserId: patient.customer_user_id ? String(patient.customer_user_id) : null, status: String(patient.status) as PatientStatus,
    createdAt: String(patient.created_at), updatedAt: String(patient.updated_at), canManageAssignments: isOwner(user), canArchive: isOwner(user),
    assignments, notes, bookings, noteCount: totalNoteCount, notePage, notePageCount, bookingCount: bookingCountResult.count || 0, linkableBookings, linkedCustomer,
  };
};

export const getPatientStaff = async (): Promise<PatientStaffMember[]> => {
  const { data: roles, error: roleError } = await getSupabaseAdmin().from('user_roles').select('user_id,role').in('role', ['super_admin', 'employee', 'practitioner']);
  fail(roleError);
  const roleMap = new Map<string, string[]>();
  ((roles || []) as Row[]).forEach((row) => roleMap.set(String(row.user_id), [...(roleMap.get(String(row.user_id)) || []), String(row.role)]));
  const ids = [...roleMap.keys()]; if (!ids.length) return [];
  const { data: profiles, error } = await getSupabaseAdmin().from('profiles').select('id,full_name').in('id', ids).order('full_name');
  fail(error);
  return ((profiles || []) as Row[]).map((row) => ({ id: String(row.id), name: String(row.full_name || 'Medewerker'), roles: roleMap.get(String(row.id)) || [] }));
};

export const getBookingForPatientCreation = async (user: UserSession, bookingId: string): Promise<PatientSourceBooking | null> => {
  assertRecordRole(user);
  if (!uuidPattern.test(bookingId)) return null;
  let query = getSupabaseAdmin().from('bookings').select('id,patient_id,customer_user_id,client_name,client_email,starts_at,status,practitioner_id,practitioners(name)').eq('id', bookingId);
  if (!isOwner(user)) {
    if (!user.practitionerId) return null;
    query = query.eq('practitioner_id', user.practitionerId);
  }
  const { data, error } = await query.maybeSingle();
  fail(error);
  if (!data || !['confirmed', 'completed', 'no_show'].includes(String(data.status))) return null;
  return { id: String(data.id), patientId: data.patient_id ? String(data.patient_id) : null, customerUserId: data.customer_user_id ? String(data.customer_user_id) : null, clientName: String(data.client_name), clientEmail: String(data.client_email), startsAt: String(data.starts_at), status: String(data.status), practitionerName: String((data as Row).practitioners?.name || 'Professional') };
};

export const createPatient = async (input: { firstName: unknown; lastName: unknown; email: unknown; assigneeUserId: unknown; details?: Record<string, unknown> }, user: UserSession, actor: AuditActor) => {
  assertRecordRole(user);
  const firstName = String(input.firstName || '').trim(), lastName = String(input.lastName || '').trim();
  if (!firstName || !lastName || firstName.length > 60 || lastName.length > 60) throw new Error('invalid_input');
  const fullName = `${firstName} ${lastName}`; const email = normalizeEmail(input.email);
  if (fullName.length < 2 || fullName.length > 120 || (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))) throw new Error('invalid_input');
  const details = parsePatientDetails({...input.details, first_name: firstName, last_name: lastName, email: email || ''});
  const assignee = normalizeName(input.assigneeUserId) || null;
  if (assignee && !uuidPattern.test(assignee)) throw new Error('invalid_input');
  if (!isOwner(user) && assignee && assignee !== user.sub) throw new Error('not_allowed');
  const { data, error } = await getSupabaseAdmin().rpc('create_patient_with_details', { p_actor_user_id: user.sub, p_details: details, p_assignee_user_id: assignee, p_request_id: actor.requestId || null });
  fail(error); const id = String(data);
  return id;
};

export const createPatientFromBooking = async (bookingId: string, user: UserSession, actor: AuditActor) => {
  assertRecordRole(user);
  if (!uuidPattern.test(bookingId)) throw new Error('invalid_input');
  const { data, error } = await getSupabaseAdmin().rpc('create_patient_from_booking', { p_actor_user_id: user.sub, p_booking_id: bookingId, p_request_id: actor.requestId || null });
  fail(error); const id = String(data);
  return id;
};

export const createPatientNote = async (input: { submissionId: string; patientId: string; bookingId: string | null; type: NoteType; occurredAt: string; title: unknown; body: unknown; document?: unknown; status: NoteStatus; correctsNoteId: string | null }, user: UserSession, actor: AuditActor) => {
  assertRecordRole(user); await assertPatientAccess(user, input.patientId);
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const { body, document } = validatedNoteContent(input.body, input.document);
  const occurred = parseBrusselsDateTime(input.occurredAt);
  if (!noteTypes.includes(input.type) || title.length < 2 || title.length > 120 || body.length < 1 || body.length > 20000 || !Number.isFinite(occurred.getTime()) || (input.bookingId && !uuidPattern.test(input.bookingId)) || (input.correctsNoteId && !uuidPattern.test(input.correctsNoteId)) || !['draft', 'final'].includes(input.status)) throw new Error('invalid_input');
  if (input.correctsNoteId && input.type !== 'correction') throw new Error('invalid_input');
  if (!uuidPattern.test(input.submissionId)) throw new Error('invalid_note_submission');
  const { data, error } = await getSupabaseAdmin().rpc('save_patient_note_once', {
    p_submission_id: input.submissionId,
    p_actor_user_id: user.sub, p_patient_id: input.patientId, p_booking_id: input.bookingId, p_note_type: input.type,
    p_occurred_at: occurred.toISOString(), p_title: title, p_body: body, p_body_document: document, p_finalize: input.status === 'final', p_corrects_note_id: input.correctsNoteId, p_request_id: actor.requestId || null,
  });
  fail(error);
  if (!uuidPattern.test(data?.note_id) || data.version !== 1) throw new Error('note_unconfirmed');
  return String(data.note_id);
};

export const savePatientNoteVersion = async (input: { submissionId: string; noteId: string; patientId: string; expectedVersion: number; title: unknown; body: unknown; document?: unknown; finalize: boolean }, user: UserSession, actor: AuditActor) => {
  assertRecordRole(user);
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const { body, document } = validatedNoteContent(input.body, input.document);
  if (!uuidPattern.test(input.noteId) || !uuidPattern.test(input.patientId) || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1 || title.length < 2 || title.length > 120 || body.length < 1 || body.length > 20000) throw new Error('invalid_input');
  if (!uuidPattern.test(input.submissionId)) throw new Error('invalid_note_submission');
  const { data, error } = await getSupabaseAdmin().rpc('save_patient_note_once', {
    p_submission_id: input.submissionId, p_patient_id: input.patientId,
    p_actor_user_id: user.sub, p_note_id: input.noteId, p_expected_version: input.expectedVersion, p_title: title, p_body: body, p_body_document: document, p_finalize: input.finalize, p_request_id: actor.requestId || null,
  });
  fail(error);
  if (data?.note_id !== input.noteId || data.version !== input.expectedVersion + 1) throw new Error('note_unconfirmed');
  return { patientId: input.patientId, version: Number(data.version), status: input.finalize ? 'final' as const : 'draft' as const };
};

export const linkPatientBooking = async (patientId: string, bookingId: string, user: UserSession, actor: AuditActor) => {
  assertRecordRole(user); await assertPatientAccess(user, patientId);
  if (!uuidPattern.test(bookingId)) throw new Error('invalid_input');
  const { error } = await getSupabaseAdmin().rpc('link_patient_booking', { p_actor_user_id: user.sub, p_patient_id: patientId, p_booking_id: bookingId, p_request_id: actor.requestId || null });
  fail(error);
};

export const changePatientAssignment = async (input: { patientId: string; assigneeUserId: string; assign: boolean }, user: UserSession, actor: AuditActor) => {
  if (!isOwner(user) || !uuidPattern.test(input.patientId) || !uuidPattern.test(input.assigneeUserId)) throw new Error('not_allowed');
  const { error } = await getSupabaseAdmin().rpc('change_patient_assignment', { p_actor_user_id: user.sub, p_patient_id: input.patientId, p_assignee_user_id: input.assigneeUserId, p_assign: input.assign, p_request_id: actor.requestId || null });
  fail(error);
};

export const archivePatient = async (patientId: string, user: UserSession, actor: AuditActor, archived = true) => {
  if (!isOwner(user) || !uuidPattern.test(patientId)) throw new Error('not_allowed');
  const { error } = await getSupabaseAdmin().rpc('archive_patient_record', { p_actor_user_id: user.sub, p_patient_id: patientId, p_archive: archived, p_request_id: actor.requestId || null });
  fail(error);
};

export const getPatientByNote = async (noteId: string, user: UserSession) => {
  assertRecordRole(user);
  if (!uuidPattern.test(noteId)) return null;
  const { data, error } = await getSupabaseAdmin().from('patient_notes').select('id,patient_id,created_by,status,current_version').eq('id', noteId).maybeSingle();
  fail(error); if (!data || !(await hasPatientAccess(user, String(data.patient_id)))) return null;
  return { id: String(data.id), patientId: String(data.patient_id), createdBy: data.created_by ? String(data.created_by) : null, status: String(data.status) as NoteStatus, currentVersion: Number(data.current_version) };
};

export const noteTypeLabels: Record<NoteType, string> = { intake: 'Intake', session: 'Sessieverslag', follow_up: 'Opvolging', other: 'Overig', correction: 'Aanvulling/correctie' };

// Resolve the selected appointment independently of the paginated history.
export const getBookingForNote = async (user: UserSession, patientId: string, bookingId: string): Promise<PatientBooking | null> => {
  assertRecordRole(user);
  await assertPatientAccess(user, patientId);
  if (!uuidPattern.test(bookingId)) return null;
  const { data, error } = await getSupabaseAdmin().from('bookings').select('id,starts_at,ends_at,status,cancellation_category,no_show_billing,appointment_name').eq('id', bookingId).eq('patient_id', patientId).maybeSingle();
  fail(error);
  return data ? { id: data.id, startsAt: data.starts_at, endsAt: data.ends_at, status: data.status, appointmentName: data.appointment_name, practitionerName: '' } : null;
};

// The work queue reads metadata only, within the same assigned-patient scope as dossiers.
export const getPracticeNoteTasks = async (user: UserSession, requestId?: string) => {
  await auditPatientDirectoryAccess(user, requestId);
  const scope = await accessiblePatientIds(user);
  const patients: { id: string; fullName: string }[] = [];
  for (let page = 0; ; page += 1) {
    if (scope && !scope.length) break;
    let query = getSupabaseAdmin().from('patients').select('id,full_name').eq('status', 'active').order('id').range(page * 1000, (page + 1) * 1000 - 1);
    if (scope) query = query.in('id', scope);
    const { data, error } = await query;
    fail(error);
    patients.push(...(data || []).map(patient => ({ id: patient.id, fullName: patient.full_name })));
    if (!data || data.length < 1000) break;
  }
  const notes: { id: string; patient_id: string; booking_id: string | null; status: string; created_by: string | null }[] = [];
  for (let offset = 0; offset < patients.length; offset += 100) {
    const ids = patients.slice(offset, offset + 100).map(patient => patient.id);
    for (let page = 0; ; page += 1) {
      const { data, error } = await getSupabaseAdmin().from('patient_notes').select('id,patient_id,booking_id,status,created_by').in('patient_id', ids).order('id').range(page * 1000, (page + 1) * 1000 - 1);
      fail(error);
      notes.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
  }
  return { patients, notes };
};
