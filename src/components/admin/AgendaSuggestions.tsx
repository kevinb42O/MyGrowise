import { useEffect, useMemo, useState } from 'react';
import { matchingSlots, validSlots, weeksFrom, type SlotFilters, type SlotChoice, type AgendaSlot } from '../../lib/agendaSuggestions';

const dayLabel = new Intl.DateTimeFormat('nl-BE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Brussels' });
const weekdays = ['Zondag','Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag'];

export function useAgendaSuggestions(endpoint: string, offerId: string, duration: number, after: number, refresh: number) {
  const [data, setData] = useState<{ key: string; slots: AgendaSlot[]; manualOnly?: boolean; failed?: boolean }>();
  const [retry, setRetry] = useState(0);
  const [filters, setFilters] = useState<SlotFilters>({ from: '', weekday: '', period: '' });
  const [offset, setOffset] = useState(0);
  const key = offerId ? [endpoint, offerId, refresh, retry].join(':') : '';
  useEffect(() => {
    if (!key) { setData(undefined); return; }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    let disposed = false;
    fetch(endpoint + '?offer=' + encodeURIComponent(offerId), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error();
        const result = await response.json();
        if (!Array.isArray(result.slots)) throw Error();
        if (!disposed) setData({ key, slots: result.slots, manualOnly: result.manualOnly });
      })
      .catch(() => { if (!disposed) setData({ key, slots: [], failed: true }); })
      .finally(() => window.clearTimeout(timeout));
    return () => { disposed = true; controller.abort(); window.clearTimeout(timeout); };
  }, [key, endpoint, offerId]);
  useEffect(() => { setOffset(0); }, [offerId, filters]);
  const current = data?.key === key ? data : undefined;
  const slots = useMemo(() => validSlots(current?.slots || [], duration, after), [current, duration, after]);
  const matches = useMemo(() => matchingSlots(slots, filters), [slots, filters]);
  const index = offset < matches.length ? offset : 0;
  const choices = useMemo(() => matches.slice(index, index + 3), [matches, index]);
  return { slots, choices, matches, filters, setFilters, index, setOffset, after, count: matches.length,
    loading: !!key && !current, failed: current?.failed, manualOnly: current?.manualOnly,
    retry: () => setRetry(value => value + 1) };
}

export default function AgendaSuggestions({ model, start, choose, unavailable, refresh }: {
  model: ReturnType<typeof useAgendaSuggestions>; start: string; choose: (slot: SlotChoice) => void; unavailable: boolean; refresh: () => void;
}) {
  const { filters, setFilters, index, count, choices } = model;
  const patch = (values: Partial<SlotFilters>) => setFilters({ ...filters, ...values });
  const filtered = Boolean(filters.from || filters.weekday || filters.period);
  return <section className="agenda-options" aria-label="Passende momenten">
    <div><strong>Passende momenten</strong><small>90 dagen</small></div>
    {!model.manualOnly && <details>
      <summary>{filtered ? 'Zoekvoorkeuren actief' : 'Zoekvoorkeuren'}</summary>
      <label>Vanaf<input type="date" value={filters.from} onChange={e => patch({ from: e.target.value })}/></label>
      <div className="agenda-weeks" role="group" aria-label="Vanaf de eerst mogelijke dag">
        {[1, 2, 4].map(weeks => {
          const date = weeksFrom(model.after, weeks);
          return <button key={weeks} type="button" aria-pressed={filters.from === date} onClick={() => patch({ from: date })}>
            +{weeks} {weeks === 1 ? 'week' : 'weken'}
          </button>;
        })}
      </div>
      <div>
        <label>Weekdag<select value={filters.weekday} onChange={e => patch({weekday:e.target.value})}>
          <option value="">Alle dagen</option>
          {[1,2,3,4,5,6,0].map(day => <option key={day} value={day}>{weekdays[day]}</option>)}
        </select></label>
        <label>Dagdeel<select value={filters.period} onChange={e => patch({period:e.target.value})}>
          <option value="">Hele dag</option><option value="am">Ochtend</option><option value="pm">Middag</option><option value="evening">Avond</option>
        </select></label>
      </div>
      {filtered && <button className="agenda-text-button" type="button" onClick={() => patch({from:'',weekday:'',period:''})}>Voorkeuren wissen</button>}
    </details>}
    {unavailable || model.failed ? <p role="status">Geen betrouwbare beschikbaarheid. <button type="button" className="agenda-text-button" onClick={unavailable ? refresh : model.retry}>Opnieuw zoeken</button></p>
      : model.loading ? <p role="status">Vrije momenten zoeken…</p>
      : model.manualOnly ? <p>Plan deze afspraak zelf in. Kies een uur in de agenda.</p>
      : !count ? <p role="status">{filtered ? 'Geen vrije momenten die bij deze voorkeuren passen.' : 'De komende 90 dagen kan je hiervoor geen vrije momenten online boeken.'}</p>
      : <>
        {choices.map(slot => <button key={slot.startsAt} className="agenda-option" type="button" aria-pressed={slot.local === start} onClick={() => choose(slot)}>
          <span>{dayLabel.format(new Date(slot.startsAt))}</span><b>{slot.local.slice(11)} – {slot.end.slice(11)}</b>
        </button>)}
        {count > 3 && <div>
          <button type="button" disabled={!index} className="agenda-text-button" onClick={() => model.setOffset(index - 3)}>Vorige</button>
          <button type="button" disabled={index + 3 >= count} className="agenda-text-button" onClick={() => model.setOffset(index + 3)}>Volgende momenten</button>
        </div>}
      </>}
  </section>;
}
