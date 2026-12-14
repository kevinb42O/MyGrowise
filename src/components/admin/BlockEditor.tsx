import { useEffect, useRef, useState } from 'react';
import { addDays, describePattern, initialPattern, monthlyLabel, patternFor, validDay, weekday, weekNames,
  type BlockAction, type BlockContext, type Change, type Pattern, type Preview, type Scope } from '../../lib/blockPattern';
import { toBrusselsLocalInput } from '../../lib/brusselsTime';
import '../../styles/practice-blocks.css';

export const blockEndpoint='/api/praktijk/blokkades';
export type BlockTarget={ action:BlockAction; id?:string; startsAt:string; endsAt:string };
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
  if (pattern.start.endsWith('T00:00') && pattern.end.endsWith('T00:00') && pattern.end>pattern.start) {
    pattern.allDay=true;
    pattern.end=addDays(pattern.end.slice(0,10),-1)+'T00:00';
  }
  return pattern;
}

function PatternFields({rule,patch,canRepeat,extend,creating}:{
  rule:Pattern; patch:(delta:Partial<Pattern>)=>void; canRepeat:boolean; extend:boolean; creating:boolean;
}){
  const day=rule.start.slice(0,10), last=rule.end.slice(0,10);
  const [multi,setMulti]=useState(last!==day);
  const changeDay=(date:string)=>{
    if (!validDay(date)) return;
    const move=rule.days.length===1 && rule.days[0]===weekday(day);
    patch({start:date+rule.start.slice(10),end:(!multi || last<date?date:last)+rule.end.slice(10),
      days:move?[weekday(date)]:rule.days,until:rule.until<=date || rule.until===addDays(day,84)?addDays(date,84):rule.until});
  };
  return <div className="block-grid">
    {!extend && <>
      <label>Begindatum<input type="date" required value={day} onChange={e=>changeDay(e.target.value)}/></label>
      <label className="block-check"><input type="checkbox" checked={rule.allDay} onChange={e=>patch({allDay:e.target.checked})}/>Hele dag</label>
      {!rule.allDay && <>
        <label>Van<input type="time" required value={rule.start.slice(11)} onChange={e=>patch({start:day+'T'+e.target.value})}/></label>
        <label>Tot<input type="time" required value={rule.end.slice(11)} onChange={e=>patch({end:last+'T'+e.target.value})}/></label>
      </>}
      <label className="block-check"><input type="checkbox" checked={multi} onChange={e=>{
        setMulti(e.target.checked);if (!e.target.checked) patch({end:day+rule.end.slice(10)});
      }}/>Meerdere dagen</label>
      {multi && <label>{rule.allDay?'Laatste dag':'Einddatum'}<input type="date" min={day} value={last} required
        onChange={e=>patch({end:e.target.value+rule.end.slice(10)})}/></label>}
      <label className="block-wide">Privénotitie (optioneel)<input maxLength={80} value={rule.reason} placeholder="Alleen voor jou" onChange={e=>patch({reason:e.target.value})}/></label>
      {canRepeat && <label className="block-wide">Herhalen<select value={rule.repeat} onChange={e=>patch({repeat:e.target.value as Pattern['repeat'],interval:1,count:rule.count||10})}>
        {creating && <option value="once">Eenmalig</option>}<option value="day">Dagelijks</option><option value="week">Wekelijks</option><option value="month">Maandelijks</option>
      </select></label>}
      {rule.repeat!=='once' && <label className="block-wide">{rule.repeat==='week'?'Aantal weken tussen herhalingen':rule.repeat==='month'?'Aantal maanden tussen herhalingen':'Aantal dagen tussen herhalingen'}
        <input type="number" step={1} required min={1} max={366} value={rule.interval||''} onChange={e=>patch({interval:Number(e.target.value)})}/></label>}
      {rule.repeat==='week' && <fieldset className="block-wide"><legend>Op welke dagen?</legend><div className="block-week">
        {weekNames.map((name,i)=><button type="button" aria-label={name} key={name} aria-pressed={rule.days.includes(i+1)}
          onClick={()=>patch({days:rule.days.includes(i+1)?rule.days.filter(d=>d!==i+1):[...rule.days,i+1].sort()})}>{name.slice(0,2)}</button>)}
      </div></fieldset>}
      {rule.repeat==='month' && <label className="block-wide">Per maand<select value={rule.monthly} onChange={e=>patch({monthly:e.target.value as Pattern['monthly']})}>
        {(['date','ordinal','last'] as const).map(mode=><option key={mode} value={mode}>{monthlyLabel(day,mode)}</option>)}
      </select></label>}
    </>}
    {rule.repeat!=='once' && <>
      <label>{extend?'Verlengen':'Eindigt'}<select value={rule.stop} onChange={e=>patch({stop:e.target.value as Pattern['stop'],count:rule.count||10})}>
        <option value="until">Tot en met</option><option value="count">Na een aantal keer</option>
      </select></label>
      {rule.stop==='count'?<label>{extend?'Extra momenten':'Aantal keer'}<input type="number" required min={1} max={366} value={rule.count||''} onChange={e=>patch({count:Number(e.target.value)})}/></label>:
        <label>Tot en met<input type="date" required min={day} value={rule.until} onChange={e=>patch({until:e.target.value})}/></label>}
      <small className="block-wide">Maximaal twaalf maanden per keer. Overgeslagen datums tellen mee voor het aantal.</small>
    </>}
  </div>;
}

function Summary({preview,remove,skip,toggle,canSkip}:{
  preview:Preview;remove:boolean;skip:string[];toggle:(day:string)=>void;canSkip:boolean;
}){
  const [expanded,setExpanded]=useState(false);
  const dates=preview.dates;
  const conflicts=dates.filter(d=>d.conflict && !d.skipped);
  const planned=dates.filter(d=>!d.skipped);
  const count=remove?preview.removed.length:planned.length;
  return <section className="block-preview" aria-label="Voorvertoning">
    <strong>{count} {count===1?'moment':'momenten'} {remove?'opheffen':preview.label!=='Eenmalig'?'· '+preview.label:''}</strong>
    {preview.removed.length>0 && <details open={remove && preview.removed.length<=3}>
      <summary>{remove?'Deze blokkades vervallen':`${preview.removed.length} bestaande momenten worden vervangen`}</summary>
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
    {preview.external && <p className="block-problem">MijnDiAd kon niet voor alle tijdstippen worden gecontroleerd. Kijk deze zelf na voor je bevestigt.</p>}
    {preview.warnings.map(text=><p key={text}>{text}</p>)}
  </section>;
}

export default function BlockEditor({target,onSaved,onBusy,onDirty}:{
  target:BlockTarget;onSaved:(message:string)=>void;onBusy:(busy:boolean)=>void;onDirty:(dirty:boolean)=>void;
}){
  const [retry,setRetry]=useState(0);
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
    if (!id) return;
    const controller=new AbortController();
    fetchBlocks<BlockContext>('?id='+id,{signal:controller.signal}).then(data=>{
      if (controller.signal.aborted) return;
      setContext(data);setRule(initialPattern(data,action,'one'));
    }).catch(cause=>{if (!controller.signal.aborted) setError(blockMessage(cause));});
    return ()=>controller.abort();
  },[id,action,retry]);
  if (id && !context) return <p className="block-loading" role="status">{error ? <>
    {error} <button type="button" className="block-link" onClick={()=>{setError('');setRetry(n=>n+1);}}>Opnieuw laden</button>
  </>:'Blokkade laden…'}</p>;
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
        onSaved(remove?'Blokkade opgeheven.':extend?'Reeks verlengd.':'Blokkade opgeslagen.');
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
  const disabled=busy || !!(preview && (!count || preview.dates.some(d=>d.conflict&&!d.skipped) || (needsConsent&&!accepted)));
  const verb=remove?'opheffen':extend?'toevoegen':action==='edit'?'wijzigen':'blokkeren';
  return <form className="block-editor" onSubmit={e=>{ e.preventDefault(); void submit(); }}>
    <fieldset disabled={busy} className="block-body">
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
        extend={extend} creating={!context} canRepeat={!context || scope!=='one'}/>}
      <div ref={result} className="block-result" tabIndex={-1}>
        {error && <p className="block-problem" role="alert">{error}</p>}
        {preview && <Summary preview={preview} remove={remove} skip={skip} canSkip={rule.repeat!=='once'}
          toggle={day=>{onDirty(true);void submit(skip.includes(day)?skip.filter(d=>d!==day):[...skip,day]);}}/>}
        {needsConsent && <label className="block-check"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>Ik heb dit nagekeken en wil doorgaan.</label>}
      </div>
    </fieldset>
    <footer><span>Belgische tijd</span><button className={remove?'unified-agenda__delete':'unified-agenda__save'} type="submit" disabled={disabled}>
      {busy?'Bezig…':!preview?'Voorbeeld bekijken':count+' '+(count===1?'moment':'momenten')+' '+verb}
    </button></footer>
  </form>;
}
