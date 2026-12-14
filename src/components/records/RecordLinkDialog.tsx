import {useEffect, useRef, useState, type FormEvent} from 'react';
import type {Identity, Options} from '../../lib/recordLink';
import './record-link.css';

async function request<T>(body:object,signal?:AbortSignal):Promise<T> {
  const response=await fetch('/api/admin/clienten/koppeling',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal,
  });
  const result=await response.json().catch(()=>null);
  if (!response.ok || !result) throw new Error(result?.error || 'Vernieuw de pagina en probeer opnieuw.');
  return result;
}
const errorText=(error:unknown)=>error instanceof Error && !(error instanceof TypeError)
  ? error.message : 'Controleer je verbinding en probeer opnieuw.';

function Person({person,label}:{person:Identity;label:string}) {
  return <div className="rl-person">
    <span>{label}</span>
    <strong>{person.name || 'Naam niet ingevuld'}</strong>
    <span>{person.email || 'Geen e-mailadres'}</span>
    {person.confirmed===false && <span className="rl-warning">E-mailadres nog niet bevestigd</span>}
  </div>;
}

type Review={account:Identity;record:Identity|null};
export default function RecordLinkDialog({initial,practice}:{initial:Options|null;practice:boolean}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const title=useRef<HTMLHeadingElement>(null);
  const pending=useRef<AbortController|null>(null);
  const [options,setOptions]=useState(initial);
  const [term,setTerm]=useState('');
  const [page,setPage]=useState(1);
  const [review,setReview]=useState<Review|null>(null);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [target,setTarget]=useState('');
  const base=practice?'/praktijk/clienten/':'/admin/clienten/';
  const recordURL=(id:string)=>base+id+'?onderdeel=gegevens';
  const accountFirst=options?.source.kind==='account';
  const createLabel='Nieuw dossier aanmaken';
  const chooseLabel=accountFirst?'Bestaand dossier koppelen':'Klantaccount koppelen';
  const source=options?.source;

  async function search(id:string,kind:Identity['kind'],searchTerm='',next=1) {
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setError('');setLoading(true);
    try {
      const data=await request<Options>({action:'search',kind,id,search:searchTerm,page:next},controller.signal);
      if(controller.signal.aborted) return;
      setOptions(data);setTerm(searchTerm);setPage(next);
    } catch (e) {
      if(!controller.signal.aborted) setError(errorText(e));
    } finally { if(!controller.signal.aborted) setLoading(false); }
  }

  // One dialog serves every row in the directory, including dynamically filtered results.
  useEffect(()=>{
    if(initial) return;
    function open(id:string){
      setTarget(id);setReview(null);setOptions(null);setTerm('');setPage(1);
      dialog.current?.showModal();
      void search(id,'account');
    }
    function click(event:MouseEvent){
      if(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return;
      const link=event.target.closest<HTMLElement>('[data-link-customer]');
      if(!link?.dataset.linkCustomer) return;
      event.preventDefault();open(link.dataset.linkCustomer);
    }
    function submit(event:SubmitEvent){
      const form=event.target;
      if(!(form instanceof HTMLFormElement) || !form.hasAttribute('data-review-customer')) return;
      event.preventDefault();
      const id=new FormData(form).get('customer_user_id');
      if(typeof id==='string' && id) open(id);
    }
    document.addEventListener('click',click);
    document.addEventListener('submit',submit);
    return ()=>{document.removeEventListener('click',click);document.removeEventListener('submit',submit);pending.current?.abort();};
  },[initial]);

  function show(next:Review|null) {
    setError('');setReview(next);
    if(!dialog.current?.open) dialog.current?.showModal();
    requestAnimationFrame(()=>{title.current?.focus();dialog.current?.scrollTo(0,0);});
  }
  function reviewChoice(item:Identity|null) {
    if(source) show(accountFirst ? {account:source,record:item} : {account:item!,record:source});
  }
  async function confirm(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(!review || saving) return;
    const form=new FormData(event.currentTarget);
    setSaving(true);setError('');
    try {
      const {recordId}=await request<{recordId:string}>({
        action:'confirm',...review,create:!review.record,assignee:form.get('assignee')||null,
        check:form.get('check')||'',verified:form.get('verified')==='on',
      });
      window.location.assign(recordURL(recordId)+'&melding=account_gekoppeld');
    } catch(e) { setError(errorText(e));setSaving(false); }
  }
  const link=options?.linked;
  const openLink=link && <a className="admin-button" href={link.kind==='record'?recordURL(link.id):'/admin/klanten/'+link.id}>
    {link.kind==='account'?'Klantenfiche openen':link.archived?'Gearchiveerd dossier bekijken':'Dossier openen'}
  </a>;
  const canCreate=accountFirst && !options?.hasExact && !options?.taken && !source?.partner;
  const createButton=canCreate && <button type="button" className="admin-button rl-primary" onClick={()=>reviewChoice(null)}>{createLabel}</button>;
  const mismatch=review?.record && (review.record.email!==review.account.email ||
    review.record.name?.toLowerCase()!==review.account.name?.toLowerCase());
  const blocked=mismatch && !review?.account.confirmed;
  const heading=review ? review.record?'Koppeling controleren':createLabel : source && !source.partner ? chooseLabel : 'Cliëntendossier';
  const first=initial?.items[0];
  const takenMessage='Er is al een dossier met dit e-mailadres aan een ander account gekoppeld. Controleer dit bij de cliënt.';
  const standalone=initial?.source.kind==='account';
  return <>
    {initial && <section id="dossier" className={standalone?"admin-panel rl-panel rl-customer":"admin-panel rl-panel"}>
      <div>
        <h2>{initial.source.kind==='account'?'Cliëntendossier':'Klantaccount'}</h2>
        <p>{initial.source.partner ? (initial.linked ? [initial.linked.name,initial.linked.email].filter(Boolean).join(' · ') : 'Al gekoppeld. De gegevens zijn niet beschikbaar.')
          : initial.source.archived ? 'Herstel het dossier om een account te koppelen.'
          : initial.taken ? takenMessage
          : initial.hasExact ? 'Hetzelfde e-mailadres gevonden. Controleer of dit dezelfde cliënt is.'
          : initial.total ? 'Er is een mogelijke overeenkomst op naam. Controleer de gegevens voor je verdergaat.'
          : initial.source.kind==='account'?'Nog geen dossier gekoppeld.':'Nog geen klantaccount gekoppeld.'}</p>
      </div>
      <div className="rl-actions">
        {initial.source.partner ? openLink : !initial.source.archived && <>
          {first?.archived && <a href={recordURL(first.id)} className="admin-button">Gearchiveerd dossier bekijken</a>}
          <button type="button" className="admin-button" onClick={()=>show(null)}>{chooseLabel}</button>
          {initial.total===0 && createButton}
        </>}
      </div>
    </section>}
    <dialog className="rl-dialog" ref={dialog} aria-labelledby="rl-heading"
      onCancel={e=>{if(saving)e.preventDefault();}}
      onClose={()=>{pending.current?.abort();setReview(null);setOptions(initial);setError('');setLoading(false);setTerm('');setPage(1);}}>
      <header>
        <h2 ref={title} tabIndex={-1} id="rl-heading">{heading}</h2>
        <button type="button" className="rl-text" disabled={saving} onClick={()=>dialog.current?.close()}>Sluiten</button>
      </header>
      {review ? <form onSubmit={confirm} className="rl-content">
        <Person person={review.account} label="Klantaccount"/>
        {review.record ? <Person person={review.record} label="Cliëntendossier"/> :
          <>
            <p>Je maakt een dossier met de naam en het e-mailadres hierboven. Het wordt meteen aan dit account gekoppeld.</p>
            <label>Toewijzen aan (optioneel)
              <select name="assignee" disabled={saving}>
                <option value="">Nog niet toewijzen</option>
                {options?.staff.map(member=><option key={member.id} value={member.id}>{member.name}</option>)}
              </select>
            </label>
          </>}
        {mismatch && <div className="rl-caution">
          <strong>De naam of het e-mailadres verschilt.</strong>
          <p>{blocked?'Laat de klant eerst het e-mailadres van het account bevestigen.':
            'Controleer bij de cliënt of beide gegevens van dezelfde persoon zijn. Het e-mailadres in het dossier blijft behouden.'}</p>
          {!blocked && <label>Typ het e-mailadres van het klantaccount ter controle
            <input name="check" type="email" autoComplete="off" maxLength={254} required disabled={saving}/>
          </label>}
        </div>}
        {!blocked && <>
          <p>De klant kan via dit account ook eerdere afspraken zien. Interne verslagen blijven privé.</p>
          <label className="rl-verify"><input type="checkbox" name="verified" required disabled={saving}/>
            <span>{review.record?'Ik heb gecontroleerd dat dit dezelfde cliënt is.':'Ik heb gecontroleerd dat deze cliënt nog geen dossier heeft.'}</span>
          </label>
        </>}
        {error && <p role="alert">{error}</p>}
        <div className="rl-actions">
          <button className="admin-button" type="button" disabled={saving} onClick={()=>show(null)}>Terug</button>
          {!blocked && <button className="admin-button rl-primary" type="submit" disabled={saving}>
            {saving?'Bezig met koppelen…':review.record?'Koppeling bevestigen':'Aanmaken en koppelen'}
          </button>}
        </div>
      </form> : <div className="rl-content">
        {source && options && <>
          <Person person={source} label={accountFirst?'Klantaccount':'Cliëntendossier'}/>
          {source.partner ? <>{openLink || <p>Al gekoppeld. Vernieuw de pagina.</p>}</> :
          <>
            <form className="rl-search" onSubmit={event=>{
              event.preventDefault();
              void search(source.id,source.kind,String(new FormData(event.currentTarget).get('q')||'').trim());
            }}>
              <label>{accountFirst?'Dossier zoeken op naam of e-mailadres':'Account zoeken op naam of e-mailadres'}
                <input type="search" name="q" defaultValue={term} maxLength={254} autoComplete="off" placeholder="Naam of e-mailadres"/>
              </label>
              <button type="submit" className="admin-button" disabled={loading}>Zoeken</button>
            </form>
            {!loading && !error && <>
              <p role="status">{term ? (options.total ? options.total+' gevonden' : 'Geen beschikbaar resultaat. Probeer een andere naam of een ander e-mailadres.') :
                options.total ? 'Mogelijke overeenkomsten op naam of e-mailadres' : 'Geen overeenkomst op naam of e-mailadres gevonden.'}</p>
              {term && <button className="rl-text" type="button" onClick={()=>{
                const input=dialog.current?.querySelector<HTMLInputElement>('.rl-search input');
                if(input) input.value='';
                void search(source.id,source.kind);
              }}>Zoekopdracht wissen</button>}
              <ul>{options.items.map(item=><li key={item.id}>
                <Person person={item} label={item.archived?'Gearchiveerd':item.email && item.email===source.email?'Zelfde e-mailadres':
                  item.name?.toLowerCase()===source.name?.toLowerCase()?'Zelfde naam':'Andere gegevens'}/>
                {item.archived?<a className="admin-button" href={recordURL(item.id)}>Dossier bekijken</a>:
                  <button type="button" className="admin-button" onClick={()=>reviewChoice(item)}>Kiezen</button>}
              </li>)}</ul>
              {options.total>10 && <div className="rl-actions">
                {page>1 && <button type="button" className="admin-button" onClick={()=>search(source.id,source.kind,term,page-1)}>Vorige</button>}
                {page*10<options.total && <button type="button" className="admin-button" onClick={()=>search(source.id,source.kind,term,page+1)}>Volgende</button>}
              </div>}
              {options.taken && <p>{takenMessage}</p>}
              {accountFirst && options.hasExact && (term || options.items.some(i=>i.archived)) &&
                <p>{term?'Er bestaat al een dossier met dit e-mailadres. Wis de zoekopdracht om het te bekijken.':'Herstel een gearchiveerd dossier voor je het koppelt.'}</p>}
              {createButton}
            </>}
          </>}
        </>}
        {loading && <p role="status">Gegevens ophalen…</p>}
        {error && <><p role="alert">{error}</p>{!source && <button className="admin-button" type="button" onClick={()=>search(target,'account')}>Opnieuw proberen</button>}</>}
      </div>}
    </dialog>
  </>;
}
