type EmailLink = { label: string; url: string };
type EmailSection = { title: string; body: string; link?: EmailLink };

export type EmailContent = {
  title: string;
  preheader: string;
  greeting?: string;
  paragraphs: string[];
  highlight?: {label:string;body:string};
  details?: [string, string][];
  action?: EmailLink;
  sections?: EmailSection[];
  note?: string;
  signature?: string;
};

export const escapeEmailHtml = (value: string) => String(value).replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]!));
export const emailUrl = (value: string) => {
  if (value === '{{ .ConfirmationURL }}') return value;
  try {
    const url = new URL(value);
    if (url.username || url.password || !(url.protocol === 'https:' || url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname))) return '';
    return url.href;
  } catch { return ''; }
};
const paragraph = (value: string) => `<p style="margin:0 0 18px;font-size:16px;line-height:1.7;color:#405c53;overflow-wrap:anywhere;">${escapeEmailHtml(value).replace(/\n/g,'<br>')}</p>`;

const privacyNote = 'Hou je medische gegevens privé. Mail ons geen diagnoses, antwoorden op vragenlijsten of verslagen van gesprekken.';

function sectionLink({link}: EmailSection) {
  const url = link && emailUrl(link.url);
  return link && url ? {label: link.label, url} : undefined;
}

function renderSection(section: EmailSection) {
  const link = sectionLink(section);
  const linkHtml = link ? `<p style="margin:0 0 18px;font-size:16px;line-height:1.7;"><a href="${escapeEmailHtml(link.url)}" style="color:#173d35;text-decoration:underline;">${escapeEmailHtml(link.label)}</a></p>` : '';
  return `<h2 style="margin:30px 0 12px;font-size:17px;line-height:1.4;color:#173d35;">${escapeEmailHtml(section.title)}</h2>${paragraph(section.body)}${linkHtml}`;
}

/** Use the same wording, links and notices for both parts of the message. */
export function renderMessage(subject: string, content: EmailContent) {
  const url = content.action && emailUrl(content.action.url);
  const text = [
    content.greeting,
    content.title,
    ...content.paragraphs,
    content.highlight && `${content.highlight.label}\n${content.highlight.body}`,
    content.details?.map(([label, value]) => `${label}: ${value}`).join('\n'),
    url && `${content.action!.label}\n${url}`,
    ...(content.sections || []).map(section => {
      const link = sectionLink(section);
      return `${section.title}\n${section.body}${link ? `\n${link.label}\n${link.url}` : ''}`;
    }),
    content.note,
    content.signature?.trim() || 'Hartelijke groeten,\nHet MyGrowise-team',
    'mygrowise.be · info@mygrowise.be',
    privacyNote,
  ].filter(Boolean).join('\n\n');
  return {subject, text, html: renderEmail(content)};
}

/** Table layout and inline styles keep the email usable in Outlook and Gmail.
 * Content remains legible with images blocked; no tracking pixels or webfonts.
 */
export function renderEmail(content: EmailContent) {
  const actionUrl = content.action ? emailUrl(content.action.url) : '';
  const signature = content.signature?.trim();
  const details = content.details?.map(([label,value]) => `<tr><td valign="top" style="padding:10px 12px 10px 0;width:100px;font-size:14px;line-height:1.6;color:#526d63;">${escapeEmailHtml(label)}</td><td valign="top" style="padding:10px 0;font-size:15px;line-height:1.6;color:#173d35;font-weight:bold;overflow-wrap:anywhere;">${escapeEmailHtml(value)}</td></tr>`).join('') || '';
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeEmailHtml(content.title)}</title><style>@media(max-width:620px){.email-outer{padding:16px 10px!important}.email-content{padding:28px 22px!important}.email-heading{font-size:30px!important}.email-brand{padding:26px 22px!important}.email-contact{padding:22px!important}}</style></head>
<body style="margin:0;padding:0;background:#f3f0e9;font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%;color:#173d35;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeEmailHtml(content.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f0e9;"><tr><td align="center" class="email-outer" style="padding:40px 16px;">
<!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#fffdf9;border-collapse:collapse;">
<tr><td class="email-brand" style="padding:30px 40px;border-bottom:1px solid #e5e4d9;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="padding-right:12px;"><img src="https://www.mygrowise.be/images/logo-lelie.png" width="38" height="29" alt="" style="display:block;border:0;"></td><td style="font-family:Georgia,'Times New Roman',serif;font-size:26px;color:#173d35;">MyGrowise</td></tr></table></td></tr>
<tr><td class="email-content" style="padding:38px 40px 40px;"><h1 class="email-heading" style="margin:0 0 24px;font-family:Georgia,'Times New Roman',serif;font-size:36px;font-weight:normal;line-height:1.17;color:#173d35;">${escapeEmailHtml(content.title)}</h1>
${content.greeting?paragraph(content.greeting):''}${content.paragraphs.map(paragraph).join('')}
${content.highlight?`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;background:#f8eef0;"><tr><td style="padding:24px;"><p style="margin:0 0 12px;font-size:14px;font-weight:bold;line-height:1.6;color:#823f49;">${escapeEmailHtml(content.highlight.label)}</p><blockquote style="margin:0;font-size:17px;line-height:1.8;color:#173d35;overflow-wrap:anywhere;">${escapeEmailHtml(content.highlight.body).replace(/\n/g,'<br>')}</blockquote></td></tr></table>`:''}
${details?`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;background:#f2f4ed;"><tr><td style="padding:12px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${details}</table></td></tr></table>`:''}
${actionUrl?`<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:28px 0 20px;"><tr><td bgcolor="#173d35" style="border-radius:6px;mso-padding-alt:16px 24px;"><a href="${escapeEmailHtml(actionUrl)}" style="display:inline-block;padding:16px 24px;color:#fffdf9;font-size:15px;line-height:1.4;font-weight:bold;text-decoration:none;border-radius:6px;">${escapeEmailHtml(content.action!.label)}</a></td></tr></table><p style="margin:0 0 28px;font-size:14px;line-height:1.6;color:#526d63;">Lukt het niet met de knop? <a href="${escapeEmailHtml(actionUrl)}" style="color:#173d35;text-decoration:underline;">Probeer het via deze link</a>.</p>`:''}
${content.sections?.map(renderSection).join('')||''}
${content.note?`<p style="margin:28px 0 0;padding-top:22px;border-top:1px solid #e5e4d9;font-size:14px;line-height:1.7;color:#526d63;">${escapeEmailHtml(content.note)}</p>`:''}
<p style="margin:28px 0 0;font-size:15px;line-height:1.7;color:#173d35;">${signature ? escapeEmailHtml(signature).replace(/\r\n?|\n/g,'<br>') : 'Hartelijke groeten,<br><strong>Het MyGrowise-team</strong>'}</p></td></tr>
<tr><td class="email-contact" style="padding:22px 40px;background:#fffdf9;border-top:1px solid #e5e4d9;color:#405c53;font-size:14px;line-height:1.7;"><a href="https://www.mygrowise.be" style="color:#173d35;text-decoration:underline;">mygrowise.be</a> &nbsp;·&nbsp; <a href="mailto:info@mygrowise.be" style="color:#173d35;text-decoration:underline;">info@mygrowise.be</a></td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
<p style="max-width:540px;margin:20px auto 0;font-size:14px;line-height:1.7;color:#526d63;">MyGrowise · I-Transform SLU<br>${privacyNote}</p>
</td></tr></table></body></html>`;
}

/** Safety net for older callers; keeps the full plain-text message intact. */
export function renderTextEmail(subject: string, text: string) {
  return renderEmail({title:subject.replace(/\s*[—|]\s*MyGrowise$/,''),preheader:text.split('\n').find(Boolean)||subject,paragraphs:text.split(/\n\n+/)});
}
