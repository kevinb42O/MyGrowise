import AdminSkeleton from './AdminSkeleton';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
export type NewPatient = { firstName: string; lastName: string; email: string; birthDate: string; key: string };
export type ClientChoice = { id: string; name: string; email: string; accountLinked?: boolean };
export default function AgendaClientPicker({ mode, value, onChange, initial, name, onNewChange, initialNew }: {
  mode: 'admin' | 'practice'; value?: string; onChange?: (id: string) => void; initial?: ClientChoice; name?: string;
  onNewChange?: (patient?: NewPatient) => void; initialNew?: NewPatient;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<{ clients: ClientChoice[]; hasMore: boolean }>({ clients: [], hasMore: false });
  const [selected, setSelected] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [creating, setCreating] = useState(Boolean(initialNew));
  const [newPatient, setNewPatient] = useState<NewPatient>(initialNew || { firstName: '', lastName: '', email: '', birthDate: '', key: '' });
  const activeId = selected && (value === undefined || value === selected.id) ? selected.id : '';
  const search = useRef<HTMLInputElement>(null);
  const options = useRef<HTMLUListElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const focusNext = useRef(false);
  useLayoutEffect(() => {
    if (active >= 0) options.current?.children[active]?.scrollIntoView({block:'nearest'});
  }, [active]);
  const changePage = (next: number) => {
    search.current?.focus({preventScroll:true});
    setActive(-1);
    setPage(next);
  };
  useEffect(() => {
    if (creating) return;
    if (search.current) search.current.setCustomValidity('Kies een cliënt uit de zoekresultaten.');
    if (focusNext.current) {
      focusNext.current = false;
      (activeId ? edit : search).current?.focus();
    }
  }, [activeId, creating]);
  useEffect(() => {
    if (!open || creating) { setLoading(false); return; }
    const controller = new AbortController();
    setLoading(true); setResult({ clients: [], hasMore: false }); setActive(-1);
    const timer = window.setTimeout(async () => {
      try {
        const endpoint = mode === 'admin' ? '/api/admin/agenda' : '/api/praktijk/agenda';
        const response = await fetch(endpoint, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'clients', q: query, page }), signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const payload = await response.json();
        if (!controller.signal.aborted) { setResult(payload); setError(''); }
      } catch { if (!controller.signal.aborted) setError('Cliënten konden niet worden geladen.'); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }, query ? 250 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [mode, query, page, retry, open, creating]);
  const choose = (client?: ClientChoice) => {
    focusNext.current = true;
    setOpen(false);
    setResult({clients: [], hasMore: false});
    setActive(-1);
    setQuery('');
    setPage(0);
    setSelected(client);
    onChange?.(client?.id || '');
  };
  const patchNew = (patch: Partial<NewPatient>) => { const next = { ...newPatient, ...patch }; setNewPatient(next); onNewChange?.(next); };
  return <div className="agenda-client-picker is-wide">
    <div className="client-picker-tabs"><button type="button" aria-pressed={!creating} onClick={() => { if (creating) { setCreating(false); onNewChange?.(undefined); } }}>Bestaande cliënt</button>
      <button type="button" aria-pressed={creating} onClick={() => {
        if (creating) return;
        const next = { ...newPatient, key: newPatient.key || crypto.randomUUID() };
        setOpen(false); setQuery(''); setPage(0); setCreating(true); setNewPatient(next); onChange?.(''); setSelected(undefined); onNewChange?.(next);
      }}>Nieuwe cliënt</button></div>
    {creating ? <div className="practice-grid">
      <input type="hidden" name="submission_key" value={newPatient.key} />
      <label>Voornaam<input name="new_first_name" required maxLength={60} autoComplete="given-name" value={newPatient.firstName} onChange={event => patchNew({ firstName: event.target.value })} /></label>
      <label>Achternaam<input name="new_last_name" required maxLength={60} autoComplete="family-name" value={newPatient.lastName} onChange={event => patchNew({ lastName: event.target.value })} /></label>
      <label>E-mailadres<input name="new_email" type="email" required maxLength={254} autoComplete="off" value={newPatient.email} onChange={event => patchNew({ email: event.target.value })} /></label>
      <label>Geboortedatum<input name="new_birth_date" type="date" required min="1900-01-01" value={newPatient.birthDate} onChange={event => patchNew({ birthDate: event.target.value })} /></label>
      <p className="is-wide">Kijk eerst of de cliënt al een dossier heeft. De overige gegevens kan je later aanvullen.</p>
    </div> : <div onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <input type="hidden" name={name} value={activeId} />
    {selected && activeId ? <div className="agenda-selected-client">
      <div role="status"><small>Geselecteerde cliënt</small><strong>{selected.name}</strong><span>{selected.email}</span></div>
      <button ref={edit} type="button" onClick={() => choose()}>Wijzig</button>
    </div> : <>
    <label htmlFor={`${id}-search`}><span>Zoek cliënt</span></label>
    <input ref={search} required id={`${id}-search`} type="search" autoComplete="off" value={query} placeholder="Voornaam, familienaam of e-mailadres…"
      role="combobox" aria-autocomplete="list" aria-expanded={open} aria-controls={open ? `${id}-options` : undefined} aria-activedescendant={open && result.clients[active] ? `${id}-option-${active}` : undefined}
      onFocus={() => setOpen(true)} onChange={event => { setActive(-1); setResult({clients:[],hasMore:false}); setQuery(event.target.value); setPage(0); setOpen(true); }}
      onKeyDown={event => {
        if(event.key==='Escape'&&open){event.stopPropagation();setOpen(false);}
        if(event.key==='ArrowDown'||event.key==='ArrowUp'){
          event.preventDefault();
          setOpen(true);
          if (open && !loading && result.clients.length)
            setActive(value=>Math.max(0,Math.min(result.clients.length-1,value+(event.key==='ArrowDown'?1:-1))));
        }
        if(event.key==='Enter' && open && !event.nativeEvent.isComposing){
          event.preventDefault();
          const list = options.current;
          const row = list?.children[active];
          if (!list || !row || loading || !result.clients[active]) return;
          const box = row.getBoundingClientRect();
          const bounds = list.getBoundingClientRect();
          if (box.top < bounds.top || box.bottom > bounds.bottom || box.bottom <= 0 || box.top >= window.innerHeight) {
            row.scrollIntoView({block:'nearest'});
            return;
          }
          choose(result.clients[active]);
        }
      }}/>
    {open && loading && <AdminSkeleton variant="rows" />}
    {open&&<ul ref={options} aria-busy={loading} id={`${id}-options`} role="listbox" aria-label="Cliënten">
      {result.clients.map((client,index)=><li key={client.id} id={`${id}-option-${index}`} role="option" aria-selected={active===index}>
        <button type="button" onClick={()=>choose(client)}><strong>{client.name}</strong><small>{client.email}</small></button>
      </li>)}
    </ul>}
    <p>Kies een cliënt uit de zoekresultaten.</p>
    </>}
    {selected&&activeId&&selected.accountLinked===false&&<p>Koppel het account van de cliënt in het dossier. Dan ziet de cliënt de afspraak ook bij ‘Mijn begeleiding’. <a href={`${mode==='practice'?'/praktijk':'/admin'}/clienten/${selected.id}`}>Dossier openen</a></p>}
    {open && <div className={loading ? 'sr-only' : 'agenda-client-picker__status'} role="status">{loading ? 'Cliënten laden…' : error || (!result.clients.length ? 'Geen cliënten gevonden.' : '')}</div>}
      {open && error && <button type="button" onClick={() => setRetry(retry + 1)}>Opnieuw laden</button>}
      {open && !loading && (page > 0 || result.hasMore) && <div className="agenda-client-picker__pages">
        <button type="button" disabled={!page} onClick={() => changePage(page - 1)}>Vorige</button><span>Pagina {page + 1}</span>
        <button type="button" disabled={!result.hasMore} onClick={() => changePage(page + 1)}>Volgende</button>
      </div>}
    </div>}
  </div>;
}
