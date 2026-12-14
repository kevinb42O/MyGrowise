import { useEffect, useRef, useState } from 'react';
import { addDays, describePattern, initialPattern, monthlyLabel, patternFor, validDay, weekday, weekNames,
  locationName, type RosterOffer, type BlockAction, type BlockContext, type Change, type Pattern, type Preview, type Scope } from '../../lib/blockPattern';
import { LocationDialog } from './LocationManager';
import { toBrusselsLocalInput } from '../../lib/brusselsTime';
import '../../styles/practice-blocks.css';

export const blockEndpoint='/api/praktijk/blokkades';
export type BlockTarget={ bookable?:boolean; action:BlockAction; id?:string; startsAt:string; endsAt:string };
const dateFormat = new Intl.DateTimeFormat('nl-BE',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
export const displayDay=(day:string)=>dateFormat.format(new Date(day+'T12:00Z'));
export const displayRange=(start:string,end:string)=>{
  const a=toBrusselsLocalInput(start), b=toBrusselsLocalInput(end);
  if (a.endsWith('T00:00') && b.endsWith('T00:00')) {
    const last=addDays(b.slice(0,10),-1);
    return displayDay(a.slice(0,10))+(a.slice(0,10)===last?'':' t/m '+displayDay(last))+' · hele dag';
  }
  return displayDay(a.slice(0,10))+' · '+a.slice(11)+' – '+(a.slice(0,10)===b.slice(0,10)?'':displayDay(b.slice(0,10))+' · ')+b.slice(11);
};
export const rosterTitles={create:'Roosterblok toevoegen',edit:'Roosterblok wijzigen',remove:'Roosterblok opheffen',extend:'Rooster verlengen'};
export const blockTitles={ create:'Tijd blokkeren', edit:'Blokkade wijzigen', remove:'Blokkade opheffen', extend:'Reeks verlengen' };
export async function fetchBlocks<T>(query:string, init?:RequestInit):Promise<T>{
  // Only transient reads can be repeated automatically. A write requires confirmation.
  const read=!init?.method || init.method==='GET';
  for(let attempt=0;;attempt++){
    const timeout=AbortSignal.timeout(read?12000:45000);
    const signal=init?.signal ? AbortSignal.any([init.signal,timeout]) : timeout;
    try {
      const response=await fetch(blockEndpoint+query,{...init,signal});
      if (response.status===401) throw new Error('Je sessie is verlopen. Meld je opnieuw aan in een ander tabblad.');
      if (read && response.status>=500) throw new TypeError('read_failed');
      const data=await response.json();
      if (!response.ok) throw new Error(data.error||'Kon de blokkades niet laden.');
      return data;
    } catch (cause) {
      if (!read || init?.signal?.aborted) throw cause;
      if (!(cause instanceof TypeError || cause instanceof SyntaxError || timeout.aborted)) throw cause;
      if (attempt) throw new Error('De blokkades konden niet worden geladen. Controleer je verbinding en probeer opnieuw.');
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
}
export function blockMessage(cause:unknown) {
  return cause instanceof Error && !(cause instanceof TypeError || cause instanceof SyntaxError || cause.name==='TimeoutError') ? cause.message :
    'Geen bevestiging ontvangen. Je invoer blijft staan. Probeer het opnieuw.';
}

function basePattern(target:BlockTarget) {
  const pattern=patternFor(toBrusselsLocalInput(target.startsAt),toBrusselsLocalInput(target.endsAt));
  if (target.bookable) {
    pattern.roster={location:'',offers:null};
    if(pattern.end.slice(0,10)!==pattern.start.slice(0,10)){
      pattern.start=pattern.start.slice(0,10)+'T09:00';
      pattern.end=pattern.start.slice(0,10)+'T17:00';
    }
  }
  if (pattern.start.endsWith('T00:00') && pattern.end.endsWith('T00:00') && pattern.end>pattern.start) {
    pattern.allDay=true;
    pattern.end=addDays(pattern.end.slice(0,10),-1)+'T00:00';
  }
  return pattern;
}

function ChoosePattern({bookable,choose}:{bookable:boolean;choose:(repeat:boolean)=>void}){
  const single=bookable?'Eenmalig roosterblok':'Eenmalige blokkade';
  return <section className="block-editor block-choice">
    <strong>{bookable?'Wanneer wil je afspraken toelaten?':'Wanneer wil je tijd vrijhouden?'}</strong>
    <div>
      <button type="button" onClick={()=>choose(true)}>
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 16C12 10 10 9 7 9a7 7 0 0 0 0 14c6 0 12-14 18-14a7 7 0 0 1 0 14c-3 0-5-1-9-7Z"/></svg>
        Herhalend patroon
      </button>
      <button type="button" onClick={()=>choose(false)}>
        <svg viewBox="0 0 32 32" aria-hidden="true"><rect x="4" y="6" width="24" height="22" rx="4"/><path d="M10 3v6m12-6v6M4 13h24"/><rect x="10" y="18" width="4" height="4" rx="1"/></svg>
        {single}
      </button>
    </div>
    <p>{bookable?'Kies daarna de locatie en de afspraaktypes.':'Tijdens een blokkade kan niemand bij jou een afspraak boeken, ook niet op een andere locatie.'}</p>
  </section>;
}

type Fields={rule:Pattern;patch:(delta:Partial<Pattern>)=>void};
function RosterFields({rule,patch,offers,addLocation}:{offers:RosterOffer[];addLocation:()=>void}&Fields){
  const roster=rule.roster!;
  const locations=[...new Set(offers.map(o=>o.location))];
  const options=offers.filter(o=>o.location===roster.location);
  const selected=roster.offers;
  const [expanded,setExpanded]=useState(!!selected);
  const update=(ids:string[]|null)=>patch({roster:{...roster,offers:ids}});
  const labels=selected?.map(id=>options.find(o=>o.id===id)?.name||'Niet meer beschikbaar');

  return <div className="block-wide roster-options">
    <div className="location-select"><label>Locatie<select required value={roster.location} onChange={e=>{
      patch({roster:{location:e.target.value,offers:null}});setExpanded(false);
    }}>
      <option value="" disabled>Kies een locatie</option>
      {roster.location && !locations.includes(roster.location) && <option disabled value={roster.location}>Niet meer beschikbaar</option>}
      {locations.map(loc=><option key={loc} value={loc}>{locationName(loc,offers)}</option>)}
    </select></label>
      <button type="button" className="block-link" onClick={addLocation}>Locatie toevoegen</button>
    </div>
    {!locations.length && <p className="block-problem">Koppel eerst een boekbaar afspraaktype aan je praktijk of locatie.</p>}
    {options.length>0 && <fieldset><legend>Welke afspraken kunnen cliënten hier boeken?</legend>
      <div className="roster-selection">
        <span>{labels?labels.join(', ')||'Kies minstens één afspraaktype':'Alle afspraaktypes op deze locatie'}</span>
        <button type="button" className="block-link" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
          {expanded?'Lijst sluiten':'Afspraaktypes selecteren'}
        </button>
      </div>
      {expanded && <div className="roster-types">
        <label className="block-check"><input type="checkbox" checked={!selected} onChange={e=>update(e.target.checked?null:[])}/>Alle afspraaktypes op deze locatie</label>
        {options.map(o=><label className="block-check" key={o.id}><input type="checkbox" checked={!selected||selected.includes(o.id)}
          onChange={e=>{
            const current=selected||options.map(item=>item.id);
            update(e.target.checked?[...current,o.id]:current.filter(id=>id!==o.id));
          }}/>{o.name} · {o.duration} min</label>)}
      </div>}
    </fieldset>}
  </div>;
}

function RepeatFields({rule,patch}:Fields){
  const [advanced,setAdvanced]=useState(rule.repeat!=='week'||rule.interval>4);
  const day=rule.start.slice(0,10);
  return <div className="block-wide block-cycle">
    {advanced && <div className="block-grid">
      <label>Herhalen<select value={rule.repeat} onChange={e=>patch({repeat:e.target.value as Pattern['repeat'],interval:1})}>
        <option value="day">Dagelijks</option><option value="week">Wekelijks</option><option value="month">Maandelijks</option>
      </select></label>
      <label>{rule.repeat==='week'?'Aantal weken':rule.repeat==='month'?'Aantal maanden':'Aantal dagen'}
        <input type="number" step={1} required min={1} max={366} value={rule.interval||''} onChange={e=>patch({interval:Number(e.target.value)})}/></label>
    </div>}
    {rule.repeat==='week' && <div className="block-quick">
      <fieldset><legend>Herhaal op</legend><div className="block-week">
        {weekNames.map((name,i)=><button type="button" aria-label={name} key={name} aria-pressed={rule.days.includes(i+1)}
          onClick={()=>patch({days:rule.days.includes(i+1)?rule.days.filter(d=>d!==i+1):[...rule.days,i+1].sort()})}>{name.slice(0,2)}</button>)}
      </div></fieldset>
      {!advanced && <label>Elke<select value={rule.interval} onChange={e=>patch({interval:Number(e.target.value)})}>
        {[1,2,3,4].map(n=><option key={n} value={n}>{n===1?'week':n+' weken'}</option>)}
      </select></label>}
    </div>}
    {rule.repeat==='month' && <label>Per maand<select value={rule.monthly} onChange={e=>patch({monthly:e.target.value as Pattern['monthly']})}>
      {(['date','ordinal','last'] as const).map(mode=><option key={mode} value={mode}>{monthlyLabel(day,mode)}</option>)}
    </select></label>}
    {(!advanced||rule.repeat==='week' && rule.interval>=1 && rule.interval<=4) && <button type="button" className="block-link" aria-expanded={advanced}
      onClick={()=>setAdvanced(!advanced)}>{advanced?'Eenvoudig herhalen':'Uitgebreid herhalen'}</button>}
  </div>;
}

function PatternFields({rule,patch,extend,offers,addLocation}:Fields & {extend:boolean;offers:RosterOffer[];addLocation:()=>void}){
  const day=rule.start.slice(0,10),last=rule.end.slice(0,10);
  const [multi,setMulti]=useState(last!==day);
  const [daysChosen,setDaysChosen]=useState(false);
  const recurring=rule.repeat!=='once';
  const changeDay=(date:string)=>{
    if (!validDay(date)) return;
    const move=!daysChosen && rule.days.length===1 && rule.days[0]===weekday(day);
    patch({start:date+rule.start.slice(10),end:(!multi || last<date?date:last)+rule.end.slice(10),
      days:move?[weekday(date)]:rule.days,until:rule.until<=date || rule.until===addDays(day,84)?addDays(date,84):rule.until});
  };
  return <div className="block-grid">
    {!extend && <>
      {rule.roster && <RosterFields addLocation={addLocation} rule={rule} patch={patch} offers={offers}/>}
      {recurring && <RepeatFields rule={rule} patch={values=>{if(values.days)setDaysChosen(true);patch(values);}}/>}
      {!rule.allDay && <>
        <label>{rule.roster?'Beschikbaar van':'Blokkeren van'}<input type="time" required value={rule.start.slice(11)} onChange={e=>patch({start:day+'T'+e.target.value})}/></label>
        <label>Tot<input type="time" required value={rule.end.slice(11)} onChange={e=>patch({end:last+'T'+e.target.value})}/></label>
      </>}
      {!rule.roster && <div className="block-wide block-flags">
        <label className="block-check"><input type="checkbox" checked={rule.allDay} onChange={e=>patch({allDay:e.target.checked})}/>Hele dag</label>
        <label className="block-check"><input type="checkbox" checked={multi} onChange={e=>{
          setMulti(e.target.checked);if (!e.target.checked) patch({end:day+rule.end.slice(10)});
        }}/>Meerdere dagen</label>
      </div>}
      <label className={!multi?'block-wide':''}>{recurring||multi?'Begindatum':'Datum'}<input type="date" required value={day} onChange={e=>changeDay(e.target.value)}/></label>
      {multi && <label>{rule.allDay?'Laatste dag':'Einddatum'}<input type="date" min={day} value={last} required
        onChange={e=>patch({end:e.target.value+rule.end.slice(10)})}/></label>}
    </>}
    {recurring && <>
      <label>{extend?'Verlengen':'Eindigt'}<select value={rule.stop} onChange={e=>patch({stop:e.target.value as Pattern['stop'],count:rule.count||10})}>
        <option value="until">Tot en met</option><option value="count">Na een aantal keer</option>
      </select></label>
      {rule.stop==='count'?<label>{extend?'Extra momenten':'Aantal keer'}<input type="number" required min={1} max={366} value={rule.count||''} onChange={e=>patch({count:Number(e.target.value)})}/></label>:
        <label>Tot en met<input type="date" required min={day} value={rule.until} onChange={e=>patch({until:e.target.value})}/></label>}
      <small className="block-wide">Een reeks kan tot twaalf maanden duren. Datums die je overslaat, tellen ook mee.</small>
    </>}
    {!extend && !rule.roster && <label className="block-wide">Privénotitie (optioneel)<input maxLength={80} value={rule.reason} placeholder="Alleen voor jou" onChange={e=>patch({reason:e.target.value})}/></label>}
  </div>;
}

function Summary({preview,remove,skip,toggle,canSkip,bookable}:{
  preview:Preview;bookable:boolean;remove:boolean;skip:string[];toggle:(day:string)=>void;canSkip:boolean;
}){
  const [expanded,setExpanded]=useState(false);
  const dates=preview.dates;
  const conflicts=dates.filter(d=>d.conflict && !d.skipped);
  const planned=dates.filter(d=>!d.skipped);
  const count=remove?preview.removed.length:planned.length;
  return <section className="block-preview" aria-label="Voorvertoning">
    <strong>{count} {count===1?'moment':'momenten'} {remove?'opheffen':preview.label!=='Eenmalig'?'· '+preview.label:''}</strong>
    {preview.removed.length>0 && <details open={remove && preview.removed.length<=3}>
      <summary>{remove?(bookable?'Deze roosterblokken vervallen':'Deze blokkades vervallen'):`${preview.removed.length} bestaande momenten worden vervangen`}</summary>
      <ul>{preview.removed.map(row=><li key={row.id}>{displayRange(row.starts_at,row.ends_at)}</li>)}</ul>
    </details>}
    {preview.missing.length>0 && <p>Deze dag komt niet voor in {preview.missing.join(', ')}. Die maanden worden overgeslagen.</p>}
    {conflicts.length>0 && <p className="block-problem" role="alert">{conflicts.length===1?'Eén moment kan niet worden opgeslagen.':`${conflicts.length} momenten kunnen niet worden opgeslagen.`} {canSkip?'Pas de reeks aan of sla de gemarkeerde datums over.':'Pas het tijdstip aan.'}</p>}
    {dates.length>0 && <ul>
      {dates.map((d,i)=>!expanded && i>=3 && i<dates.length-1 && !d.conflict && !d.skipped && !d.adjusted ? null :
        <li key={d.day}>
          <div><span className={d.skipped?'block-strike':''}>{d.start?displayRange(d.start,d.end):displayDay(d.day)}</span>
            {d.adjusted && <small>Afzonderlijk gewijzigd · blijft behouden</small>}
            {d.fixed && d.skipped && <small>Eerder overgeslagen</small>}
            {d.conflict && !d.skipped && <small className="block-problem">{d.conflict}</small>}</div>
          {canSkip && !d.fixed && <label className="block-check"><input type="checkbox" checked={skip.includes(d.day)}
            onChange={()=>toggle(d.day)}/>Overslaan</label>}
        </li>)}
    </ul>}
    {dates.length>4 && <button className="block-link" type="button" onClick={()=>setExpanded(!expanded)}>{expanded?'Minder tonen':`Alle ${dates.length} datums tonen`}</button>}
    {preview.external && <p className="block-problem">We konden niet alle tijdstippen in MijnDiAd nakijken. Controleer ze zelf voor je bevestigt.</p>}
    {preview.warnings.map(text=><p key={text}>{text}</p>)}
  </section>;
}

export default function BlockEditor({target,onSaved,onBusy,onDirty}:{
  target:BlockTarget;onSaved:(message:string)=>void;onBusy:(busy:boolean)=>void;onDirty:(dirty:boolean)=>void;
}){
  const bookable=!!target.bookable;
  const [adding,setAdding]=useState(false);
  const [choosing,setChoosing]=useState(target.action==='create');
  const [offers,setOffers]=useState<RosterOffer[]>();
  const lastRepeat=useRef<Pattern['repeat']>('week');
  const back=useRef<HTMLButtonElement>(null);
  const [retry,setRetry]=useState(0);
  const [optionsRevision,refreshOptions]=useState(0);
  const [context,setContext]=useState<BlockContext|null>(null);
  const [scope,setScope]=useState<Scope>('one');
  const [rule,setRule]=useState(()=>basePattern(target));
  const [preview,setPreview]=useState<Preview|null>(null);
  const [skip,setSkip]=useState<string[]>([]);
  const [accepted,setAccepted]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const token=useRef('');
  const result=useRef<HTMLDivElement>(null);
  const {action,id}=target, remove=action==='remove', extend=action==='extend';
  useEffect(()=>{
    if(!bookable || remove) return;
    const controller=new AbortController();
    fetchBlocks<RosterOffer[]>('?options=roster',{signal:controller.signal}).then(rows=>{
      if(controller.signal.aborted) return;
      setOffers(rows);
      const locations=[...new Set(rows.map(o=>o.location))];
      if(!id && locations.length===1) setRule(r=>({...r,roster:{location:locations[0],offers:null}}));
    }).catch(cause=>{if(!controller.signal.aborted)setError(blockMessage(cause));});
    return ()=>controller.abort();
  },[bookable,id,remove,retry,optionsRevision]);
  useEffect(()=>{
    if (!id) return;
    const controller=new AbortController();
    fetchBlocks<BlockContext>('?id='+id,{signal:controller.signal}).then(data=>{
      if (controller.signal.aborted) return;
      setContext(data);setRule(initialPattern(data,action,'one'));
    }).catch(cause=>{if (!controller.signal.aborted) setError(blockMessage(cause));});
    return ()=>controller.abort();
  },[id,action,retry]);
  useEffect(()=>{
    if(!choosing && !id && (!bookable || offers)) back.current?.focus({preventScroll:true});
  },[choosing,id,bookable,offers]);
  if(choosing) return <ChoosePattern bookable={bookable} choose={repeat=>{
    setRule(r=>({...r,repeat:repeat?lastRepeat.current:'once',interval:r.interval||1,count:r.count||10}));
    setChoosing(false);
  }}/>;
  if ((id && !context) || (bookable && !remove && !offers)) return <p className="block-loading" role="status">{error ? <>
    {error} <button type="button" className="block-link" onClick={()=>{setError('');setRetry(n=>n+1);}}>Opnieuw laden</button>
  </>:'Gegevens laden…'}</p>;
  const reset=()=>{
    setError('');setPreview(null);setAccepted(false);onDirty(true);token.current='';
  };
  const submit=async(selection?:string[])=>{
    if (pending.current) return;
    const save=!!preview && !selection;
    if (!token.current || selection) token.current=crypto.randomUUID();
    if (selection) setSkip(selection);
    const change:Change={action,id:id||null,version:context?.version||null,scope,pattern:rule,skip:selection||skip};
    pending.current=true;setBusy(true);onBusy(true);setError('');
    try {
      const response=await fetchBlocks<{saved:boolean;preview:Preview}>('',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({change,token:token.current,save,fingerprint:preview?.fingerprint,acceptWarnings:accepted}),
      });
      if (response.saved) {
        onSaved(bookable?(remove?'Roosterblok opgeheven.':extend?'Rooster verlengd.':'Roosterblok opgeslagen.'):remove?'Blokkade opgeheven.':extend?'Reeks verlengd.':'Blokkade opgeslagen.');
        return;
      }
      setPreview(response.preview);
      setAccepted(false);
      if (save) setError('De planning is intussen gewijzigd. Controleer het overzicht opnieuw.');
      if (!selection) requestAnimationFrame(()=>result.current?.focus());
    } catch (cause) {
      if (selection) setSkip(skip);
      setError(blockMessage(cause));
      requestAnimationFrame(()=>result.current?.focus());
    } finally {pending.current=false;setBusy(false);onBusy(false);}
  };
  const count=remove?preview?.removed.length:preview?.dates.filter(d=>!d.skipped).length;
  const needsConsent=preview && (preview.external || preview.warnings.length>0);
  const minutes=(s:string)=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
  const span=minutes(rule.end)-minutes(rule.start);
  const selected=rule.roster?.offers;
  const matching=(offers||[]).filter(o=>o.location===rule.roster?.location && (!selected||selected.includes(o.id)));
  const validation=!bookable||remove||!rule.roster?.location?'':!matching.length||selected&&matching.length!==selected.length
    ?'Kies minstens één actief afspraaktype voor deze locatie.':span<=0?'Kies een einduur na het beginuur.':
    (selected?matching.some(o=>o.duration>span):matching.every(o=>o.duration>span))
    ?'Dit blok is te kort. Maak het langer of kies kortere afspraaktypes.':'';
  const disabled=busy || !!(bookable && !remove && (!rule.roster?.location || validation)) || !!(preview && (!count || preview.dates.some(d=>d.conflict&&!d.skipped) || (needsConsent&&!accepted)));
  const verb=remove?'opheffen':extend?'toevoegen':action==='edit'?'wijzigen':bookable?'openstellen':'blokkeren';
  return <><form className="block-editor" onSubmit={e=>{ e.preventDefault(); if(!disabled) void submit(); }}>
    <fieldset disabled={busy} className="block-body">
      {!context && <div className="block-heading">
        <button type="button" ref={back} className="block-link" onClick={()=>{
          if(rule.repeat!=='once')lastRepeat.current=rule.repeat;
          setChoosing(true);setPreview(null);setAccepted(false);setError('');token.current='';
        }}>‹ Terug</button>
        <strong>{rule.repeat==='once'?(bookable?'Eenmalig roosterblok':'Eenmalige blokkade'):'Herhalend patroon'}</strong>
      </div>}
      {context && <div className="block-current">
        <strong>{displayRange(context.current.starts_at,context.current.ends_at)}</strong>
        {context.series && <span>↻ {describePattern(context.series.pattern)} · t/m {displayDay(context.series.through)}</span>}
        {context.series && !extend && <label>{remove?'Wat wil je opheffen?':'Wat wil je wijzigen?'}
          <select value={scope} onChange={e=>{
            const next=e.target.value as Scope;
            reset();setSkip([]);setScope(next);setRule(initialPattern(context,action,next));
          }}>
            <option value="one">Alleen dit moment</option><option value="from">Dit en alle volgende momenten</option>
            <option value="all">Alle toekomstige momenten van deze reeks</option>
          </select>
        </label>}
      </div>}
      {!remove && <PatternFields key={scope} rule={rule} patch={values=>{reset();setRule({...rule,...values});}}
        extend={extend} addLocation={()=>setAdding(true)} offers={offers||[]}/>}
      {validation && <p className="block-problem" role="status">{validation}</p>}
      {bookable && <p className="roster-note">{remove?'Je gewone werkweek geldt dan weer. Bestaande afspraken blijven staan.':'Je kan ook buiten je vaste uren afspraken aanbieden. Tijdens dit blok kunnen cliënten alleen de gekozen afspraaktypes boeken. Je afspraken, blokkades en boekingsregels blijven gelden.'}</p>}
      <div ref={result} className="block-result" tabIndex={-1}>
        {error && <p className="block-problem" role="alert">{error}</p>}
        {preview && <Summary bookable={bookable} preview={preview} remove={remove} skip={skip} canSkip={rule.repeat!=='once'}
          toggle={day=>{onDirty(true);void submit(skip.includes(day)?skip.filter(d=>d!==day):[...skip,day]);}}/>}
        {needsConsent && <label className="block-check"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>Ik heb dit nagekeken en wil doorgaan.</label>}
      </div>
    </fieldset>
    <footer><span>Belgische tijd</span><button className={remove?'unified-agenda__delete':'unified-agenda__save'} type="submit" disabled={disabled}>
      {busy?'Bezig…':!preview?'Voorbeeld bekijken':count+' '+(count===1?'moment':'momenten')+' '+verb}
    </button></footer>
  </form>
  {adding&&<LocationDialog inline onClose={()=>setAdding(false)} onSaved={place=>{
    setAdding(false);reset();
    setRule(r=>({...r,roster:{location:'place:'+place,offers:null}}));
    setOffers(undefined);refreshOptions(n=>n+1);
  }}/>}
  </>;
}
