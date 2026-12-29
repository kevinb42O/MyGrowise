import type {UserSession} from './adminAuth';
import {captureMail,sendWebsiteEmail} from './commerce/websiteMail';
import {definitiveFailure,practiceReplyTo} from './practiceMail';
import {getSupabaseAdmin} from './supabase/server';
import {transferMessage,usableTransferAddress} from './transferMail';

type Outcome = 'sent' | 'failed' | 'unknown';
export type TransferRecipient = {
  patient_id:string;
  status:'pending'|'sending'|'skipped'|Outcome;
  changed_at:string;
  address_changed:boolean;
};
export type TransferDelivery = {revision:number; started_at:string; recipients:TransferRecipient[]};

function replyAddress() {
  // A local preview must never use live SMTP or pick up the production queue.
  if (import.meta.env.DEV && (!captureMail() ||
      !/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(import.meta.env.PUBLIC_SUPABASE_URL||''))) return null;
  return practiceReplyTo();
}

export function transferSender(user:UserSession) {
  const replyTo=replyAddress();
  return user.roles.includes('super_admin') && replyTo ? {replyTo} : null;
}

export async function getTransferDelivery():Promise<TransferDelivery|null> {
  const {data,error}=await getSupabaseAdmin().rpc('transfer_mail_status');
  if (error) throw new Error('transfer_status_failed');
  if (data===null) return null;
  const {revision,started_at,recipients}=data as TransferDelivery;
  if (!Number.isSafeInteger(revision) || !started_at || !Array.isArray(recipients) || !recipients.length)
    throw new Error('transfer_status_invalid');
  // Return only status information. Names and addresses stay in the protected dossier list.
  return {revision,started_at,recipients:recipients.map(({patient_id,status,changed_at,address_changed})=>
    ({patient_id,status,changed_at,address_changed}))};
}

// Only an explicit start or retry creates pending work. A lost SMTP acknowledgement or
// a missing final DB write is never permission to send that message a second time.
export async function deliverTransferMail(limit=100) {
  const replyTo=replyAddress();
  const totals={sent:0,failed:0,unknown:0};
  if (!replyTo) return {...totals,configured:false};
  const db=getSupabaseAdmin();
  const deadline=Date.now()+180_000;
  for(let i=0;i<Math.min(limit,100) && Date.now()<deadline;i++) {
    const {data:claim,error}=await db.rpc('claim_transfer_mail');
    if (error) throw new Error('transfer_claim_failed');
    if (!claim) break;
    const {claim_id,recipient,subject,body}=claim;
    if (typeof claim_id!=='string'||!claim_id) throw new Error('transfer_claim_invalid');
    let outcome:Outcome;
    if (typeof recipient!=='string'||!usableTransferAddress(recipient)||typeof subject!=='string'||
        !subject.trim()||/[\p{Cc}\u2028\u2029]/u.test(subject)||typeof body!=='string'||!body.trim()) {
      outcome='failed';
    } else {
      try {
        const mail=transferMessage(subject,body);
        await sendWebsiteEmail(recipient,mail.subject,mail.text,replyTo,
          `<informatiemail-${claim_id}@mygrowise.be>`,mail.html,[],587);
        outcome='sent';
      } catch (reason) {
        outcome=definitiveFailure(reason)?'failed':'unknown';
      }
    }
    const saved=await db.rpc('finish_transfer_mail',{p_claim:claim_id,p_status:outcome});
    if (saved.error || saved.data!==true) throw new Error('transfer_receipt_unconfirmed');
    totals[outcome]++;
  }
  return {...totals,configured:true};
}
