// The editor stores named choices, never CSS supplied by the author. Only the
// delivery renderer converts these exact choices into inline email styles.
export const formats = {
  'data-mail-size': {
    small: {label:'Klein', style:'font-size:14px;'},
    large: {label:'Groot', style:'font-size:18px;'},
    larger: {label:'Extra groot', style:'font-size:22px;'},
  },
  'data-mail-color': {
    green: {label:'Groen', style:'color:#16735a;'},
    rose: {label:'Donkerroze', style:'color:#823f49;'},
    ochre: {label:'Oker', style:'color:#745800;'},
    slate: {label:'Leigrijs', style:'color:#4d645e;'},
  },
  'data-mail-highlight': {
    yes: {label:'Markeren', style:'background-color:#fff0ad;'},
  },
  'data-mail-align': {
    center: {label:'Centreren', style:'text-align:center;'},
    right: {label:'Rechts uitlijnen', style:'text-align:right;'},
  },
} as const;

export function formatStyle(attribute:string,value:string | null):string {
  if (!value || !Object.hasOwn(formats,attribute)) return '';
  const choices:Record<string,{style:string}> = formats[attribute as keyof typeof formats];
  return Object.hasOwn(choices,value) ? choices[value].style : '';
}
