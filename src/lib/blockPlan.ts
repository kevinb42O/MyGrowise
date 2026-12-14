import { addDays, BlockInputError, describePattern, generateDates, occurrence, type Block, type BlockContext, type Change, type Moment, type Preview, type Series } from './blockPattern';
import { toBrusselsLocalInput } from './brusselsTime';

const kept = (row: Block): Moment => ({
  roster:row.roster||undefined, day: row.original_day!, start: row.starts_at, end: row.ends_at, reason: row.private_reason || '', adjusted:true,
});

export function prepareBlocks(change: Change, source: BlockContext | null, now: number) {
  const { action, scope, pattern } = change;
  const series = source?.series;
  const bookable=!!(source ? source.current.roster : pattern.roster);
  if (source && action==='edit' && !!pattern.roster!==bookable) throw new BlockInputError('Kies het juiste soort blok.');
  const extend = action==='extend';
  const single = scope==='one' && !extend;
  if ((action==='create') !== !source || (!series && (!single || extend)) || (extend && series?.closed)) {
    throw new BlockInputError('Deze bewerking is hier niet mogelijk.');
  }
  if (source && source.version !== change.version) throw new Error('agenda_changed');
  if (source && action!=='remove' && !extend && single && pattern.repeat!=='once') throw new BlockInputError('Wijzig één moment zonder herhaling.');
  if (source && !single && !extend && action==='edit' && pattern.repeat==='once') throw new BlockInputError('Kies een herhalend patroon voor de reeks.');
  if (source && Date.parse(source.current.starts_at)<=now && !extend && !(single && action==='remove' && !series)) {
    throw new BlockInputError('Dit moment is al begonnen. Kies een toekomstige blokkade.');
  }
  const removed = !source || extend ? [] : single ? [source.current] :
    source.future.filter(row => scope==='all' || row.original_day! >= source.current.original_day!);
  const pivot = removed[0]?.original_day;
  let previous: Series | null = series ? {...series} : null;
  let next: Series | null = null;
  const items: Moment[] = [];
  const dates: Preview['dates'] = [];
  const warnings: string[] = [];
  let missing: string[] = [];
  let label = '';
  if (series && pivot && !single) {
    previous = {...series, through:addDays(pivot,-1), closed:true, skipped:series.skipped.filter(d=>d<pivot)};
  }
  if (action==='remove') {
    if (series && single) previous = {...series, skipped:[...new Set([...series.skipped,pivot!])]};
  } else {
    const rule = extend && series ? {...series.pattern,stop:pattern.stop,until:pattern.until,count:pattern.count} : pattern;
    if (bookable && (rule.allDay || rule.start.slice(0,10)!==rule.end.slice(0,10))) {
      throw new BlockInputError('Kies voor een roosterblok twee uren op dezelfde dag.');
    }
    const recurring = rule.repeat!=='once';
    if (bookable && (!rule.roster?.location || rule.roster.offers?.length===0)) throw new BlockInputError('Kies een locatie en minstens één afspraaktype.');
    const generated = generateDates(rule,extend ? series!.through : undefined);
    missing=generated.missing;
    label=describePattern(rule);
    const exceptions = series && !single ? series.skipped.filter(d=>extend || !pivot || d>=pivot || (scope==='all' && d>=toBrusselsLocalInput(new Date(now)).slice(0,10))) : [];
    const originals = new Map(removed.filter(r=>!single && r.adjusted).map(r=>[r.original_day!,r]));
    const outOfPattern = (d: string) => !generated.dates.includes(d);
    const detached = [...originals.values()].filter(r=>outOfPattern(r.original_day!));
    const unmatched = exceptions.filter(outOfPattern);
    if (!extend && (unmatched.length || detached.length)) {
      if (unmatched.length) warnings.push('Eerder overgeslagen datums buiten het nieuwe patroon blijven uitgesloten: '+unmatched.join(', ')+'.');
      if (detached.length) warnings.push('Afzonderlijk gewijzigde momenten buiten dit patroon blijven als losse blokken staan: '+detached.map(r=>toBrusselsLocalInput(r.starts_at).replace('T',' ')).join(', ')+'.');
    }
    const skipped = new Set(exceptions);
    for (const day of generated.dates) {
      const original = originals.get(day);
      const fixed = !!original || skipped.has(day);
      const skip = skipped.has(day) || (recurring && !fixed && change.skip.includes(day));
      if (skip) skipped.add(day);
      let moment: Moment;
      try {
        moment=original ? kept(original) : occurrence(rule,day);
      } catch (error) {
        if (error instanceof BlockInputError) throw error;
        dates.push({day,start:'',end:'',reason:'',conflict:'Ongeldig of dubbel uur bij de klokwissel. Pas de uren aan of sla deze datum over.',skipped:skip,fixed});
        continue;
      }
      if (series && single) { moment.day=pivot!; moment.adjusted=true; }
      const past = Date.parse(moment.start)<=now && !(rule.allDay && !source && day===toBrusselsLocalInput(new Date(now)).slice(0,10));
      const conflict = past ? 'Dit moment is al begonnen.' : undefined;
      dates.push({...moment,skipped:skip,fixed,conflict});
      if (!skip && !past) items.push(moment);
    }
    for (const row of detached) items.push({...kept(row),detached:true});
    if (recurring) {
      if (extend && source!.future.length+items.length>366) throw new BlockInputError('Er passen maximaal 366 toekomstige momenten in een reeks. Kies een kortere verlenging.');
      const definition = {pattern:rule, through:generated.through, skipped:[...skipped]};
      if (extend) previous=definition;
      else next=definition;
    }
  }
  return {
    payload: {
      bookable, series: source?.current.series_id ?? null, version:source?.version ?? null, previous, next,
      remove: removed.map(r=>r.id), items, action, scope,
    },
    removed, dates, missing, warnings, label,
  };
}
