import {ADMIN_MAIL_QUEUES, ADMIN_MAIL_STATES, mailPageOrder, mailTitle, type AdminMailStatus} from '../adminMail';
import {readAdminPage} from '../adminPagination';
import {bookingMailContent} from '../bookingMailContent';
import {getSupabaseAdmin} from '../supabase/server';
import {redactPrivateLinks} from './saveCopy';
import {check, oneLine, uuid, validAddress} from './validation';

export type AutomaticMail = {
  id:string; queue:string; title:string; category:string; status:AdminMailStatus; attempts:number;
  created_at:string; sent_at:string|null; next_attempt_at:string|null; lease_until:string|null;
  recipient_email:string|null; recipient_name:string|null; client_name:string|null; recipient_source:string|null;
  hasCopy:boolean; skipped:boolean; issue:'recipient_changed'|'lease_expired'|'not_configured'|'other'|null;
};
export type AutomaticPage = {
  items:AutomaticMail[]; total:number; page:number; pages:number; pageSize:number;
  categories:{table:string; label:string}[];
};
type Row = Omit<AutomaticMail,'title'|'category'|'status'|'skipped'|'issue'|'hasCopy'> & {
  kind:string; display_status:AdminMailStatus; diagnosis_code:string|null; completion_outcome:string|null;
};

const categories = ADMIN_MAIL_QUEUES.map(({table,label}) => ({table,label}));
const states = ADMIN_MAIL_STATES.map(state => state.value);
const searchFields = ['recipient_email','recipient_name','client_name'];

// imatch keeps %, _ and * literal after escaping regex syntax. The OR expression
// also needs PostgREST quoting (double quotes and backslashes) around each value.
const literal = (text:string) => text.replace(/[.*+?^$(){}|[\]\\]/g,'\\$&');

function issue(row:Row):AutomaticMail['issue'] {
  if (row.display_status !== 'failed' && row.display_status !== 'pending') return null;
  switch (row.diagnosis_code) {
    case 'recipient_changed': case 'lease_expired': return row.diagnosis_code;
    case 'smtp_not_configured': case 'mail_not_configured': return 'not_configured';
    default: return row.diagnosis_code || row.display_status === 'failed' ? 'other' : null;
  }
}

function item(row:Row, hasCopy:boolean):AutomaticMail {
  const status = row.display_status;
  return {
    id:row.id, queue:row.queue, title:mailTitle(row.queue,row.kind),
    category:categories.find(category => category.table === row.queue)!.label,
    status, hasCopy, attempts:row.attempts, created_at:row.created_at,
    // Some skipped jobs have a completion date in sent_at but were never sent.
    sent_at:status === 'sent' ? row.sent_at : null,
    next_attempt_at:status === 'pending' ? row.next_attempt_at : null,
    lease_until:status === 'sending' ? row.lease_until : null,
    recipient_email:row.recipient_email, recipient_name:row.recipient_name,
    client_name:row.client_name, recipient_source:row.recipient_source,
    skipped:row.completion_outcome === 'skipped', issue:issue(row),
  };
}

export async function automaticMail(input:Record<string,unknown>):Promise<AutomaticPage> {
  const {status,queue,search,contact,page} = input;
  check(typeof status === 'string' && (status === 'all' || states.some(value => value === status)));
  check(queue === '' || categories.some(category => category.table === queue));
  check(typeof search === 'string' && oneLine(search,254));
  check(contact === undefined || (typeof contact === 'string' && validAddress(contact)));
  check(typeof page === 'number' && Number.isSafeInteger(page) && page >= 1 && page <= 100000);

  const {column,ascending} = mailPageOrder(status);
  const term = search.trim();
  const results = await readAdminPage<Row>((start,end) => {
    let query = getSupabaseAdmin().from('admin_mail_overview')
      .select('id,queue,kind,display_status,attempts,created_at,sent_at,next_attempt_at,lease_until,diagnosis_code,completion_outcome,recipient_email,recipient_name,client_name,recipient_source',{count:'exact'});
    query = queue ? query.eq('queue',queue) : query.in('queue',categories.map(category => category.table));
    query = status === 'all' ? query.in('display_status',states) : query.eq('display_status',status);
    if (contact) query = query.regexIMatch('recipient_email','^'+literal(contact)+'$');
    if (term) {
      const value = JSON.stringify(literal(term));
      query = query.or(searchFields.map(field => field+'.imatch.'+value).join(','));
    }
    return query.order(column,{ascending}).order('queue').order('id').range(start,end);
  },page);
  const ids = results.items.filter(row => row.display_status === 'sent').map(row => row.id);
  const copies = new Set<string>();
  if (ids.length) {
    const {data,error} = await getSupabaseAdmin().from('mailbox_sent_copies')
      .select('queue,job_id').in('job_id',ids).gte('created_at',cutoff());
    if (error) throw error;
    for (const copy of data) copies.add(copy.queue+':'+copy.job_id);
  }
  return {...results,items:results.items.map(row =>
    item(row,row.display_status === 'sent' && copies.has(row.queue+':'+row.id))),categories};
}

const cutoff = () => new Date(Date.now() - 365 * 86400000).toISOString();

export async function sentCopy(queue:unknown,id:unknown) {
  check(typeof id === 'string' && uuid.test(id));
  check(typeof queue === 'string' && categories.some(category => category.table === queue));
  const db = getSupabaseAdmin();
  const missing = 'Deze verzendkopie is niet meer beschikbaar.';
  const job = await db.from('admin_mail_overview').select('id').eq('id',id)
    .eq('queue',queue).eq('display_status','sent').maybeSingle();
  if (job.error) throw job.error;
  check(job.data,missing);
  const {data,error} = await db.from('mailbox_sent_copies')
    .select('subject,body,hidden_links,attachment_name,attachment_text')
    .eq('queue',queue).eq('job_id',id).gte('created_at',cutoff()).maybeSingle();
  if (error) throw error;
  check(data,missing);
  return {subject:data.subject,text:data.body,hiddenLinks:data.hidden_links,
    attachment:data.attachment_name ? {name:data.attachment_name,text:data.attachment_text} : undefined};
}

// Only booking mail has a self-contained snapshot and a renderer with no side effects.
// Render on demand, without calling a worker or generating any personal access links.
export async function bookingExample(id:unknown) {
  check(typeof id === 'string' && uuid.test(id));
  const {data,error} = await getSupabaseAdmin().from('booking_mail_jobs')
    .select('kind,payload').eq('id',id).in('status',['sent','pending']).maybeSingle();
  if (error) throw error;
  const payload = data?.payload;
  check(data && ['confirmation','reminder','cancelled','rescheduled'].includes(data.kind)
    && payload && ['name','appointment','practitioner','channel','startsAt','endsAt'].every(key => typeof payload[key] === 'string')
    && Number.isFinite(Date.parse(payload.startsAt)) && Number.isFinite(Date.parse(payload.endsAt)),
    'Voor deze afspraakmail is er geen voorbeeld meer beschikbaar.');
  const {subject,text} = bookingMailContent(data.kind,payload,import.meta.env.PUBLIC_SITE_URL);
  return {subject:redactPrivateLinks(subject),text:redactPrivateLinks(text).replace(/https?:\/\/\S+/gi,'').replace(/\n{3,}/g,'\n\n')};
}
