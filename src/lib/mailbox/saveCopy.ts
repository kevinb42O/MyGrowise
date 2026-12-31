import type {ADMIN_MAIL_QUEUES} from '../adminMail';
import type {getSupabaseAdmin} from '../supabase/server';

type Copy = {
  queue: typeof ADMIN_MAIL_QUEUES[number]['table'];
  jobId: string;
  mail: {subject:string; text:string};
  privateLink?: string;
  attachment?: {filename:string; content:string};
};

const hiddenLink = '[Persoonlijke link verborgen]';
const privatePath = /\/(?:aankopen|toegang|guest|gast|admin\/bestellingen|account\/ondersteuning|praktijk\/activeren|auth\/v1\/verify|inloggen|login|magic[_-]?link|reset[_-]?password|invite|token)(?:[/?#]|$)/i;
const secretParam = /(?:^|[?&#;/"'(])(?:[\w.-]*(?:token|secret|signature|password|wachtwoord)(?:[_-]?hash)?|code|otp|key|api[_-]?key|sig|conversation|session[_-]?(?:id)?|order|auth|jwt)=/i;
const credential = /(^|[\s{,])(?:bearer[ \t]+|["']?(?:(?:access[_-]?|refresh[_-]?)?token|api[_-]?key|secret|password|wachtwoord)["']?[ \t]*[:=][ \t]*)(?:"[^"\r\n]+"|'[^'\r\n]+'|\S+)/gi;

// Free text (e.g. appointment instructions) may itself include a pasted access
// link. Inspect encoded delimiters too, without rewriting the original text.
function privateValue(word:string) {
  let value = word.replace(/\p{Cf}/gu,'');
  for (let i=0; i<3 && value.includes('%'); i++) {
    value = value.replace(/%([a-f\d]{2})/gi,(_,hex) => String.fromCharCode(parseInt(hex,16)));
  }
  value = value.replace(/&#(x[\da-f]{1,4}|\d{1,5});/gi,(_,code) =>
    String.fromCharCode(/^x/i.test(code) ? parseInt(code.slice(1),16) : Number(code)));
  return privatePath.test(value) || secretParam.test(value)
    || /https?:\/\/[^/?#]*@/i.test(value)
    || /(?:^|[^\w-])[\w-]{43}(?:$|[^\w-])/.test(value) // raw MyGrowise guest / purchase token
    || /\beyJ[\w-]+\.[\w-]+\.[\w-]+/.test(value);
}

export function redactPrivateLinks(text:string):string {
  return text.replace(credential,'$1'+hiddenLink)
    .replace(/\S+/gu,word => privateValue(word) ? hiddenLink : word);
}

/** Call only after SMTP acceptance and a confirmed final job update. A missing
 * copy, including a duplicate insert, must never cause another delivery. */
export async function saveCopy(db:ReturnType<typeof getSupabaseAdmin>, copy:Copy):Promise<void> {
  try {
    // Hide the exact generated action URL even if a future template changes
    // its path or token format. renderMessage canonicalises it with URL.href.
    const privateUrl = copy.privateLink && new URL(copy.privateLink).href;
    let hidden = false;
    function clean(text:string) {
      const safe = redactPrivateLinks(privateUrl ? text.replaceAll(privateUrl,hiddenLink) : text);
      if (safe !== text) hidden = true;
      return safe;
    }
    const {queue,jobId,mail,attachment} = copy;
    const subject = clean(mail.subject);
    const body = clean(mail.text);
    const attachment_name = attachment ? clean(attachment.filename) : null;
    const attachment_text = attachment ? clean(attachment.content) : null;
    await db.from('mailbox_sent_copies').insert({
      queue, job_id:jobId, subject, body, hidden_links:hidden, attachment_name, attachment_text,
    }).abortSignal(AbortSignal.timeout(2500));
  } catch {
    // No provider messages or mail data in logs. The recorded outcome stands.
  }
}
