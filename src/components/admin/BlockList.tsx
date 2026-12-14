import { useEffect, useState } from 'react';
import { agendaStart } from '../../lib/brusselsTime';
import { addDays, describePattern, locationName, type RosterOffer, type Block, type BlockContext } from '../../lib/blockPattern';
import type { BlockSummary } from '../../lib/practiceBlocks';
import AgendaDialog from './AgendaDialog';
import BlockEditor, { blockMessage, blockTitles, rosterTitles, displayDay, displayRange, fetchBlocks, type BlockTarget } from './BlockEditor';

type ListPage={offers:RosterOffer[];rows:BlockSummary[];more:boolean};
type Entry=Pick<Block,'id'|'starts_at'|'ends_at'|'series_id'>;
export default function BlockList({bookable=false}:{bookable?:boolean}){
  const [target,setTarget]=useState<BlockTarget|null>(null);
  const [busy,setBusy]=useState(false);
  const [dirty,setDirty]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const [page,setPage]=useState(0);
  const [revision,setRevision]=useState(0);
  const [list,setList]=useState<ListPage>();
  const [selected,setSelected]=useState('');
  const [details,setDetails]=useState<BlockContext>();
  useEffect(()=>{
    const refresh=()=>{
      if (!target && document.visibilityState==='visible') setRevision(n=>n+1);
    };
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('online',refresh);
    if(bookable) window.addEventListener('practice-locations-saved',refresh);
    return ()=>{
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('online',refresh);
      window.removeEventListener('practice-locations-saved',refresh);
    };
  },[target,bookable]);
  useEffect(()=>{
    if (!dirty) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  useEffect(()=>{
    const controller=new AbortController();
    setError('');setList(undefined);setSelected('');
    fetchBlocks<ListPage>('?page='+page+(bookable?'&kind=roster':''),{signal:controller.signal}).then(data=>{
      if (controller.signal.aborted) return;
      if (!data.rows.length && page>0) setPage(page-1);
      else setList(data);
    }).catch(cause=>{if (!controller.signal.aborted) setError(blockMessage(cause));});
    return ()=>controller.abort();
  },[page,revision,bookable]);
  useEffect(()=>{
    setDetails(undefined);
    if (!selected) return;
    const controller=new AbortController();
    fetchBlocks<BlockContext>('?id='+selected,{signal:controller.signal}).then(data=>{
      if (!controller.signal.aborted) setDetails(data);
    }).catch(cause=>{if (!controller.signal.aborted) setError(blockMessage(cause));});
    return ()=>controller.abort();
  },[selected]);

  const open=(action:BlockTarget['action'], row?:Entry)=>{
    setNotice('');
    const startsAt=row?.starts_at||(bookable?addDays(agendaStart(undefined).slice(0,10),1)+'T09:00':agendaStart(undefined));
    const endsAt=row?.ends_at||new Date(Date.parse(startsAt+'Z')+(bookable?8:1)*3600000).toISOString().slice(0,16);
    setTarget({action,bookable,id:row?.id,startsAt,endsAt});
  };
  const close=()=>{setTarget(null);setDirty(false);};
  const buttons=(row:Entry)=><div className="block-tools">
    {Date.parse(row.starts_at)>Date.now() && <button type="button" onClick={()=>open('edit',row)}>Wijzigen</button>}
    {(!row.series_id || Date.parse(row.starts_at)>Date.now()) && <button type="button" onClick={()=>open('remove',row)}>Opheffen</button>}
  </div>;
  return <section className="admin-panel practice-exception-panel" data-kind={bookable?"roster":"block"}>
    <header className="admin-panel__header"><div><h2>{bookable?'Boekbare roosterblokken':'Afwijkingen & blokkades'}</h2><p>{bookable?'Kies waar je werkt en welke afspraken cliënten dan kunnen boeken. Buiten die uren geldt je gewone werkweek.':'Wil je tijd vrijhouden? Blokkeer één moment of laat het terugkomen.'}</p></div>
      <button type="button" className="admin-button admin-button--primary" onClick={()=>open('create')}>{bookable?'Roosterblok toevoegen':'Tijd blokkeren'}</button>
    </header>
    <div className="block-list">
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error} <button type="button" className="block-link" onClick={()=>setRevision(n=>n+1)}>Opnieuw laden</button></p>}
      {!list && !error && <p role="status">{bookable?'Roosterblokken laden…':'Blokkades laden…'}</p>}
      {list && !list.rows.length && <p>{bookable?'Geen geplande roosterblokken.':'Geen geplande blokkades.'}</p>}
      {list?.rows.map(row=><article key={row.id}>
        <div><strong>{row.definition?'↻ '+describePattern(row.definition.pattern):displayRange(row.starts_at,row.ends_at)}</strong>
          {row.definition && <span>{row.remaining} {row.remaining===1?'moment':'momenten'} · t/m {displayDay(row.definition.through)} · eerstvolgende op {displayRange(row.starts_at,row.ends_at)}</span>}
          {row.roster && <span>{locationName(row.roster.location,list.offers)} · {row.roster.offers?.map(id=>list.offers.find(o=>o.id===id)?.name||'Niet meer beschikbaar').join(', ')||'Alle afspraaktypes op deze locatie'}</span>}
          {row.private_reason && <small>{row.private_reason}</small>}</div>
        {row.series_id?<div className="block-tools">
          <button type="button" aria-expanded={selected===row.id} onClick={()=>setSelected(selected===row.id?'':row.id)}>
            {selected===row.id?'Datums sluiten':'Bekijk datums'}
          </button>
          {!row.definition?.closed && <button type="button" onClick={()=>open('extend',row)}>Verlengen</button>}
        </div>:buttons(row)}
        {selected===row.id && <div className="block-dates">
          {!details && !error && <span>Datums laden…</span>}
          {details?.future.map(item=><div key={item.id}><span>{displayRange(item.starts_at,item.ends_at)}{item.adjusted?' · gewijzigd':''}</span>{buttons(item)}</div>)}
          {details && !details.future.length && <span>Dit is het laatste moment en het is al begonnen.</span>}
        </div>}
      </article>)}
      {list && (page>0 || list.more) && <div className="block-tools">
        <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Vorige</button>Pagina {page+1}
        <button type="button" disabled={!list.more} onClick={()=>setPage(page+1)}>Volgende</button>
      </div>}
    </div>
    {target && <AgendaDialog title={(bookable?rosterTitles:blockTitles)[target.action]} onDismiss={close} busy={busy} dirty={dirty}>
      <BlockEditor target={target} onBusy={setBusy} onDirty={setDirty} onSaved={message=>{
        close();setNotice(message);setRevision(n=>n+1);
      }}/>
    </AgendaDialog>}
  </section>;
}
