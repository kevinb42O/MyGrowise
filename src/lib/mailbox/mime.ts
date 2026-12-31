import nodemailer from 'nodemailer';
import type {WebsiteMailAttachment} from '../commerce/websiteMail';

type Letter = {from:string;to:string;replyTo:string;subject:string;messageId:string;inReplyTo?:string;
  text:string;html:string;attachments:(WebsiteMailAttachment & {cid?:string})[]};

// Compile once. The bytes filed in Sent must match what we handed over to SMTP.
export async function compileLetter({from,to,replyTo,subject,messageId,inReplyTo,text,html,attachments}:Letter){
  const compiler=nodemailer.createTransport({streamTransport:true,buffer:true,newline:'windows',
    disableUrlAccess:true,disableFileAccess:true});
  const result=await compiler.sendMail({
    from:{name:'MyGrowise',address:from},to:to||undefined,replyTo,subject,messageId,inReplyTo,
    references:inReplyTo,text,html,
    attachments:attachments.map(file => file.cid ? {...file,contentDisposition:'inline' as const} : file)
  });
  if(!Buffer.isBuffer(result.message))throw new Error('mail_generation_failed');
  return result.message;
}
