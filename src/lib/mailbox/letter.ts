import {cleanHtml} from './validation.ts';
import {formatStyle} from './formatting.ts';

const styles:Record<string,string> = {
  p:'margin:0 0 14px;',
  h2:'margin:22px 0 8px;font-size:20px;line-height:1.35;font-weight:700;color:#173d35;',
  ul:'margin:0 0 14px;padding-left:24px;',
  ol:'margin:0 0 14px;padding-left:24px;',
  li:'margin:0 0 4px;',
  blockquote:'margin:0 0 14px 18px;color:#4d645e;',
  a:'color:#1c5d4d;text-decoration:underline;',
};

// Keep the editor's allowlist as the only source of tags and URLs. After
// sanitizing, only literal styles from this module can enter the message.
export function renderLetter(input:string,signature:string) {
  let listDepth = 0;
  const body = cleanHtml(input).replace(/<(\/?)(p|h2|ul|ol|li|blockquote|span|a(?= href=))(?: (data-mail-[a-z]+)="([a-z]+)")?(?=[ >])/g,
    (start,closing,tag,key,value) => {
      if (tag === 'li') listDepth += closing ? -1 : 1;
      if (closing) return start;
      const style = tag === 'p' && listDepth ? 'margin:0;' : styles[tag] || '';
      return start+' style="'+style+formatStyle(key,value)+'"';
    }).replace(/<img src="[^"]+"/g,'$& alt="Afbeelding" style="display:block;max-width:100%;height:auto;margin:12px 0;"');
  const closing = signature.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replace(/\r?\n/g,'<br>');
  // The conditional wrapper limits line length in older Outlook versions.
  return '<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:8px 12px;text-align:left;">'+
    '<!--[if mso]><table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->'+
    '<div style="max-width:600px;text-align:left;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#203f38;overflow-wrap:anywhere;word-wrap:break-word;">'+
    body+'<p style="margin:22px 0 0;">'+closing+'</p></div>'+
    '<!--[if mso]></td></tr></table><![endif]--></body></html>';
}
