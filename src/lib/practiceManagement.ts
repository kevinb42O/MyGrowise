import {getSupabaseAdmin} from './supabase/server';
import {fail} from './appointmentCatalog';
export async function loadPracticeManagement(){
 const db=getSupabaseAdmin();
 const results=await Promise.all([db.from('appointment_types').select('*').order('name'),db.from('treatment_groups').select('*').order('name'),db.from('practitioner_appointment_types').select('*').is('location_id',null),db.from('practitioners').select('*,practitioner_settings(*)').order('name'),db.from('availability_rules').select('practitioner_id,weekday,start_time,end_time').order('weekday').order('start_time'),db.from('user_roles').select('user_id,role').in('role',['employee','practitioner','super_admin'])]);
 results.forEach(r=>fail(r.error));
 const ids=[...new Set((results[5].data||[]).map((r:any)=>r.user_id))];
 const staff=ids.length?await db.from('profiles').select('id,full_name').in('id',ids):{data:[],error:null};fail(staff.error);
 return {types:results[0].data||[],groups:results[1].data||[],offers:results[2].data||[],practitioners:results[3].data||[],rules:results[4].data||[],staff:staff.data||[]};
}

export function appointmentTypeInput(form: FormData) {
  const field = (key: string) => String(form.get(key) || '').trim();
  return {
    id: field('id'), name: field('name'), color: field('color'),
    group_id: field('group_id'), group_name: field('group_name'),
    session_kind: field('session_kind'), channel: field('channel'), location: field('location'),
    duration_minutes: Number(form.get('duration_minutes')), active: form.has('active'),
    offers: form.getAll('practitioner_id').map(id => {
      const duration = field(`duration_${id}`);
      return {
        practitioner_id: String(id),
        duration_minutes: duration ? String(Number(duration)) : '',
        bookable: form.has(`bookable_${id}`),
      };
    }),
  };
}

const validDuration = (duration: number) =>
  Number.isInteger(duration) && duration >= 15 && duration <= 240 && duration % 5 === 0;

export function appointmentTypeProblem(input: ReturnType<typeof appointmentTypeInput>) {
  if (input.name.length < 2 || input.name.length > 120) return 'Vul een naam van 2 tot 120 tekens in.';
  if (!input.group_id && (input.group_name.length < 2 || input.group_name.length > 80)) {
    return 'Kies een bestaande behandelgroep of geef de nieuwe groep een naam van 2 tot 80 tekens.';
  }
  if (!/^#[0-9a-f]{6}$/i.test(input.color)) return 'Kies een geldige kleur voor de behandelgroep.';
  if (!validDuration(input.duration_minutes) || input.offers.some(o => o.duration_minutes && !validDuration(Number(o.duration_minutes)))) {
    return 'Kies voor elke duur 15 tot 240 minuten in stappen van 5.';
  }
  if (!['intake', 'follow_up', 'other'].includes(input.session_kind) || !['online', 'in_person'].includes(input.channel)) {
    return 'Kies een soort afspraak en een uitvoeringsvorm.';
  }
  if (input.location.length > 200) return 'Gebruik maximaal 200 tekens voor de locatie.';
  return '';
}

type SaveError = { code?: string; message?: string };
const duplicateGroup = (error: SaveError) =>
  error.code === '23505' && error.message?.includes('treatment_groups_name_key');

export async function saveAppointmentType(actor: string, input: ReturnType<typeof appointmentTypeInput>) {
  const db = getSupabaseAdmin();
  const save = (data: typeof input) => db.rpc('save_appointment_type', { p_actor: actor, p_data: data });
  const { error } = await save(input);
  if (!error || !duplicateGroup(error) || !input.id || input.group_id) return error;

  // A retry can find the new group already committed. Only reuse it if it
  // belongs to the exact type from this form, never on a name match alone.
  const { data: previous } = await db.from('appointment_types')
    .select('treatment_group_id,treatment_groups!inner(name)')
    .eq('id', input.id).eq('treatment_groups.name', input.group_name).maybeSingle();
  if (!previous) return error;
  return (await save({ ...input, group_id: previous.treatment_group_id })).error;
}

export function appointmentTypeSaveError(error: SaveError) {
  if (error.message?.includes('used_type_identity_change')) {
    return 'Maak een nieuw afspraaktype aan om de behandeling, soort of uitvoeringsvorm van een al gebruikt type te veranderen.';
  }
  if (error.message?.includes('invalid_group')) return 'Deze behandelgroep bestaat niet meer. Kies een andere groep.';
  if (duplicateGroup(error)) {
    return 'Deze behandelgroep bestaat al. Kies de groep in de lijst bij Behandeling.';
  }
  if (error.code === '42501') return 'Je hebt geen toegang om afspraaktypes te beheren. Neem contact op met de beheerder.';
  if (error.code === '23503') return 'Een gekozen therapeut of behandelgroep bestaat niet meer. Controleer je selectie.';
  return 'We konden het opslaan niet bevestigen. Controleer de lijst met afspraaktypes voordat je opnieuw opslaat.';
}
