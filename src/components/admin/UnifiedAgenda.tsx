import BlockEditor, {blockTitles, rosterTitles, type BlockTarget} from './BlockEditor';
import { agendaRefreshDelay } from '../../lib/agendaRefresh';
import NavigationToggleIcon from './NavigationToggleIcon';
import AdminSkeleton from './AdminSkeleton';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import luxon3Plugin from '@fullcalendar/luxon3';
import nlLocale from '@fullcalendar/core/locales/nl';
import type { DatesSetArg, EventApi, EventChangeArg, EventInput } from '@fullcalendar/core';
import { agendaStart, fromBrusselsLocalInput, toBrusselsLocalInput } from '../../lib/brusselsTime';
import AgendaClientPicker, {type NewPatient} from './AgendaClientPicker';
import AgendaPanel from './AgendaPanel';
import AgendaSuggestions, { useAgendaSuggestions } from './AgendaSuggestions';
import type { SlotChoice } from '../../lib/agendaSuggestions';
import type { ClientChoice } from './AgendaClientPicker';
import {appointmentChoices,appointmentTherapists,initialPractitioner,type AppointmentChoice} from '../../lib/appointmentChoices';
import {bookingOutcomeLabel} from '../../lib/bookingOutcome';

type Source = 'mygrowise' | 'itransform' | 'block' | 'availability';
type Mode = 'admin' | 'practice';
type Item = {
  id: string; source: Source; title: string; subtitle: string; startsAt: string; endsAt: string; status: string;
  kind: 'appointment' | 'personal' | 'block' | 'availability'; location: string; color: string; editable: boolean;
  practitionerId?: string | null; practitionerName?: string; patientId?: string | null; externalSource?: 'mijndiad' | null; externalUrl?: string | null;
  cancellationCategory?: string; noShowBilling?: string;
  seriesId?: string; seriesLabel?: string; canExtend?: boolean; offerId?: string; suggested?: boolean; selected?: boolean; revision?: string; conflict?: boolean; offerIds?: string[];
};
type CalendarRange = { from: string; to: string; date: string; view: string };
type TimeRange = { startsAt: string; endsAt: string };
type EventFields = TimeRange & { title: string; kind: 'appointment' | 'personal' | 'block'; location: string; color: string;
  practitionerId: string; calendarScope: 'mygrowise' | 'itransform'; revision?: string; id?: string };
type Offer = AppointmentChoice;
type Editor =
  | { type: 'choose'; dates: TimeRange; suggestedOffer?: string }
  | { type: 'detail'; item: Item }
  | { type: 'event'; fields: EventFields }
  | { type: 'block'; fields: BlockTarget }
  | { type: 'booking'; fields: { startsAt: string; patientId: string; offerId: string; practitionerId?: string; newPatient?: NewPatient }; original?: Item; client?: ClientChoice; after?: string };
type CalendarSync = { enabled: boolean; lastSuccessAt: string | null; lastError: string | null; pendingMissing: number;
  coverageUncertain: number; coverageUntil: string | null; nextCheckAt?: string | null; retryAfterSeconds?: number | null };
type Payload = { events: Item[]; practitioners?: { id: string; name: string; active: boolean }[];
  canUseItransform?: boolean; sync?: CalendarSync | null; availabilityUnknown?: boolean };

const plugins = [dayGridPlugin, timeGridPlugin, interactionPlugin, listPlugin, luxon3Plugin];
const zone = 'Europe/Brussels';
const dateTime = new Intl.DateTimeFormat('nl-BE', { dateStyle: 'medium', timeStyle: 'short', timeZone: zone });
const clockTime = new Intl.DateTimeFormat('nl-BE', { hour: '2-digit', minute: '2-digit', timeZone: zone });
const weekend = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: zone });
const statusLabels: Record<string, string> = {
  confirmed: 'Bevestigde afspraak', pending: 'Aanvraag', completed: 'Uitgevoerd',
  no_show: 'Niet verschenen', cancelled: 'Geannuleerd', declined: 'Geweigerd',
};
const historical = ['completed', 'no_show', 'cancelled', 'declined'];
const colours = [
  ['Roze', '#d26479'], ['Oranje', '#d97706'], ['Paars', '#7c3aed'], ['Blauw', '#2563eb'],
  ['Turkoois', '#0891b2'], ['Groen', '#15803d'], ['Grijs', '#374151'], ['Rood', '#be123c'],
];
const calendarViews = ['timeGridDay', 'timeGridWeek', 'dayGridMonth', 'listWeek'];

const localInstant = (value: string) => {
  try { return fromBrusselsLocalInput(value); }
  catch (error) {
    const message = error instanceof Error ? error.message : '';
    if (message === 'ambiguous_time') throw new Error('Dit uur komt tweemaal voor door de wintertijd. Kies een ander uur.');
    if (message === 'nonexistent_time') throw new Error('Dit uur bestaat niet door de overgang naar zomertijd. Kies een ander uur.');
    throw new Error('Vul een geldige datum en tijd in.');
  }
};
const plusMinutes = (instant: string, minutes: number) => new Date(Date.parse(instant) + minutes * 60000).toISOString();
const rangeTitle = (item: TimeRange) => `${dateTime.format(new Date(item.startsAt))} – ${(toBrusselsLocalInput(item.startsAt).slice(0, 10) === toBrusselsLocalInput(item.endsAt).slice(0, 10) ? clockTime : dateTime).format(new Date(item.endsAt))}`;
const itemFromEvent = (event: EventApi) => event.extendedProps.item as Item;
const isDayBounded = (item: Item) => [item.startsAt, item.endsAt].every(value => toBrusselsLocalInput(value).endsWith('T00:00'));

export function eventForeground(hex: string) {
  const color = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#1f7060';
  const [r, g, b] = [1, 3, 5].map(index => {
    const value = parseInt(color.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return r * .2126 + g * .7152 + b * .0722 >= .179 ? '#000000' : '#ffffff';
}

export function AgendaEventCard({ item, timeText, compact = false, list = false, onOpen }: {
  item: Item; timeText: string; compact?: boolean; list?: boolean; onOpen?: () => void;
}) {
  const imported = item.externalSource === 'mijndiad';
  const duration = (Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60000;
  const short = !compact && !list && duration > 0 && duration <= 45;
  const narrowTime = item.conflict && !compact && !list && !short && timeText.match(/^\d{1,2}:\d{2}/)?.[0];
  const title = item.location?.toLowerCase() === 'online' ? item.title.replace(/\s+online$/i, '') : item.title;
  const state = item.conflict ? 'Overlap · ' : item.status === 'pending' || historical.includes(item.status) ? `${bookingOutcomeLabel(item)} · `
    : item.source === 'itransform' && !imported ? 'Itransform · ' : '';
  const context = [item.practitionerName || (item.source === 'mygrowise' && item.kind === 'appointment' && !item.editable ? item.subtitle : ''),
    item.location?.split(' - ')[0], imported ? 'MijnDiAd' : ''].filter(Boolean).join(' · ');
  return <div className={`unified-agenda__event${imported ? ' is-imported' : ''}${compact ? ' is-compact' : ''}${short ? ' is-short' : ''}${short ? ' is-tiny' : ''}`}
    title={[timeText, item.title, item.location, item.subtitle, item.conflict ? 'Overlap' : '', historical.includes(item.status)?bookingOutcomeLabel(item):'', imported ? 'MijnDiAd' : ''].filter(Boolean).join(' · ')}>
    {timeText && !list && <b>{short ? clockTime.format(new Date(item.startsAt))
      : narrowTime ? <>{narrowTime}<time dateTime={item.endsAt}>{timeText.slice(narrowTime.length)}</time></> : timeText}</b>}
    {list && onOpen ? <button className="agenda-list-event" type="button" onClick={event => { event.stopPropagation(); onOpen(); }}>{state}{title}</button> : <span>{title}{state && <em> · {state.slice(0, -3)}</em>}</span>}
    {context && !compact && !short && <small>{context}</small>}
  </div>;
}

export function ImportedAgendaDetails({ item }: { item: Item }) {
  return <div className="practice-agenda-import-details">
    <dl><div><dt>Duur</dt><dd>{Math.round((Date.parse(item.endsAt) - Date.parse(item.startsAt)) / 60000)} minuten</dd></div>
      <div><dt>Locatie</dt><dd>{item.location || 'Niet opgegeven'}</dd></div>
      {item.kind === 'appointment' && <div><dt>Cliëntnaam</dt><dd>Niet meegeleverd door MijnDiAd</dd></div>}
      <div><dt>Bron</dt><dd>MijnDiAd</dd></div>
    </dl>
    {item.externalUrl && /^https:\/\/praktijkitransform\.mijndiad\.nl\/appointments\/\d+$/.test(item.externalUrl) &&
      <a className="practice-agenda-import-details__link" href={item.externalUrl} target="_blank" rel="noopener noreferrer">Open oorspronkelijke afspraak in MijnDiAd</a>}
  </div>;
}

const windowFor = (start: string | Date, end?: string, allDay = false): TimeRange => {
  // FullCalendar passes an exclusive end for an all-day selection.
  if (allDay && end && typeof start === 'string') return { startsAt: `${start.slice(0, 10)}T00:00`, endsAt: `${end.slice(0, 10)}T00:00` };
  const startsAt = toBrusselsLocalInput(start);
  const wallHourLater = new Date(Date.parse(`${startsAt}Z`) + 3600000).toISOString().slice(0, 16);
  return { startsAt, endsAt: end ? toBrusselsLocalInput(end) : wallHourLater };
};

const initialNavigation = (key: string) => {
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { /* Optional preferences. */ }
  const parameters = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const view = parameters.get('view') || String(saved.view || '');
  const date = parameters.get('date') || '';
  return {
    preferred: typeof saved.view === 'string' && calendarViews.includes(saved.view) ? saved.view : undefined,
    weekends: saved.weekends === true,
    private: saved.private !== false,
    inactive: saved.inactive === true,
    source: parameters.get('bron'),
    view: calendarViews.includes(view) ? view : typeof window !== 'undefined' && window.matchMedia('(max-width: 900px)').matches ? 'timeGridDay' : 'timeGridWeek',
    date: /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date ? date : undefined,
    practitioner: /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(parameters.get('professional') || '') ? parameters.get('professional')! : 'all',
  };
};

async function fetchJson(url: string, init?: RequestInit) {
  const response = await fetch(url, init);
  const payload = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Dat lukte even niet. Probeer het opnieuw.');
  return payload;
}

function displayAvailability(items: Item[]): Item[] {
  const sorted = [...items].sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt));
  const merged: Item[] = [];
  for (const slot of sorted) {
    const last = merged.at(-1);
    if (!last || Date.parse(slot.startsAt) > Date.parse(last.endsAt)) merged.push({ ...slot });
    else if (Date.parse(slot.endsAt) > Date.parse(last.endsAt)) last.endsAt = slot.endsAt;
  }
  return merged;
}

function visibleHours(items: Item[]) {
  let min = 7;
  let max = 23;
  for (const item of items) {
    if (isDayBounded(item)) continue;
    const start = toBrusselsLocalInput(item.startsAt);
    const end = toBrusselsLocalInput(item.endsAt);
    min = Math.min(min, Number(start.slice(11, 13)));
    max = Math.max(max, Number(end.slice(11, 13)) + (end.endsWith(':00') ? 0 : 1));
    if (start.slice(0, 10) !== end.slice(0, 10)) { min = 0; max = 24; }
  }
  return { min: `${String(min).padStart(2, '0')}:00:00`, max: `${String(max).padStart(2, '0')}:00:00` };
}

function AgendaIcon({ name }: { name: 'previous' | 'next' }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={name === 'previous' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} /></svg>;
}

export default function UnifiedAgenda({ mode = 'admin', allowItransform = false, preferenceKey = '' }: { mode?: Mode; allowItransform?: boolean; preferenceKey?: string }) {
  const practice = mode === 'practice';
  const endpoint = practice ? '/api/praktijk/agenda' : '/api/admin/agenda';
  const calendarRef = useRef<FullCalendar>(null);
  const calendarContainer = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(true);
  const [filterOpen, setFilterOpen] = useState(false);
  const planningEndpoint = practice ? '/api/praktijk/agenda-planning' : '/api/admin/practice/agenda';
  const [folded, setFolded] = useState(false);
  const [followTarget, setFollowTarget] = useState(() => {
    if (typeof window === 'undefined') return '';
    return location.hash.match(/^#vervolg=(afspraak|client)\/[a-f0-9-]+$/i)?.[0].slice(9) || '';
  });
  const [calendarTitle, setCalendarTitle] = useState('Agenda');
  useEffect(() => {
    try { setCompact(localStorage.getItem(`agenda-workday:${preferenceKey}`) !== 'all'); } catch { /* Storage is optional. */ }
  }, [preferenceKey]);
  const changeCompact = (next: boolean) => {
    setCompact(next);
    try { localStorage.setItem(`agenda-workday:${preferenceKey}`, next ? 'compact' : 'all'); } catch { /* Storage is optional. */ }
  };
  useEffect(() => {
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => calendarRef.current?.getApi().updateSize());
    });
    if (calendarContainer.current) observer.observe(calendarContainer.current);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  const displayKey = `agenda-display:${mode}:${preferenceKey}`;
  const [initial] = useState(() => initialNavigation(displayKey));
  const [preferredView, setPreferredView] = useState(initial.preferred);
  const switchView = (view: string) => {
    setPreferredView(view);
    calendarRef.current?.getApi().changeView(view);
  };
  const [range, setRange] = useState<CalendarRange>();
  const [practitioner, setPractitioner] = useState(initial.practitioner);
  const [professionals, setProfessionals] = useState<NonNullable<Payload['practitioners']>>([]);
  const [source, setSource] = useState<'all' | 'mygrowise' | 'itransform'>(
    practice && allowItransform && (initial.source === 'itransform' || initial.source === 'mygrowise') ? initial.source : 'all');
  const [search, setSearch] = useState('');
  const [showPrivate, setShowPrivate] = useState(initial.private);
  const [showWeekends, setShowWeekends] = useState(!practice || initial.weekends);
  const [showInactive, setShowInactive] = useState(initial.inactive);
  useEffect(() => {
    if (!preferenceKey) return;
    try {
      localStorage.setItem(displayKey, JSON.stringify({
        view: preferredView, private: showPrivate, inactive: showInactive, weekends: showWeekends,
      }));
    } catch { /* The agenda also works without storage. */ }
  }, [displayKey, preferenceKey, preferredView, showPrivate, showInactive, showWeekends]);
  const [sync, setSync] = useState<CalendarSync | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const [hasItransform, setHasItransform] = useState(practice && allowItransform);
  const [data, setData] = useState<{ key: string; payload: Payload }>();
  const [loadState, setLoadState] = useState<{ key: string; error?: string }>();
  const [reload, setReload] = useState(0);
  const agendaRequestPending = useRef(false);
  const lastAutomaticRefresh = useRef(Number.NEGATIVE_INFINITY);
  const [notice, setNotice] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);
  const booking = editor?.type === 'booking' ? editor : undefined;
  const [dirty, setDirty] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [busy, setBusy] = useState(false);
  const [moves, setMoves] = useState<string[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [offerState, setOfferState] = useState<'idle' | 'ready' | 'failed'>('idle');
  const [clock, setClock] = useState(Date.now);
  const refresh = useCallback(() => setReload(value => value + 1), []);
  const selectedPractitioner = booking ? initialPractitioner(offers, booking.fields.practitionerId || offers.find(o => o.id === booking.fields.offerId)?.practitionerId) : '';
  const calendarPerson = !practice && booking ? booking.original?.practitionerId || selectedPractitioner || 'all' : practitioner;
  const query = range ? new URLSearchParams({ from: range.from, to: range.to, ...(!practice && calendarPerson !== 'all' ? { practitioner: calendarPerson } : {}) }).toString() : '';

  useEffect(() => { if (!hasItransform) setSource('all'); }, [hasItransform]);
  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    let disposed = false;
    let timedOut = false;
    const timeout = window.setTimeout(() => { timedOut = true; controller.abort(); }, 45_000);
    setLoadState(undefined);
    agendaRequestPending.current = true;
    fetchJson(`${endpoint}?${query}`, { signal: controller.signal }).then((payload: Payload) => {
      if (timedOut) throw new Error('Het laden duurt te lang. Probeer het opnieuw.');
      if (controller.signal.aborted) return;
      setData({ key: query, payload });
      setLoadState({ key: query });
      setClock(Date.now());
      if (practice) { setSync(payload.sync ?? null); setHasItransform(payload.canUseItransform === true); }
      else setProfessionals(payload.practitioners || []);
    }).catch(error => {
      if (!disposed) setLoadState({ key: query, error: timedOut ? 'Het laden duurt te lang. Probeer het opnieuw.' : error.message });
    }).finally(() => {
      window.clearTimeout(timeout);
      if (!disposed) agendaRequestPending.current = false;
    });
    return () => { disposed = true; window.clearTimeout(timeout); controller.abort(); agendaRequestPending.current = false; };
  }, [endpoint, practice, query, reload]);

  useEffect(() => {
    let timer: number;
    const update = () => {
      const now = Date.now();
      setClock(now);
      const elapsed = performance.now();
      if (document.visibilityState === 'visible' && navigator.onLine !== false &&
          !agendaRequestPending.current && elapsed - lastAutomaticRefresh.current >= 4000) {
        lastAutomaticRefresh.current = elapsed;
        refresh();
      }
    };
    const tick = () => {
      update();
      // Hidden/offline pages perform no network work. Visibility/online events
      // pick up immediately on return; the fallback also handles failed loads.
      timer = window.setTimeout(tick, agendaRefreshDelay(practice, hasItransform));
    };
    timer = window.setTimeout(tick, agendaRefreshDelay(practice, hasItransform, loadState?.error ? null : sync));
    window.addEventListener('focus', update);
    window.addEventListener('online', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('focus', update);
      window.removeEventListener('online', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [practice, hasItransform, sync, query, reload, loadState?.error, refresh]);

  useEffect(() => {
    if (!range) return;
    const url = new URL(window.location.href);
    url.searchParams.set('date', range.date);
    url.searchParams.set('view', range.view);
    if (source !== 'all') url.searchParams.set('bron', source);
    else url.searchParams.delete('bron');
    if (!practice && practitioner !== 'all') url.searchParams.set('professional', practitioner);
    else url.searchParams.delete('professional');
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  }, [practice, practitioner, range, source]);

  const payload = data?.key === query ? data?.payload : undefined;
  const items = payload?.events;
  const { results, bookable, weekendCount } = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('nl-BE');
    const results = (items || []).filter(item => item.source !== 'availability' &&
      (source === 'all' || item.source === source || (source === 'mygrowise' && item.source === 'block')) &&
      (showPrivate || item.kind !== 'personal' && !(item.externalSource && item.kind === 'block')) &&
      (showInactive || !['cancelled', 'declined'].includes(item.status)) &&
      (!needle || `${item.title} ${item.subtitle} ${item.location}`.toLocaleLowerCase('nl-BE').includes(needle)));
    return { results, bookable: (items || []).filter(item => item.source === 'availability'),
      weekendCount: results.filter(item => ['Sat', 'Sun'].includes(weekend.format(new Date(item.startsAt)))).length };
  }, [items, source, showPrivate, showInactive, search]);
  const imported = hasItransform ? results.filter(item => item.externalSource === 'mijndiad') : [];
  const selectedOffer = offers.find(o => o.id === booking?.fields.offerId && o.practitionerId === selectedPractitioner);
  const duration = booking?.original ? (Date.parse(booking.original.endsAt) - Date.parse(booking.original.startsAt)) / 60000 : selectedOffer?.duration || 0;
  const suggestions = useAgendaSuggestions(planningEndpoint, booking?.original?.offerId || selectedOffer?.id || '', duration,
    Math.max(clock + 1, booking?.after ? Date.parse(booking.after) : 0), reload);
  const unavailable = Boolean(loadState?.error || payload?.availabilityUnknown);
  const planningSlots = useMemo(() => {
    if (!booking || !range || unavailable || !payload || suggestions.failed) return [];
    const from = Date.parse(range.from), to = Date.parse(range.to);
    return suggestions.matches.filter(slot => Date.parse(slot.startsAt) >= from && Date.parse(slot.startsAt) < to);
  }, [Boolean(booking), range, unavailable, payload, suggestions.failed, suggestions.matches]);
  const slotItem = (slot: SlotChoice): Item => ({
    id: 'slot:' + slot.startsAt, title: 'Vrij', source: 'availability', kind: 'availability', status: 'available', editable: false,
    startsAt: slot.startsAt, endsAt: slot.endsAt, color: '#b2dcc6', subtitle: '', location: '',
  });
  const chosenStart = booking?.fields.startsAt;
  const preview = useMemo(() => {
    if (!chosenStart || !duration) return;
    try {
      const start = localInstant(chosenStart);
      const end = plusMinutes(start, duration);
      const overlap = items?.some(item => item.source !== 'availability' && item.id !== booking?.original?.id &&
        ['confirmed', 'pending'].includes(item.status) && Date.parse(item.startsAt) < Date.parse(end) && Date.parse(item.endsAt) > Date.parse(start));
      const known = range && payload && !unavailable && Date.parse(start) >= Date.parse(range.from) && Date.parse(end) <= Date.parse(range.to);
      const matched = suggestions.slots.some(slot => slot.local === chosenStart) ||
        (selectedOffer && bookable.some(slot => slot.offerIds?.includes(selectedOffer.id) && Date.parse(slot.startsAt) === Date.parse(start) && Date.parse(slot.endsAt) === Date.parse(end)));
      return { start, end, overlap, known, matched };
    } catch { return; }
  }, [chosenStart, duration, items, booking?.original?.id, range, payload, unavailable, suggestions.slots, selectedOffer, bookable]);
  const fullDay = chosenStart && (chosenStart.slice(11) < '08:00' || Number(chosenStart.slice(11,13)) * 60 + Number(chosenStart.slice(14,16)) + duration > 17 * 60);
  const hours = useMemo(() => fullDay ? {min:'00:00:00',max:'24:00:00'} : compact ? {min:'08:00:00',max:'17:00:00'} : visibleHours([...results, ...planningSlots.map(slotItem)]), [results,compact,planningSlots,fullDay]);
  const events = useMemo<EventInput[]>(() => {
    const availability = booking ? planningSlots.map(slotItem) : bookable;
    const visible = source === 'itransform' || unavailable ? [...results] : [...results, ...displayAvailability(availability)];
    if (booking && range?.view.startsWith('timeGrid')) {
      const shown = planningSlots.find(slot => slot.local === booking.fields.startsAt);
      const picks = shown ? [shown, ...suggestions.choices] : suggestions.choices;
      const used: SlotChoice[] = [];
      for (const slot of picks) {
        if (!planningSlots.includes(slot) || used.some(other => Date.parse(other.startsAt) < Date.parse(slot.endsAt) && Date.parse(other.endsAt) > Date.parse(slot.startsAt))) continue;
        used.push(slot);
        visible.push({ ...slotItem(slot), id: 'pick:' + slot.startsAt, suggested: true, selected: slot === shown,
          title: slot === shown ? 'Gekozen' : 'Vrij' });
      }
    }
    return visible.map(item => {
      const available = item.source === 'availability';
      const imported = Boolean(item.externalSource);
      const background = available ? item.color : item.kind === 'block' ? '#f0f3f2' : `${item.color}${imported ? '0e' : '1b'}`;
      return {
        id: `${item.source}:${item.id}`, title: item.title, start: item.startsAt, end: item.endsAt, allDay: !available && isDayBounded(item),
        editable: !booking && item.editable && Boolean(item.practitionerId) && !practice && !moves.includes(item.id),
        display: available && !item.suggested ? 'background' : 'auto',
        classNames: [...(item.suggested ? ['agenda-suggestion', ...(item.selected ? ['is-selected'] : [])] : []),
          ...(item.kind === 'block' ? ['agenda-block'] : []), `unified-agenda__item--${item.status}`, ...(imported ? ['unified-agenda__item--imported'] : []), ...(item.conflict ? ['agenda-event-conflict'] : [])],
        backgroundColor: background, borderColor: available ? item.color : item.color + '45', textColor: '#173d35',
        extendedProps: { item },
      };
    });
  }, [bookable, unavailable, moves, practice, results, source, planningSlots, suggestions.choices, booking?.fields.startsAt, range?.view]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const open = (next: Editor) => {
    if (next.type === 'booking') {
      setFilterOpen(false);
      setFolded(false);
      setSearch('');
      setSource('all');
      suggestions.setFilters({ from: '', weekday: '', period: '' });
    }
    setEditor(next); setDirty(false); setEditorError(''); };
  const change = (next: Editor) => { setEditor(next); setDirty(true); setEditorError(''); };
  const close = () => { setFollowTarget(''); setEditor(null); setDirty(false); setEditorError(''); };
  useEffect(() => {
    if (!followTarget) return;
    const [kind, id] = followTarget.split('/');
    const controller = new AbortController();
    if (location.hash.startsWith('#vervolg=')) history.replaceState(history.state, '', location.pathname + location.search);
    fetchJson(planningEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'followup', [kind === 'afspraak' ? 'bookingId' : 'patientId']: id }), signal: controller.signal,
    }).then(result => {
      if (controller.signal.aborted) return;
      if (!result.client?.id) throw Error('De cliënt kon niet worden geladen.');
      open({ type: 'booking', client: result.client, after: result.after, fields: {
        patientId: result.client.id, practitionerId: result.practitionerId || '', offerId: result.offerId || '', startsAt: '',
      } });
    }).catch(error => {
      if (!controller.signal.aborted) setNotice(error.message);
    }).finally(() => { if (!controller.signal.aborted) setFollowTarget(''); });
    return () => controller.abort();
  }, [followTarget, planningEndpoint]);

  const openEvent = (dates: TimeRange, item?: Item) => open({ type: 'event', fields: item ? {
    ...dates, id: item.id, revision: item.revision, title: item.title, kind: item.kind === 'availability' ? 'personal' : item.kind, location: item.location,
    practitionerId: item.practitionerId || '', calendarScope: item.source === 'itransform' ? 'itransform' : 'mygrowise', color: item.color,
  } : { ...dates, title: '', kind: 'personal', location: '', color: source === 'itransform' ? '#d26479' : '#1f7060',
    practitionerId: professionals.some(person => person.id === practitioner && person.active) ? practitioner : '', calendarScope: source === 'itransform' ? 'itransform' : 'mygrowise' } });

  useEffect(() => {
    if (editor?.type !== 'booking' || editor.original || offerState !== 'idle') return;
    const controller = new AbortController();
    fetchJson(`${practice ? endpoint : planningEndpoint}?offers=1`, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setOffers(result.offers || []); setOfferState('ready'); }
    }).catch(() => { if (!controller.signal.aborted) setOfferState('failed'); });
    return () => controller.abort();
  }, [endpoint, planningEndpoint, practice, editor?.type, editor?.type === 'booking' && Boolean(editor.original), offerState]);

  const bookingHref = (id: string, options?: Record<string, string>) => {
    const parameters = new URLSearchParams({ ...options, return: window.location.pathname + window.location.search });
    return `/${practice ? 'praktijk' : 'admin'}/afspraken/${id}?${parameters}`;
  };
  const openItem = (item: Item) => {
    if (followTarget) return;
    if (booking) { setFolded(false); setEditorError('Dit moment is bezet. Kies een vrij tijdstip.'); return; }
    if (item.editable) { openEvent({ startsAt: toBrusselsLocalInput(item.startsAt), endsAt: toBrusselsLocalInput(item.endsAt) }, item); return; }

    open({ type: 'detail', item });
  };
  const slotOffers = (start: string) => [...new Set(bookable
    .filter(slot => toBrusselsLocalInput(slot.startsAt) === start)
    .flatMap(slot => slot.offerIds || []))];
  const showTime = (local: string) => {
    const calendar = calendarRef.current?.getApi();
    if (!calendar || !local) return;
    const day = local.slice(0, 10);
    if ((range?.view === 'timeGridWeek' && !showWeekends && [0,6].includes(new Date(day).getUTCDay())) || !range?.view.startsWith('timeGrid')) {
      calendar.changeView('timeGridDay', day);
    } else calendar.gotoDate(day);
    requestAnimationFrame(() => calendar.scrollToTime({ hours: Math.max(0, Number(local.slice(11, 13)) - 1) }));
  };
  const pickTime = (local: string, navigate = true) => {
    if (!booking || busy) return;
    change({ ...booking, fields: { ...booking.fields, startsAt: local } });
    setFolded(false);
    if (navigate) showTime(local);
  };
  const chooseSlot = (dates: TimeRange, suggestedOffer?: string) => {
    if (booking) return pickTime(dates.startsAt, false);
    if (!followTarget) open({ type: 'choose', dates, suggestedOffer });
  };
  const startBooking = (startsAt: string, offerId = '') => open({ type: 'booking', fields: {
    startsAt, patientId: '', offerId, practitionerId: !practice && practitioner !== 'all' ? practitioner : '',
  } });
  const moveBooking = (item: Item) => open({ type: 'booking', original: item, fields: {
    startsAt: toBrusselsLocalInput(item.startsAt), patientId: '', offerId: item.offerId || '', practitionerId: item.practitionerId || '',
  } });

  const mutate = async (url: string, method: 'POST' | 'PATCH' | 'DELETE', body: Record<string, unknown>, message: string, confirm?: string) => {
    if (busy || (confirm && !window.confirm(confirm))) return;
    setBusy(true);
    setEditorError('');
    try {
      const response = await fetchJson(url, { method, ...(method === 'DELETE' ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
      const mailMessages: Record<string, string> = {
        sent: ' De mailserver heeft de mail aanvaard.', suppressed: ' De cliënt heeft e-mailmeldingen uitgeschakeld.',
        pending: ' De mail wacht op verzending.', sending: ' De mail wordt verzonden.',
        failed: ' De mail kon niet worden verzonden.', unknown: ' De verzendstatus is onbekend.',
      };
      if (booking) {
        if (!practice && calendarPerson !== 'all') setPractitioner(calendarPerson);
        showTime(booking.fields.startsAt);
      }
      setNotice(message + (mailMessages[response.mail] || ''));
      close();
      refresh();
    } catch (error) {
      setEditorError(error instanceof Error ? error.message : 'We weten nog niet of je wijziging is opgeslagen.');
      if (booking) refresh();
    } finally { setBusy(false); }
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editor || busy) return;
    try {
      if (editor.type === 'event') {
        const startsAt = localInstant(editor.fields.startsAt);
        const endsAt = localInstant(editor.fields.endsAt);
        if (endsAt <= startsAt) throw new Error('Kies een eindtijd na de begintijd.');
        const { fields } = editor;
        if ([...fields.title.trim()].length < 2) throw new Error('Vul een titel van minstens twee tekens in.');
        const url = !practice && fields.id ? `${endpoint}?id=${encodeURIComponent(fields.id)}` : endpoint;
        void mutate(url, practice || !fields.id ? 'POST' : 'PATCH', { ...fields, startsAt, endsAt,
          action: fields.id ? 'external_update' : 'external_create' }, fields.id ? 'Moment aangepast.' : 'Moment toegevoegd.');
      }
      if (editor.type === 'booking') {
        const startsAt = localInstant(editor.fields.startsAt);
        if (Date.parse(startsAt) <= Date.now()) throw new Error('Kies een toekomstig tijdstip.');
        const { original } = editor;
        if (!original) {
          if (!editor.fields.patientId && !editor.fields.newPatient) throw Error('Selecteer eerst een cliënt.');
          if (!offers.some(offer => offer.id === editor.fields.offerId &&
            offer.practitionerId === selectedPractitioner))
            throw Error('Kies een beschikbaar afspraaktype voor deze therapeut.');
        }
        if (preview?.overlap) throw Error('Dit moment is bezet. Kies een ander tijdstip.');
        if (original && Date.parse(startsAt) === Date.parse(original.startsAt)) throw Error('Kies een nieuw tijdstip.');
        void mutate(practice ? endpoint : planningEndpoint, 'POST', { action: original ? 'reschedule' : 'manual', ...editor.fields,
          practitionerId: original?.practitionerId || selectedPractitioner, startsAt,
          id: original?.id, revision: original?.revision }, original ? 'Afspraak verplaatst.' : 'Afspraak ingepland.');
      }
    } catch (error) { setEditorError(error instanceof Error ? error.message : 'Controleer je invoer.'); }
  };

  const updatePosition = async (changeEvent: EventChangeArg) => {
    const item = itemFromEvent(changeEvent.event);
    if (!item.revision || moves.includes(item.id)) { changeEvent.revert(); return; }
    setMoves(value => [...value, item.id]);
    try {
      const event = changeEvent.event;
      // Preserve timed edits as instants, and interpret date-only edits as Brussels days.
      const instant = (value: string) => value.length === 10 ? localInstant(`${value}T00:00`) : new Date(value).toISOString();
      await fetchJson(`${endpoint}?id=${encodeURIComponent(item.id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'move', revision: item.revision, startsAt: instant(event.startStr), endsAt: instant(event.endStr) }) });
      setNotice('Tijdstip aangepast.');
    } catch (error) {
      changeEvent.revert();
      setNotice(error instanceof Error ? error.message : 'Verplaatsen is niet gelukt.');
    } finally {
      setMoves(value => value.filter(id => id !== item.id));
      refresh();
    }
  };

  const datesSet = (info: DatesSetArg) => {
    // FullCalendar trims hidden weekends from startStr/endStr. Query the logical week.
    const week = practice && info.view.type === 'timeGridWeek';
    const value = { from: week ? info.view.currentStart.toISOString() : info.startStr,
      to: week ? info.view.currentEnd.toISOString() : info.endStr, date: toBrusselsLocalInput(info.view.calendar.getDate()).slice(0, 10), view: info.view.type };
    setRange(previous => previous && JSON.stringify(previous) === JSON.stringify(value) ? previous : value);
  };
  const syncNow = async () => {
    setSyncBusy(true);
    try {
      const result = await fetchJson(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'sync' }) });
      setSync(result.sync ?? null);
      const outcomes: Record<string, string> = {
        refreshed: 'MijnDiAd is bijgewerkt.', recent: 'MijnDiAd is kort geleden gecontroleerd.', in_progress: 'MijnDiAd wordt al gecontroleerd.',
        inactive: 'De MijnDiAd-koppeling is inactief.', failed: 'We konden de afspraken uit MijnDiAd niet ophalen. Je ziet de laatst opgehaalde afspraken.',
      };
      setNotice(result.sync?.pendingMissing ? 'Een afspraak ontbreekt in het laatste overzicht van MijnDiAd. We kijken dit opnieuw na. Tot dan blijft het moment bezet.' : outcomes[result.outcome] || 'De status van MijnDiAd is onbekend.');
      refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'MijnDiAd kon niet worden gecontroleerd.'); }
    finally { setSyncBusy(false); }
  };

  useEffect(() => {
    if (range?.view !== 'timeGridWeek') return;
    const frame = requestAnimationFrame(() => {
      const grid = calendarContainer.current?.querySelector<HTMLElement>('.fc-timeGridWeek-view');
      const day = grid?.querySelector<HTMLElement>(`.fc-col-header-cell[data-date="${range.date}"]`);
      if (!grid || !day || grid.scrollWidth <= grid.clientWidth) return;
      const bounds = grid.getBoundingClientRect();
      const cell = day.getBoundingClientRect();
      if (cell.left < bounds.left || cell.right > bounds.right)
        grid.scrollLeft += cell.left - bounds.left - (bounds.width - cell.width) / 2;
    });
    return () => cancelAnimationFrame(frame);
  }, [range, showWeekends]);
  const filtered = Boolean(search || (!booking && practitioner !== 'all') || source !== 'all' || !showPrivate || showInactive);
  const outOfHours = compact && !fullDay && results.find(item => !isDayBounded(item) && (toBrusselsLocalInput(item.startsAt).slice(11) < '08:00' || toBrusselsLocalInput(item.endsAt).slice(11) > '17:00' || toBrusselsLocalInput(item.startsAt).slice(0,10)!==toBrusselsLocalInput(item.endsAt).slice(0,10)));
  const conflict = results.find(item => item.conflict);
  const loadError = loadState?.key === query ? loadState.error : undefined;
  const loading = !loadState || loadState.key !== query;
  const coverageWarning = Boolean(hasItransform && range && Date.parse(range.to) > clock &&
    (!sync?.coverageUntil || Date.parse(range.to) > Date.parse(sync.coverageUntil)));
  const firstFree = useMemo(() => bookable.reduce<Item | undefined>((first, slot) => {
    const start = new Date(slot.startsAt);
    if (start.getTime() <= clock || (first && start.getTime() >= Date.parse(first.startsAt))) return first;
    if (range?.view === 'timeGridWeek' && !showWeekends && ['Sat', 'Sun'].includes(weekend.format(start))) return first;
    if (range?.view.startsWith('timeGrid') && compact &&
      (toBrusselsLocalInput(start).slice(11) < '08:00' || toBrusselsLocalInput(slot.endsAt).slice(11) > '17:00')) return first;
    return slot;
  }, undefined), [bookable, clock, compact, range?.view, showWeekends]);
  const syncWarning = Boolean(!sync?.enabled || !sync.lastSuccessAt || sync.lastError || clock - Date.parse(sync.lastSuccessAt) > 120000 || sync.pendingMissing || sync.coverageUncertain || coverageWarning);
  const syncLabel = !sync ? 'MijnDiAd · status onbekend' : !sync.enabled ? 'MijnDiAd · inactief' : sync.pendingMissing ? 'MijnDiAd · wijziging controleren' : syncWarning ? 'MijnDiAd · controleren' : 'MijnDiAd · bijgewerkt';

  return <div className={`unified-agenda${booking ? ' is-planning' : ''}${filterOpen ? ' has-open-filters' : ''}${practice ? ' unified-agenda--practice' : ''}`}>
    <div className="agenda-board">
    <div className="agenda-toolbar" aria-label="Agendabediening">
      <button type="button" className="agenda-toolbar__menu" data-agenda-navigation aria-label="Navigatie openen" aria-controls={practice ? 'practice-sidebar' : 'admin-sidebar'} aria-expanded="false"><NavigationToggleIcon /></button>
      <div className="agenda-toolbar__navigation">
        <button type="button" aria-label="Vorige periode" onClick={() => calendarRef.current?.getApi().prev()}><AgendaIcon name="previous" /></button>
        <button type="button" aria-label="Volgende periode" onClick={() => calendarRef.current?.getApi().next()}><AgendaIcon name="next" /></button>
        <button type="button" onClick={() => calendarRef.current?.getApi().today()}>Vandaag</button>
      </div>
      <h2 className="agenda-toolbar__title" aria-live="polite">
        <label className="agenda-jump">{calendarTitle}
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
          <input type="date" aria-label="Ga naar datum" value={range?.date || initial.date || ''}
            onChange={event => {
              const date = event.currentTarget.value;
              if (date && event.currentTarget.validity.valid) calendarRef.current?.getApi().changeView('timeGridDay', date);
            }} />
        </label>
      </h2>
      <div className="agenda-toolbar__views" role="group" aria-label="Kalenderweergave">
        {([['dayGridMonth', 'Maand'], ['timeGridWeek', 'Week'], ['timeGridDay', 'Dag'], ['listWeek', 'Lijst']] as const).map(([view, label]) =>
          <button key={view} type="button" aria-pressed={(range?.view || initial.view) === view} onClick={() => switchView(view)}>{label}</button>)}
      </div>
      <select className="agenda-toolbar__view-select" aria-label="Kalenderweergave" value={range?.view || initial.view} onChange={event => switchView(event.target.value)}>
        <option value="dayGridMonth">Maand</option><option value="timeGridWeek">Week</option><option value="timeGridDay">Dag</option><option value="listWeek">Lijst</option>
      </select>
      <button type="button" className="agenda-toolbar__filter" aria-expanded={filterOpen} aria-controls="agenda-filters" onClick={() => setFilterOpen(value => !value)}>Filters{filtered && <span className="agenda-filter-indicator" role="img" aria-label="Actieve filters" />}</button>
      {!booking && !followTarget && <button className="agenda-find" type="button" onClick={() => startBooking('')}>Vrije momenten</button>}
      {practice && !booking && !followTarget && <details name="agenda-tools" className="unified-agenda__menu unified-agenda__create agenda-toolbar__create" onToggle={event => {
        if (event.currentTarget.open) setClock(Date.now());
      }}>
        <summary>+ Nieuw</summary><div className="unified-agenda__popover">
          <button type="button" className="agenda-find-mobile" onClick={event => {
            const menu = event.currentTarget.closest('details');
            if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
            startBooking('');
          }}>Vrije momenten</button>
          {firstFree && !loading && !loadError && !coverageWarning && !payload?.availabilityUnknown && source !== 'itransform' &&
            <button type="button" onClick={event => {
              const menu = event.currentTarget.closest('details');
              if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
              chooseSlot(windowFor(firstFree.startsAt, firstFree.endsAt), firstFree.offerIds?.[0]);
            }}>Eerst vrij · {firstFree.title} · {dateTime.format(new Date(firstFree.startsAt))}</button>}
          {(['Cliëntafspraak', 'Tijd blokkeren', 'Roosterblok toevoegen', 'Eigen moment'] as const).map((label, index) => <button key={label} type="button" onClick={event => {
            const menu = event.currentTarget.closest('details');
            menu?.querySelector('summary')?.focus();
            if (menu) menu.open = false;
            const dates = windowFor(agendaStart(range?.date));
            if (index === 0) startBooking(dates.startsAt);
            else if (index === 1 || index === 2) open({ type: 'block', fields: { ...dates, action:'create',bookable:index===2 } });
            else openEvent(dates);
          }}>{label}</button>)}
        </div>
      </details>}
      {!practice && !booking && !followTarget && <details name="agenda-tools" className="unified-agenda__menu unified-agenda__create agenda-toolbar__create">
        <summary>+ Nieuw</summary><div className="unified-agenda__popover">
          <button type="button" className="agenda-find-mobile" onClick={event => {
            const menu = event.currentTarget.closest('details');
            if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
            startBooking('');
          }}>Vrije momenten</button>
          <button type="button" onClick={event => {
            const menu = event.currentTarget.closest('details');
            if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); }
            startBooking(agendaStart(range?.date));
          }}>Cliëntafspraak</button>
          <button type="button" onClick={event => { const menu = event.currentTarget.closest('details'); if (menu) { menu.open = false; menu.querySelector('summary')?.focus(); } openEvent(windowFor(agendaStart(range?.date))); }}>Eigen moment</button>
        </div>
      </details>}
    </div>
    <div className="unified-agenda__controls" id="agenda-filters">
      <div className="unified-agenda__filters">
        {hasItransform && !booking && <div className="unified-agenda__source" role="group" aria-label="Agenda filter">
          {([['all', 'Alles'], ['mygrowise', 'MyGrowise'], ['itransform', 'Praktijk Itransform']] as const).map(([value, label]) =>
            <button key={value} type="button" className={source === value ? 'is-active' : ''} aria-pressed={source === value} onClick={() => setSource(value)}>{label}</button>)}
        </div>}
        {!practice && <label className="unified-agenda__search"><span className="sr-only">Professional</span><select disabled={Boolean(booking)} value={calendarPerson} onChange={event => setPractitioner(event.target.value)}>
          <option value="all">Iedereen</option>{professionals.map(person => <option key={person.id} value={person.id}>{person.name}{!person.active ? ' (inactief)' : ''}</option>)}
        </select></label>}
        <label className="unified-agenda__search"><span className="sr-only">Zoek in deze agendaperiode</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} autoComplete="off" placeholder="Zoek in agenda…" /></label>
      </div>
      <div className="unified-agenda__actions">
        {hasItransform && <details name="agenda-tools" className={`unified-agenda__menu unified-agenda__sync${syncWarning ? ' is-warning' : ''}`}>
          <summary><i aria-hidden="true" />{syncLabel}</summary><div className="unified-agenda__popover">
            <strong>MijnDiAd-koppeling</strong>
            <p>{sync?.lastSuccessAt ? `Laatst opgehaald op ${dateTime.format(new Date(sync.lastSuccessAt))}` : 'Nog geen geslaagde controle.'}</p>
            {sync?.coverageUntil && <p>Beschikbaarheid gecontroleerd tot {dateTime.format(new Date(sync.coverageUntil))}.</p>}
            {sync?.lastError && <p className="is-warning">{sync.lastError === 'unsupported_recurrence' ? 'We konden een afspraak uit een reeks niet verwerken.' : 'De laatste controle is mislukt.'} De vorige gegevens zijn behouden.</p>}
            {!!sync?.pendingMissing && <p className="is-warning">We kijken opnieuw na welke afspraken ontbreken in MijnDiAd ({sync.pendingMissing}). Tot dan blijven die momenten bezet.</p>}
            {coverageWarning && <p className="is-warning">Voor een deel van deze periode konden we de agenda niet controleren.</p>}
            <p>{imported.length} zichtbare momenten uit MijnDiAd, waarvan {imported.filter(item => item.kind === 'appointment' && /\bonline\b/i.test(`${item.title} ${item.location}`)).length} online afspraken.</p>
            <p>Zolang dit tabblad open en zichtbaar is, kijken we ongeveer elke minuut of er iets veranderd is in MijnDiAd. Bij een storing kan dat langer duren.</p>
            {sync?.enabled && sync.nextCheckAt && <p>Volgende broncontrole vanaf {new Intl.DateTimeFormat('nl-BE', { timeStyle: 'medium', timeZone: zone }).format(new Date(sync.nextCheckAt))}{sync.lastError ? ', met extra wachttijd na de mislukte controle' : ''}.</p>}
            <p>Wijzig externe afspraken in MijnDiAd. Zodra MijnDiAd de wijzigingen deelt, halen we ze hier op.</p>
            <button type="button" disabled={syncBusy} onClick={syncNow}>{syncBusy ? 'Controleren…' : 'Nu verversen'}</button>
          </div>
        </details>}
        <details name="agenda-tools" className="unified-agenda__menu">
          <summary>Weergave</summary><div className="unified-agenda__popover">
            <label className="unified-agenda__private-toggle"><input type="checkbox" checked={compact} onChange={event => changeCompact(event.target.checked)} />Werkdag 08.00–17.00</label>
            {practice && range?.view === 'timeGridWeek' && <label className="unified-agenda__private-toggle"><input type="checkbox" checked={showWeekends} onChange={event => setShowWeekends(event.target.checked)} />Weekend tonen</label>}
            <label className="unified-agenda__private-toggle"><input type="checkbox" checked={showPrivate} onChange={event => setShowPrivate(event.target.checked)} />Persoonlijke momenten tonen</label>
            <label className="unified-agenda__private-toggle"><input type="checkbox" checked={showInactive} onChange={event => setShowInactive(event.target.checked)} />Geannuleerde en geweigerde afspraken tonen</label>
            {practice && <><p>In het groen kan een cliënt minstens één soort afspraak online boeken.</p><a href="/praktijk/beschikbaarheid">Weekschema beheren</a></>}
          </div>
        </details>
      </div>
    </div>
    <div className="agenda-feedback" aria-live="polite">
      {followTarget && <p>Vervolgafspraak voorbereiden… <button type="button" className="agenda-text-button" onClick={() => setFollowTarget('')}>Annuleren</button></p>}
      {filtered && <p>Je ziet een deel van de agenda. Kijk voor je iets inplant ook even zonder filters.
        {' '}<button type="button" className="agenda-text-button" onClick={() => {
          setSearch(''); setSource('all'); setPractitioner('all'); setShowPrivate(true); setShowInactive(false);
        }}>Filters wissen</button></p>}
      {loadError && <div className="unified-agenda__notice is-warning">{payload ? 'Vernieuwen is niet gelukt. Je ziet nog de vorige planning.' : loadError}<button type="button" onClick={refresh}>Opnieuw laden</button></div>}
      {loading && <p className="sr-only">{payload ? 'Agenda verversen…' : 'Agenda laden…'}</p>}
      {!loading && !loadError && payload && !results.length && <p>{search || source !== 'all' ? 'Geen afspraken of blokken met deze filters.' : 'Niets gepland in deze periode.'}</p>}
      {!loadError && (payload?.availabilityUnknown || coverageWarning) && <p className="is-warning">{payload?.availabilityUnknown ? 'We konden niet nagaan wanneer cliënten online kunnen boeken.' : 'Voor een deel van deze periode weten we niet of de externe agenda vrij is.'}</p>}
      {notice && <div className="unified-agenda__notice">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Melding sluiten">×</button></div>}
      <div className="agenda-signals">
        {!loadError && conflict && <button type="button" className="agenda-overlap" onClick={() => {
          showTime(toBrusselsLocalInput(conflict.startsAt));
          if (!booking) openItem(conflict);
        }}>Overlap met MijnDiAd · {clockTime.format(new Date(conflict.startsAt))}</button>}
        {!loadError && outOfHours && range?.view.startsWith('timeGrid') && <button type="button"
          onClick={() => { changeCompact(false); showTime(toBrusselsLocalInput(outOfHours.startsAt)); }}>Buiten werkuren · Alle uren tonen</button>}
        {practice && range?.view === 'timeGridWeek' && !showWeekends && weekendCount > 0 &&
          <button type="button" onClick={() => setShowWeekends(true)}><span>Toon weekend</span> ({weekendCount})</button>}
      </div>
    </div>
    <div className="agenda-loading-surface" data-loaded={Boolean(data)}>
      {loading && !payload && <div className="agenda-loading-surface__placeholder"><AdminSkeleton variant={(range?.view || initial.view) === 'listWeek' ? 'rows' : 'calendar'} days={(range?.view || initial.view) === 'timeGridDay' ? 1 : practice && !showWeekends && (range?.view || initial.view) === 'timeGridWeek' ? 5 : 7} /></div>}
    <div ref={calendarContainer} className={`agenda-calendar${compact ? ' is-workday' : ''}`} aria-busy={loading}>
      <FullCalendar ref={calendarRef} plugins={plugins} locale={nlLocale} timeZone={zone}
        initialView={initial.view} initialDate={initial.date} firstDay={1} nowIndicator selectable selectMirror
        eventResizableFromStart weekends={showWeekends} views={{ timeGridDay: { weekends: true, eventMaxStack: 3 }, timeGridWeek: { eventMaxStack: 2 }, listWeek: { weekends: true }, dayGridMonth: { weekends: true, dayHeaderFormat: { weekday: 'short' } } }}
        navLinks navLinkDayClick={date => calendarRef.current?.getApi().changeView('timeGridDay', date)}
        datesSet={arg => { setCalendarTitle(arg.view.title); datesSet(arg); }} slotEventOverlap={false} eventMinHeight={26} eventShortHeight={38} dayMaxEvents={4}
        headerToolbar={false}
        buttonText={{ today: 'Vandaag', month: 'Maand', week: 'Week', day: 'Dag', list: 'Lijst' }}
        allDaySlot={results.some(isDayBounded)} slotMinTime={hours.min} slotMaxTime={hours.max} slotDuration="00:30:00" snapDuration="00:15:00"
        height="100%" scrollTime="08:00:00" scrollTimeReset={false} expandRows
        dayHeaderFormat={{ weekday: 'short', day: 'numeric', month: 'short' }} slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
        events={events} dateClick={arg => chooseSlot(windowFor(arg.dateStr))}
        select={arg => { chooseSlot(windowFor(arg.startStr, arg.endStr, arg.allDay)); calendarRef.current?.getApi().unselect(); }}
        eventDidMount={({ el, event }) => {
          const item = itemFromEvent(event);
          if (item.source === 'availability' && !item.suggested) return;
          el.setAttribute('aria-label', [item.title, rangeTitle(item), item.subtitle, item.conflict ? 'Overlap' : '', historical.includes(item.status) || item.status === 'pending' ? bookingOutcomeLabel(item) : ''].filter(Boolean).join(' · '));
        }}
        eventClick={arg => { const item = itemFromEvent(arg.event); if (item.suggested) pickTime(toBrusselsLocalInput(item.startsAt)); else if (item.source !== 'availability') openItem(item); }}
        eventDrop={updatePosition} eventResize={updatePosition}
        eventContent={arg => {
          const item = itemFromEvent(arg.event);
          return item.source === 'availability' && !item.suggested ? null : <AgendaEventCard item={item} timeText={arg.timeText} compact={arg.view.type === 'dayGridMonth'}
            list={arg.view.type === 'listWeek'} onOpen={() => openItem(item)} />;
        }}
      />
    </div>
    </div>
    </div>
    {editor && <AgendaPanel planning={Boolean(booking)} folded={folded} setFolded={setFolded} key={editor.type} title={editor.type === 'choose' ? 'Wat wil je plannen?' : editor.type === 'detail' ? editor.item.title
      : editor.type === 'block' ? (editor.fields.bookable?rosterTitles:blockTitles)[editor.fields.action] : editor.type === 'booking' ? editor.original ? 'Afspraak verplaatsen' : editor.client ? 'Vervolgafspraak' : 'Cliëntafspraak plannen'
      : editor.fields.id ? 'Moment aanpassen' : 'Nieuw moment'} onDismiss={close} busy={busy} dirty={dirty}>
      {editor.type === 'choose' && <div className="practice-agenda-choice">
        <p>{editor.dates.startsAt.replace('T', ' · ')} – {editor.dates.endsAt.replace('T', ' · ')}</p>
        <button type="button" onClick={() => {
          const ids = !loadError && !payload?.availabilityUnknown ? slotOffers(editor.dates.startsAt) : [];
          startBooking(editor.dates.startsAt, editor.suggestedOffer && ids.includes(editor.suggestedOffer) ? editor.suggestedOffer : ids.length === 1 ? ids[0] : '');
        }}>Cliëntafspraak plannen</button>
        <button type="button" onClick={() => openEvent(editor.dates)}>Eigen moment toevoegen</button>
        {practice && <button type="button" onClick={() => open({ type: 'block', fields: { ...editor.dates, action:'create' } })}>Tijd blokkeren</button>}
        {practice && <button type="button" onClick={() => open({type:'block',fields:{...editor.dates,action:'create',bookable:true}})}>Roosterblok toevoegen</button>}
        {practice && !loadError && !payload?.availabilityUnknown && (() => {
          const choices = [...new Set(bookable.filter(slot => toBrusselsLocalInput(slot.startsAt) === editor.dates.startsAt).map(slot => slot.title))];
          return choices.length ? <p>Publiek boekbaar om dit uur: {choices.join(', ')}</p> : null;
        })()}
      </div>}
      {editor.type === 'detail' && (() => {
        const { item } = editor;
        const booking = item.source === 'mygrowise';
        const statusAction = (status: string, message: string, confirmation?: string) =>
          mutate(endpoint, 'POST', { action: 'status', id: item.id, revision: item.revision, status }, message, confirmation);
        return <>
          <div className="practice-agenda-detail">
            <strong>{rangeTitle(item)}</strong>
            <span>{item.source === 'block' ? 'Niet beschikbaar' : booking ? bookingOutcomeLabel(item) : 'Praktijk Itransform'}</span>
            {item.seriesLabel && <span>↻ {item.seriesLabel}</span>}
            {item.subtitle && <span>{item.subtitle}</span>}
            {item.location && !item.externalSource && <span>{item.location}</span>}
            {item.conflict && <p role="alert">Dit moment is al deels bezet.</p>}
            {booking && item.patientId && <button className="agenda-follow" type="button" onClick={() => {
              close(); setFollowTarget('afspraak/' + item.id);
            }}>Vervolgafspraak plannen</button>}
            {!practice && booking && item.status === 'confirmed' && Date.parse(item.startsAt) > clock &&
              <button type="button" className="agenda-text-button" onClick={() => moveBooking(item)}>Verplaatsen</button>}
            {booking && <a href={bookingHref(item.id)}>Afspraakdetails en mails</a>}
            {item.patientId && <a href={`/${mode === 'practice' ? 'praktijk' : 'admin'}/clienten/${item.patientId}`}>Open cliëntendossier</a>}
            {editorError && <p role="alert">{editorError}</p>}
          </div>
          {item.externalSource && <ImportedAgendaDetails item={item} />}
          {practice && <footer className="practice-agenda-actions">
            {item.source === 'block' && <>
              {Date.parse(item.startsAt)>Date.now() && <button type="button" onClick={()=>open({type:'block',fields:{...item,action:'edit'}})}>Wijzigen</button>}
              {(!item.seriesId || Date.parse(item.startsAt)>Date.now()) && <button type="button" onClick={()=>open({type:'block',fields:{...item,action:'remove'}})}>Blokkade opheffen</button>}
              {item.canExtend && <button type="button" onClick={()=>open({type:'block',fields:{...item,action:'extend'}})}>Verlengen</button>}
            </>}
            {booking && item.status === 'pending' && <>
              <button type="button" disabled={busy} onClick={() => statusAction('declined', 'Aanvraag geweigerd.', `Aanvraag van ${item.title} weigeren?`)}>Weigeren</button>
              {Date.parse(item.startsAt) > clock && <button type="button" disabled={busy} onClick={() => statusAction('confirmed', 'Aanvraag bevestigd.')}>Aanvaarden</button>}
            </>}
            {booking && item.status === 'confirmed' && <>
              <button type="button" disabled={busy} onClick={() => statusAction('cancelled', 'Afspraak geannuleerd.', `Afspraak van ${item.title} op ${rangeTitle(item)} annuleren? De cliënt krijgt een melding volgens diens voorkeuren.`)}>Afspraak annuleren</button>
              <a href={`${bookingHref(item.id)}#registratie`}>Annulering of no-show intern registreren</a>
              {Date.parse(item.startsAt) > clock && <button type="button" disabled={busy} onClick={() => moveBooking(item)}>Verplaatsen</button>}
              {Date.parse(item.endsAt) <= clock && <button type="button" disabled={busy} onClick={() => statusAction('completed', 'Afspraak afgerond.', `Afspraak van ${item.title} afronden?`)}>Afronden</button>}
            </>}
            {busy && <span role="status">Bezig…</span>}
          </footer>}
        </>;
      })()}
      {editor.type==='block' && <BlockEditor target={editor.fields} onBusy={setBusy} onDirty={setDirty}
        onSaved={message=>{setNotice(message);close();refresh();}}/>}
      {(editor.type === 'event' || editor.type === 'booking') && <form className={booking?.client ? "agenda-follow-form" : undefined} onSubmit={submit}>
        <fieldset className="unified-agenda__fields agenda-editor-fields" disabled={busy}>
          {editor.type === 'event' && (() => {
            const fields = editor.fields;
            const patch = (values: Partial<EventFields>) => change({ ...editor, fields: { ...fields, ...values } });
            return <>
              {hasItransform && <label><span>Agenda</span><select value={fields.calendarScope} onChange={event => patch({ calendarScope: event.target.value as EventFields['calendarScope'] })}><option value="mygrowise">MyGrowise</option><option value="itransform">Praktijk Itransform</option></select></label>}
              <label><span>Titel</span><input required minLength={2} maxLength={100} autoComplete="off" value={fields.title} onChange={event => patch({ title: event.target.value })} /></label>
              <label><span>Type</span><select value={fields.kind} onChange={event => patch({ kind: event.target.value as EventFields['kind'] })}><option value="appointment">Afspraak</option><option value="block">Niet beschikbaar</option><option value="personal">Persoonlijk</option></select></label>
              {!practice && <label><span>Professional</span><select required value={fields.practitionerId} onChange={event => patch({ practitionerId: event.target.value })}>
                <option value="">Kies een professional</option>{professionals.filter(person => person.active || person.id === fields.practitionerId).map(person => <option key={person.id} value={person.id}>{person.name}{!person.active ? ' (inactief)' : ''}</option>)}
              </select></label>}
              <label><span>Van</span><input required type="datetime-local" value={fields.startsAt} onChange={event => patch({ startsAt: event.target.value })} /></label>
              <label><span>Tot</span><input required type="datetime-local" value={fields.endsAt} onChange={event => patch({ endsAt: event.target.value })} /></label>
              <label className="is-wide"><span>Locatie</span><input maxLength={120} value={fields.location} onChange={event => patch({ location: event.target.value })} /></label>
              <fieldset className="is-wide"><legend>Kleur</legend><div className="unified-agenda__colours">
                {colours.map(([name, color]) => <button key={color} type="button" aria-label={name} aria-pressed={fields.color === color} className={fields.color === color ? 'is-selected' : ''} style={{ background: color }} onClick={() => patch({ color })} />)}
                <label className="unified-agenda__custom-colour">Eigen kleur<input type="color" value={fields.color} onChange={event => patch({ color: event.target.value })} /></label>
              </div></fieldset>
            </>;
          })()}
          {editor.type === 'booking' && !editor.original && <>
            <AgendaClientPicker mode={mode} initial={editor.client} initialNew={editor.fields.newPatient} value={editor.fields.patientId} onChange={patientId => change({ ...editor, after: undefined, client: undefined, fields: { ...editor.fields, patientId } })} onNewChange={newPatient => change({ ...editor, after: undefined, client: undefined, fields: { ...editor.fields, patientId: '', newPatient } })} />
            {appointmentTherapists(offers).length === 1 ? <div className="agenda-therapist">Therapeut <strong>{offers[0].practitionerName}</strong></div> :
            <label><span>Therapeut</span><select required disabled={offerState!=='ready'} value={selectedPractitioner} onChange={event=>change({...editor,fields:{...editor.fields,practitionerId:event.target.value,offerId:''}})}>
              <option value="">{offerState==='idle'?'Therapeuten laden…':'Kies een therapeut'}</option>
              {appointmentTherapists(offers).map(person=><option key={person.id} value={person.id}>{person.name}</option>)}
            </select></label>}
            <label><span>Afspraaktype</span><select required disabled={offerState!=='ready'||!selectedPractitioner} value={selectedOffer?.id || ''} onChange={event => change({ ...editor, fields: { ...editor.fields, offerId: event.target.value } })}>
              <option value="">{!selectedPractitioner?'Kies eerst een therapeut':'Kies een afspraaktype'}</option>
              {appointmentChoices(offers,selectedPractitioner).map(offer => <option key={offer.id} value={offer.id}>{offer.name} · {offer.duration} min · {offer.channel==='online'?'Online':offer.location||'In de praktijk'}</option>)}
            </select></label>
            {offerState === 'failed' && <button type="button" onClick={() => setOfferState('idle')}>Afspraaktypes opnieuw laden</button>}
            {offerState === 'ready' && !offers.length && <p role="status">Geen van de therapeuten heeft op dit moment een actief afspraaktype.</p>}
          </>}
          {editor.type === 'booking' && editor.original && <div className="agenda-original"><strong>{editor.original.title}</strong><p>Huidige afspraak · {rangeTitle(editor.original)}</p></div>}
          {editor.type === 'booking' && (selectedOffer || editor.original?.offerId) &&
            <AgendaSuggestions model={suggestions} start={editor.fields.startsAt} unavailable={unavailable} refresh={refresh}
              choose={slot => pickTime(slot.local)}/>}
          {editor.type !== 'event' && <label><span>{editor.type === 'booking' ? 'Starttijd' : 'Van'}</span><input required type="datetime-local" value={editor.fields.startsAt}
            onBlur={event => { if (editor.type === 'booking' && event.target.value && event.target.validity.valid) showTime(event.target.value); }}
            onChange={event => change({ ...editor, fields: { ...editor.fields, startsAt: event.target.value } } as Editor)} /></label>}
          {editor.type === 'booking' && preview && <div className="agenda-editor-hint" role="status">
            <strong>{selectedOffer?.name || editor.original?.subtitle} · {duration} min</strong>
            {selectedOffer && <div>{selectedOffer.practitionerName} · {selectedOffer.channel === 'online' ? 'Online' : selectedOffer.location || 'Praktijk'}</div>}
            {!preview.overlap && <p>{!preview.known ? 'Kijk in je agenda of dit moment nog vrij is.'
              : preview.matched ? 'De cliënt kan deze afspraak ook online boeken.'
              : suggestions.failed || suggestions.loading ? 'We weten nog niet of de cliënt dit moment online kan boeken.'
              : 'Voor dit gesprek kan de cliënt dit uur niet online kiezen.'}</p>}
          </div>}
          {editorError && !booking && <p className="practice-agenda-form-error" role="alert">{editorError}</p>}
        </fieldset>
        <footer>
          {booking && <>
            {preview && <strong>{dateTime.format(new Date(preview.start))} – {clockTime.format(new Date(preview.end))}</strong>}
            {editorError || preview?.overlap
              ? <p className="practice-agenda-form-error" role="alert">{editorError || 'Dit tijdstip overlapt met een ander moment. Kies een ander tijdstip.'}</p>
              : <p className="agenda-mail-note">De cliënt krijgt een melding als die dat zo heeft ingesteld.</p>}
          </>}
          {editor.type === 'event' && editor.fields.id && <button type="button" className="unified-agenda__delete" disabled={busy} onClick={() => {
            const { id, revision, title } = editor.fields;
            const parameters = new URLSearchParams({ id: id || '', revision: revision || '' });
            void mutate(practice ? endpoint : `${endpoint}?${parameters}`, practice ? 'POST' : 'DELETE', { action: 'external_delete', id, revision }, 'Moment verwijderd.', `Moment “${title}” verwijderen?`);
          }}>Verwijderen</button>}
          <span />
          <button className="unified-agenda__save" type="submit" disabled={busy || Boolean(booking && preview?.overlap)}>{busy ? 'Bezig…' : editor.type === 'booking' ? editor.original ? 'Verplaatsen' : 'Inplannen' : 'Opslaan'}</button>
        </footer>
      </form>}
    </AgendaPanel>}
  </div>;
}
