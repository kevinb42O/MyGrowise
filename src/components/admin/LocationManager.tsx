import { useEffect, useRef, useState } from 'react';
import AgendaDialog from './AgendaDialog';
import '../../styles/practice-blocks.css';

type Place={id:string;name:string;address:string;version:string|null;types:string[]};
type Data={locations:Place[];types:{id:string;name:string;duration:number;bookable:boolean}[]};
const endpoint='/api/praktijk/locaties';
const eventName='practice-locations-saved';
const emptyPlace=():Place=>({id:crypto.randomUUID(),name:'',address:'',version:null,types:[]});
function usePlaces(){
  const [data,setData]=useState<Data>();
  const [error,setError]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError(false);
    fetch(endpoint,{signal:controller.signal}).then(response=>{
      if(!response.ok) throw new Error();
      return response.json();
    }).then(rows=>{if(!controller.signal.aborted)setData(rows);})
      .catch(()=>{if(!controller.signal.aborted)setError(true);});
    // Hide stale versions immediately so a quick second edit uses the saved data.
    const reload=()=>{setData(undefined);setRevision(n=>n+1);};
    window.addEventListener(eventName,reload);
    return ()=>{controller.abort();window.removeEventListener(eventName,reload);};
  },[revision]);
  return {data,error,reload:()=>setRevision(n=>n+1)};
}

export function LocationDialog({place,onClose,onSaved,inline=false}:{
  place?:Place;onClose:()=>void;onSaved:(id:string,archive:boolean)=>void;inline?:boolean;
}){
  const [draft,setDraft]=useState<Place>(()=>place||emptyPlace());
  const {data,error,reload}=usePlaces();
  const [dirty,setDirty]=useState(false);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState('');
  const pending=useRef(false);
  const issue=useRef<HTMLParagraphElement>(null);
  const patch=(values:Partial<Place>)=>{setDraft({...draft,...values});setDirty(true);setProblem('');};
  const bookable=data?.types.some(t=>t.bookable&&draft.types.includes(t.id));
  const save=async(archive:boolean)=>{
    if(pending.current||!data)return;
    if(!archive && draft.name.trim().length<2){
      setProblem('Vul een locatienaam van minstens twee tekens in.');
      requestAnimationFrame(()=>issue.current?.focus());return;
    }
    if(archive && !window.confirm('Locatie ‘'+place?.name+'’ archiveren? Je eerdere afspraken blijven bewaard.'))return;
    pending.current=true;setBusy(true);setProblem('');
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...(archive?place:draft),archive}),signal:AbortSignal.timeout(30000)});
      const result=await response.json();
      if(!response.ok||!result.saved){
        setProblem(result.error||'Opslaan is niet bevestigd. Probeer opnieuw.');
        requestAnimationFrame(()=>issue.current?.focus());return;
      }
      window.dispatchEvent(new Event(eventName));
      onSaved(result.id,archive);
    } catch {
      setProblem('Geen bevestiging ontvangen. Je invoer blijft staan. Probeer opnieuw.');
      requestAnimationFrame(()=>issue.current?.focus());
    } finally {pending.current=false;setBusy(false);}
  };
  return <AgendaDialog title={place?'Locatie bewerken':'Locatie toevoegen'} onDismiss={onClose} busy={busy} dirty={dirty}>
    <form className="block-editor location-editor" onSubmit={e=>{e.preventDefault();void save(false);}}>
      <fieldset className="block-body block-grid" disabled={busy}>
        <label className="block-wide">Naam van de locatie<input required minLength={2} maxLength={70} value={draft.name}
          placeholder="Bijvoorbeeld Brugge" onChange={e=>patch({name:e.target.value})}/></label>
        <label className="block-wide">Adres (optioneel)<input maxLength={125} value={draft.address}
          placeholder="Straat, huisnummer en gemeente" onChange={e=>patch({address:e.target.value})}/></label>
        <small className="block-wide">Cliënten zien deze gegevens bij het boeken en in hun bevestiging.</small>
        <fieldset className="block-wide"><legend>Afspraaktypes op deze locatie</legend>
          {error?<p role="alert">Laden is niet gelukt. <button className="block-link" type="button" onClick={reload}>Opnieuw laden</button></p>:
            !data?<p role="status">Afspraaktypes laden…</p>:!data.types.length?<p>Er zijn nog geen actieve afspraaktypes aan je praktijk gekoppeld.</p>:
            <div className="roster-types">{data.types.map(t=><label key={t.id} className="block-check">
              <input type="checkbox" checked={draft.types.includes(t.id)} disabled={inline&&!t.bookable}
                onChange={e=>patch({types:e.target.checked?[...draft.types,t.id]:draft.types.filter(id=>id!==t.id)})}/>
              <span>{t.name} · {t.duration} min{!t.bookable?' · Alleen medewerker':''}</span>
            </label>)}</div>}
        </fieldset>
        <p className="block-wide roster-note">{inline?'Kies minstens één boekbaar afspraaktype. Je gaat daarna verder met je roosterblok.':
          'De gewone werkweek blijft ongewijzigd. Maak een roosterblok om uren op deze locatie open te stellen.'}</p>
        {problem&&<p ref={issue} tabIndex={-1} role="alert" className="block-wide block-problem">{problem}</p>}
      </fieldset>
      <footer>
        {place&&<button type="button" className="unified-agenda__delete" disabled={busy||!data} onClick={()=>void save(true)}>Archiveren</button>}
        <span/>
        <button type="submit" className="unified-agenda__save" disabled={busy||!data||error||(inline&&!bookable)}>
          {busy?'Bezig…':'Locatie opslaan'}
        </button>
      </footer>
    </form>
  </AgendaDialog>;
}

export default function LocationManager(){
  const {data,error,reload}=usePlaces();
  const [target,setTarget]=useState<Place|'new'>();
  const [notice,setNotice]=useState('');
  return <section id="locaties" className="admin-panel practice-exception-panel">
    <header className="admin-panel__header"><div><h2>Mijn locaties</h2><p>Koppel je afspraaktypes aan één of meer praktijklocaties.</p></div>
      <button type="button" className="admin-button admin-button--primary" onClick={()=>setTarget('new')}>Locatie toevoegen</button>
    </header>
    <div className="block-list">
      {notice&&<p role="status">{notice}</p>}
      {error?<p role="alert">De locaties konden niet geladen worden. <button type="button" className="block-link" onClick={reload}>Opnieuw laden</button></p>:
       !data?<p role="status">Locaties laden…</p>:!data.locations.length?<p>Voeg een praktijklocatie toe voor fysieke afspraken. Online afspraken behouden hun eigen instellingen.</p>:
       data.locations.map(l=><article key={l.id}>
         <div><strong>{l.name}</strong>{l.address&&<span>{l.address}</span>}
           <small>{data.types.filter(t=>l.types.includes(t.id)).map(t=>t.name).join(' · ')||'Nog geen afspraaktypes gekoppeld'}</small>
         </div><div className="block-tools"><button type="button" onClick={()=>setTarget(l)}>Bewerken</button></div>
       </article>)}
    </div>
    {target&&<LocationDialog place={target==='new'?undefined:target} onClose={()=>setTarget(undefined)}
      onSaved={(_,archive)=>{setTarget(undefined);setNotice(archive?'Locatie gearchiveerd.':'Locatie opgeslagen.');}}/>}
  </section>;
}
