import type { Compose, Contact, Header, Settings, Template } from '../../lib/mailbox/types';

export const standardTemplates: Template[] = [
  {
    id: 'appointment', name: 'Afspraak bevestigen', subject: 'Je afspraak bij MyGrowise',
    html: '<p>Dag {{voornaam}},</p><p>Je afspraak staat gepland op <strong>{{datum}} om {{uur}}</strong>.</p><p>Heb je nog een praktische vraag? Laat het me gerust weten.</p>',
  },
  {
    id: 'payment', name: 'Betaling', subject: 'Je overschrijving voor MyGrowise',
    html: '<p>Dag {{voornaam}},</p><p>Hier vind je de gegevens voor je overschrijving.</p><p>Bedrag <strong>{{bedrag}}</strong><br>Begunstigde {{begunstigde}}<br>IBAN {{iban}}</p><p>Al betaald? Dan hoef je niets meer te doen.</p>',
  },
  {
    id: 'followup', name: 'Opvolging', subject: 'Een vervolgafspraak bij MyGrowise',
    html: '<p>Dag {{voornaam}},</p><p>Wil je graag een vervolgafspraak maken? Laat me dan weten welke dagen en uren voor jou passen.</p>',
  },
];

export const variables = ['voornaam', 'naam', 'datum', 'uur', 'bedrag', 'iban', 'begunstigde'] as const;
export const unresolved = /\{\{[^{}]*\}\}/u;
export const subjectLimit = 150;
export const htmlLimit = 50_000;

function encode(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

// Template HTML comes from Tiptap or cleanHtml. Read visible text across inline
// marks, keeping paragraph and line breaks. Never treat attributes as fields.
function templateText(html: string, positions?: number[]) {
  let text = '';
  for (const {0:part, index} of html.matchAll(/<(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/g)) {
    if (part.startsWith('<')) {
      if (/^<\/?(?:strong|b|em|i|u|s|span|a)\b/i.test(part)) continue;
      text += '\n';
      positions?.push(-1);
    } else {
      text += part;
      if (positions) for (let i = 0; i < part.length; i++) positions.push(index + i);
    }
  }
  return text;
}

export function templateHasAmount(template: Template) {
  return template.subject.includes('{{bedrag}}') || templateText(template.html).includes('{{bedrag}}');
}

export function templateHtml(html: string, resolve?: (key: string) => string | undefined) {
  if (!html.includes('{')) return html;
  const positions: number[] = [];
  const text = templateText(html, positions);
  const chars = html.split('');
  for (const {0:token, 1:key, index} of text.matchAll(/\{\{([a-z]+)\}\}/g)) {
    // Keep the formatting of the first letter in e.g. {{<strong>naam</strong>}}.
    // Move unresolved tokens there too, so selecting a contact later still works.
    for (let i = 0; i < token.length; i++) chars[positions[index + i]] = '';
    const value = resolve?.(key);
    chars[positions[index + 2]] = value ? encode(value) : token;
  }
  return chars.join('');
}

export function fillTemplate(template: Template, contact: Contact | undefined, settings: Settings, amount?: string) {
  const name = contact?.name.trim() === 'Naam ontbreekt' ? undefined : contact?.name.trim();
  const values: Record<string, string | undefined> = {
    voornaam: name?.split(/\s+/)[0], naam: name,
    datum: contact?.date, uur: contact?.time, bedrag: amount || contact?.amount,
    iban: settings.iban, begunstigde: settings.beneficiary,
  };
  const resolve = (key: string) => Object.hasOwn(values, key) ? values[key] : undefined;
  return {
    subject: template.subject.replace(/\{\{([a-z]+)\}\}/g, (token, key) => resolve(key) || token),
    html: templateHtml(template.html, resolve),
  };
}

// A contact form can use our own From address with the visitor's Reply-To.
export function isOutgoingMail(message: Header, ownAddress: string) {
  const own = ownAddress.toLowerCase();
  const externalReply = message.replyTo && message.replyTo.toLowerCase() !== own;
  return message.folder === 'sent' || (message.from.toLowerCase() === own && !externalReply);
}

export function replyAddress(message: Header, ownAddress: string) {
  return isOutgoingMail(message, ownAddress) ? message.to[0] || '' : message.replyTo || message.from;
}

export function initialMessage(initial: Compose, ownAddress: string) {
  const { mode, message, contact } = initial;
  if (!message || mode === 'new') return { to: initial.to || contact?.email || '', subject: '', html: '' };
  if (mode === 'draft') {
    return {
      to: message.to[0] || '', subject: message.subject,
      html: message.draftHtml || `<p>${encode(message.text).replace(/\r?\n/g, '<br>')}</p>`,
    };
  }
  if (mode === 'reply') {
    return {
      to: replyAddress(message, ownAddress),
      subject: /^re:/i.test(message.subject) ? message.subject : 'Re: ' + message.subject,
      html: '',
    };
  }
  const stamp = new Date(message.date);
  const date = Number.isFinite(stamp.getTime()) ? stamp.toLocaleString('nl-BE', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels',
  }) : '';
  return {
    to: '', subject: /^(fw|fwd):/i.test(message.subject) ? message.subject : 'Fwd: ' + message.subject,
    html: `<p></p><blockquote><p><strong>Doorgestuurd bericht</strong><br>Van ${encode(message.from)}<br>${encode(date)}</p><p>${encode(message.text).replace(/\r?\n/g, '<br>')}</p></blockquote>`,
  };
}

export function messageError(to: string, subject: string, html: string, text: string, draft: boolean, hasFiles = false) {
  if ((!draft || to) && (to.length > 254 || !/^[^\s\p{Cc}\p{Cf}<>@,;:"()\\]+@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/iu.test(to))) {
    return 'Vul één geldig e-mailadres in of kies een cliënt uit de lijst.';
  }
  if ((!draft && !subject) || subject.length > subjectLimit || /[\p{Cc}\u2028\u2029]/u.test(subject)) {
    return `Vul een onderwerp van maximaal ${subjectLimit} tekens in op één regel.`;
  }
  if (!text.trim() && !(draft && (to || subject || hasFiles))) return 'Schrijf eerst je bericht.';
  if (html.length > htmlLimit) return 'Je bericht is te lang. Kort de tekst in of vereenvoudig de opmaak.';
  if (!draft && [subject, html, text].some(field => unresolved.test(field))) {
    return 'Vul de velden tussen dubbele accolades in of verwijder ze. Controleer ook het onderwerp.';
  }
  return '';
}
