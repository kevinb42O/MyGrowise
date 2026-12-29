import nodemailer from 'nodemailer';
import {captureMail} from '../commerce/websiteMail';
import {imap} from './imap';

export async function transmit(raw:Buffer, from:string, to:string) {
  // A local capture must never use real Webnode credentials, even when present in .env.
  if(captureMail()){
    const {mkdir,appendFile}=await import('node:fs/promises');
    await mkdir('output/mail-test',{recursive:true});
    await appendFile('output/mail-test/mailbox.jsonl',JSON.stringify({to,mime:raw.toString()})+'\n');
    return;
  }
  if(import.meta.env.DEV || from.toLowerCase()!=='info@mygrowise.be' || from.toLowerCase()!==import.meta.env.SUPPORT_SMTP_USER?.toLowerCase())throw new Error('mailbox_unavailable');
  const transport=nodemailer.createTransport({host:'smtp.mail.webnode.com',port:587,requireTLS:true,
    auth:{user:import.meta.env.SUPPORT_SMTP_USER,pass:import.meta.env.SUPPORT_SMTP_PASSWORD},
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,disableFileAccess:true,disableUrlAccess:true});
  try {await transport.sendMail({envelope:{from,to:[to]},raw});} finally {transport.close();}
}

export async function saveSent(raw:Buffer) {
  try {await imap.append('sent',raw);return true;} catch {return false;}
}
