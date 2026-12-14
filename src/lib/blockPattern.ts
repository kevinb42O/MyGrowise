import { fromBrusselsLocalInput, toBrusselsLocalInput } from './brusselsTime';

export type Roster = { location:string; offers:string[]|null };
export type RosterOffer = { place?:string; id:string; name:string; location:string; duration:number };
export const locationName=(value:string,options:RosterOffer[]=[])=>value.startsWith('place:')
  ?options.find(o=>o.location===value)?.place||'Praktijklocatie'
  :value==='online'?'Online':value.slice('in_person:'.length)||'In de praktijk';
export type Pattern = {
  roster?: Roster;
  start: string; end: string; allDay: boolean; reason: string;
  repeat: 'once' | 'day' | 'week' | 'month';
  interval: number; days: number[]; monthly: 'date' | 'ordinal' | 'last';
  stop: 'until' | 'count'; until: string; count: number;
};
export type BlockAction = 'create' | 'edit' | 'remove' | 'extend';
export type Scope = 'one' | 'from' | 'all';
export type Series = { pattern: Pattern; skipped: string[]; through: string; closed?: boolean };
export type Block = {
  roster?:Roster|null; id: string; starts_at: string; ends_at: string; private_reason: string | null;
  series_id: string | null; original_day: string | null; adjusted: boolean;
};
export type BlockContext = {
  current: Block; series: Series | null; version: string | null; future: Block[];
};
export type Change = {
  action: BlockAction; scope: Scope; id: string | null; version: string | null;
  pattern: Pattern; skip: string[];
};
export type Moment = { roster?:Roster; day: string; start: string; end: string; reason: string; adjusted?: boolean; detached?: boolean };
export type Preview = {
  dates: (Moment & { conflict?: string; skipped?: boolean; fixed?: boolean })[];
  removed: Block[]; warnings: string[]; missing: string[]; label: string;
  fingerprint: string; external: boolean;
};

const DAY = 86400000;
export const weekNames = ['maandag','dinsdag','woensdag','donderdag','vrijdag','zaterdag','zondag'];
const wallDay = (day: string) => Date.parse(day + 'T00:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const addDays = (day: string, count: number) => iso(wallDay(day) + count * DAY);
export const weekday = (day: string) => (new Date(wallDay(day)).getUTCDay()+6)%7 + 1;
export class BlockInputError extends Error {}
export function validDay(value: string) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(wallDay(value)) && iso(wallDay(value)) === value;
}
export function annualEnd(day: string) {
  const d = new Date(wallDay(day));
  d.setUTCFullYear(d.getUTCFullYear()+1);
  return iso(+d - DAY);
}

export function patternFor(start: string, end: string, reason = ''): Pattern {
  const day = start.slice(0,10);
  return { start, end, reason, allDay: false, repeat: 'once', interval: 1, monthly: 'date', days: [weekday(day)],
    stop:'until', until:addDays(day, 84), count: 10 };
}

export function monthlyLabel(day: string, mode: Pattern['monthly']) {
  if (!validDay(day)) return '';
  const n = Number(day.slice(-2));
  if (mode === 'date') return 'Dag ' + n;
  const order = mode === 'last' ? 'Laatste' : ['Eerste','Tweede','Derde','Vierde','Vijfde'][Math.floor((n-1)/7)];
  return order+' '+weekNames[weekday(day)-1];
}
export function describePattern(rule: Pattern) {
  const n = rule.interval;
  const interval = n === 1 ? '' : ' ' + n;
  switch (rule.repeat) {
    case 'day': return n === 1 ? 'Elke dag' : 'Elke'+interval+' dagen';
    case 'week': return (n === 1 ? 'Elke week' : 'Elke'+interval+' weken')+' op '+rule.days.map(i=>weekNames[i-1]).join(', ');
    case 'month': return (n === 1 ? 'Elke maand' : 'Elke'+interval+' maanden')+' · '+monthlyLabel(rule.start.slice(0,10),rule.monthly);
    default: return 'Eenmalig';
  }
}

// Walk civil dates, anchored to the original week/month even after an extension.
export function generateDates(pattern: Pattern, after?: string) {
  const anchor = pattern.start.slice(0,10);
  const from = after ? addDays(after, 1) : anchor;
  const recurring = pattern.repeat !== 'once';
  if (!validDay(anchor) || !validDay(pattern.end.slice(0,10))) throw new BlockInputError('Kies een geldige begin- en einddatum.');
  if (pattern.repeat === 'week' && !pattern.days.length) throw new BlockInputError('Kies minstens één weekdag.');
  const until = recurring ? pattern.stop === 'until' ? pattern.until : annualEnd(from) : from;
  if (!validDay(until) || until < from || until > annualEnd(from)) {
    throw new BlockInputError('Kies een einddatum binnen twaalf maanden vanaf het begin van de periode.');
  }
  const dates: string[] = [], missing: string[] = [];
  const n = Number(anchor.slice(-2)), startWeekday = weekday(anchor);
  const monthNumber = (day: string) => Number(day.slice(0,4))*12+Number(day.slice(5,7));
  for (let day=from; day<=until; day=addDays(day,1)) {
    const delta = (wallDay(day)-wallDay(anchor))/DAY;
    if (pattern.repeat === 'day' && delta % pattern.interval) continue;
    if (pattern.repeat === 'week' && (Math.floor((delta+startWeekday-1)/7) % pattern.interval || !pattern.days.includes(weekday(day)))) continue;
    if (pattern.repeat === 'month') {
      if ((monthNumber(day)-monthNumber(anchor)) % pattern.interval) continue;
      const d = Number(day.slice(-2));
      if (pattern.monthly === 'date') {
        if (d < n && addDays(day,1).endsWith('-01')) missing.push(day.slice(0,7));
        if (d !== n) continue;
      } else {
        const last = addDays(day,7).slice(0,7) !== day.slice(0,7);
        if (pattern.monthly === 'ordinal' && Math.floor((n-1)/7) === 4 && addDays(day,1).endsWith('-01')) {
          const first = day.slice(0,8)+'01';
          if (29+(startWeekday-weekday(first)+7)%7>d) missing.push(day.slice(0,7));
        }
        if (weekday(day)!==startWeekday || (pattern.monthly==='last' ? !last : Math.ceil(d/7)!==Math.ceil(n/7))) continue;
      }
    }
    dates.push(day);
    if (recurring && pattern.stop==='count' && dates.length===pattern.count) break;
  }
  if (!dates.length) throw new BlockInputError('Er valt geen gekozen dag binnen deze periode.');
  if (dates.length>366 || (recurring && pattern.stop==='count' && dates.length<pattern.count)) {
    throw new BlockInputError('Dit aantal past niet binnen twaalf maanden. Kies minder herhalingen of een korter interval.');
  }
  return {dates,missing,through: recurring && pattern.stop==='until' ? until : dates[dates.length-1]};
}

export function occurrence(rule: Pattern, day: string): Moment {
  const span = (wallDay(rule.end.slice(0,10))-wallDay(rule.start.slice(0,10)))/DAY;
  if (span < 0 || span > 366) throw new BlockInputError('Controleer de einddatum.');
  const start = fromBrusselsLocalInput(day+'T'+(rule.allDay ? '00:00' : rule.start.slice(11)));
  const end = fromBrusselsLocalInput(addDays(day,span+(rule.allDay?1:0))+'T'+(rule.allDay ? '00:00' : rule.end.slice(11)));
  if (end<=start || Date.parse(end)-Date.parse(start)>367*DAY) throw new BlockInputError('Kies een eindtijd na de begintijd binnen twaalf maanden.');
  return {day,start,end,reason:rule.reason.trim(),roster:rule.roster};
}

export function initialPattern(context: BlockContext, action: BlockAction, scope: Scope) {
  const { current, series, future } = context;
  if (!series || (scope==='one' && action !== 'extend')) {
    const start = toBrusselsLocalInput(current.starts_at), end = toBrusselsLocalInput(current.ends_at);
    const pattern = patternFor(start,end,current.private_reason||'');
    if (current.roster) pattern.roster=current.roster;
    if (start.endsWith('T00:00') && end.endsWith('T00:00')) {
      pattern.allDay=true;
      pattern.end=addDays(end.slice(0,10),-1)+'T00:00';
    }
    return pattern;
  }
  const rule = series.pattern;
  if (action==='extend') return {...rule,stop:'until' as const,until:addDays(series.through,84)};
  const day = (scope==='from' ? current : future[0] || current).original_day!;
  const offset = (wallDay(day)-wallDay(rule.start.slice(0,10)))/DAY;
  return {...rule, start:day+rule.start.slice(10), end:addDays(rule.end.slice(0,10),offset)+rule.end.slice(10),
    stop:'until' as const, until:series.through};
}
