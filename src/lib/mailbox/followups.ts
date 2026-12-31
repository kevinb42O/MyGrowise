import {getSupabaseAdmin} from '../supabase/server';
import {reminderKey, type Header} from './types';

export async function fillDates(actor:string, mails:Header[]) {
  const keys = [...new Set(mails.filter(mail => mail.flagged).flatMap(mail => mail[reminderKey] || []))];
  const dates = new Map<string,string>();
  for (let i=0; i<keys.length; i+=50) {
    const {data,error} = await getSupabaseAdmin().from('mailbox_followups')
      .select('message_key,due_on').eq('actor',actor).in('message_key',keys.slice(i,i+50));
    if (error) throw error;
    for (const row of data) dates.set(row.message_key,row.due_on);
  }
  for (const mail of mails) {
    if (mail.flagged) mail.followUp = dates.get(mail[reminderKey] || '');
  }
}

export async function saveDate(actor:string, key:string, date:string|null) {
  const table = getSupabaseAdmin().from('mailbox_followups');
  const {error} = await (date
    ? table.upsert({actor,message_key:key,due_on:date},{onConflict:'actor,message_key'})
    : table.delete().eq('actor',actor).eq('message_key',key));
  if (error) throw error;
}
