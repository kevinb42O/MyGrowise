import sanitize from 'sanitize-html';

export const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const validId = /^(?:inbox|sent|drafts|archive|trash|junk):[1-9]\d{0,19}:[1-9]\d{0,9}$/;
export const oneLine = (s:string, max:number) => s.length<=max && !/[\p{Cc}\u2028\u2029]/u.test(s);
export const validAddress = (s:string) => s.length<=254 && /^[^\s\p{Cc}\p{Cf}<>@,;:"()\\]+@(?:[a-z0-9-]+\.)+[a-z]{2,63}$/iu.test(s);

export function cleanHtml(input:string) {
  return sanitize(input,{
    allowedTags:['p','br','strong','b','em','i','u','s','ul','ol','li','h2','blockquote','a'],
    allowedAttributes:{a:['href']}, allowedSchemes:['https','http','mailto'],
    allowProtocolRelative:false, nestingLimit:30,
    transformTags:{a:(_,attrs)=>({tagName:'a',attribs:/^(https?:\/\/|mailto:)/i.test(attrs.href||'')?{href:attrs.href}:{} as Record<string,string>})}
  });
}

export function asText(html:string){
  return sanitize(html.replace(/<br\s*\/?>|<\/(?:p|h2|li|blockquote)>/gi,'\n')
    .replace(/<li>/gi,'• ').replace(/<a href="([^"]+)">([\s\S]*?)<\/a>/g,'$2 ($1)'),
    {allowedTags:[],allowedAttributes:{}}).replaceAll('&lt;','<').replaceAll('&gt;','>')
    .replaceAll('&quot;','"').replaceAll('&amp;','&').trim();
}

export class Validation extends Error {}
export function check(condition:unknown, message='Controleer je invoer en probeer opnieuw.'):asserts condition {
  if(!condition)throw new Validation(message);
}
