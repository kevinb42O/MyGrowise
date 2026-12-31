import {useEffect, useState} from 'react';
import type {Header, ListQuery, ListResult, MailFilter} from '../../lib/mailbox/types';
import MailInitials from './MailInitials';
import {dayInBrussels,followUpLabel,nextDay} from '../../lib/mailbox/followUpDate';
import {isOutgoingMail} from './ComposerContent';
import MailIcon, {folderNames} from './MailIcon';

const filters: Record<MailFilter, string> = {all:'Alle', unread:'Ongelezen', flagged:'Opvolgen'};
const timeZone = 'Europe/Brussels';
const full = new Intl.DateTimeFormat('nl-BE', {timeZone, dateStyle:'long', timeStyle:'short'});
const recent = new Intl.DateTimeFormat('nl-BE', {timeZone, day:'numeric', month:'short'});
const clock = new Intl.DateTimeFormat('nl-BE', {timeZone, timeStyle:'short'});
const short = new Intl.DateTimeFormat('nl-BE', {timeZone, day:'numeric', month:'short', year:'numeric'});

type ListProps = {
  ownAddress: string;
  onAutomatic: () => void;
  query: ListQuery;
  result?: ListResult;
  selected?: string;
  busy: boolean;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onQuery: (opts: Partial<ListQuery>) => void;
  onOpen: (mail: Header, target: HTMLButtonElement) => void;
  onFlag: (mail: Header) => void;
};

function Row({mail, ownAddress, selected, history, busy, onOpen, onFlag}: Pick<ListProps, 'ownAddress'|'selected'|'busy'|'onOpen'|'onFlag'> & {mail: Header; history: boolean}) {
  const outbound = (mail.folder === 'sent' || mail.folder === 'archive' || mail.folder === 'trash') && isOutgoingMail(mail, ownAddress);
  const showRecipient = outbound || mail.folder === 'drafts' || mail.isDraft;
  const address = showRecipient ? mail.to[0] : mail.from;
  const who = showRecipient
    ? (mail.to.length ? 'Aan ' + mail.to.join(', ') : 'Geen ontvanger')
    : mail.fromName || mail.from || 'Onbekende afzender';
  const date = new Date(mail.date);
  const today = dayInBrussels();
  const day = Number.isFinite(date.getTime()) ? dayInBrussels(date) : '';
  const when = !day ? '' : day === today ? clock.format(date) : nextDay(day) === today ? 'Gisteren'
    : day.slice(0,4) === today.slice(0,4) ? recent.format(date) : short.format(date);
  const title = mail.subject || '(Geen onderwerp)';
  const action = mail.flagged ? 'Opvolging stoppen' : 'Opvolgen';
  return <li className="mb-row" data-selected={mail.id === selected} data-unread={!mail.read}>
    <button className="mb-row-open" type="button" onClick={event => onOpen(mail, event.currentTarget)} aria-current={mail.id === selected || undefined}>
      <MailInitials name={showRecipient ? undefined : mail.fromName} address={address}/>
      <span className="mb-who" title={who}><bdi>{who}</bdi>
        {!showRecipient && mail.fromName && address && mail.fromName !== address &&
          <bdi className="mb-from-address">{address}</bdi>}
      </span>
      {!mail.read && <span className="sr-only">Ongelezen</span>}
      <span className="mb-subject" title={title}>{history && <span className="mb-source">{folderNames[mail.folder]} · </span>}
        {mail.folder === 'trash' && mail.isDraft && <span className="mb-source">Concept · </span>}<bdi>{title}</bdi></span>
      {mail.followUp && <time className="mb-due" data-due={mail.followUp <= today} dateTime={mail.followUp}>
        <MailIcon name="appointment" size={14}/><span className="sr-only">Opvolgdatum</span>{followUpLabel(mail.followUp,today)}
      </time>}
      <span className="mb-when">
        {mail.attachments && <><MailIcon name="file" size={15}/><span className="sr-only">Met bijlage</span></>}
        {when && <time dateTime={mail.date} title={full.format(date)}>{when}</time>}
      </span>
    </button>
    <button className="mb-icon mb-flag" type="button" aria-label={action+' · '+title} title={action}
      aria-pressed={mail.flagged} disabled={busy} onClick={() => onFlag(mail)}>
      <MailIcon name="flag" size={17} filled={mail.flagged}/>
    </button>
  </li>;
}

export default function MailList({ownAddress, onAutomatic, query, result, selected, busy, loading, error, onRetry, onQuery, onOpen, onFlag}: ListProps) {
  const [text, setText] = useState(query.search);
  useEffect(() => { setText(query.search); }, [query]);
  const follow = query.filter === 'flagged' && ['inbox','sent','archive'].includes(query.folder);
  const reset = () => { setText(''); onQuery({page:1, search:'', filter:'all'}); };
  const submit = (search: string, filter = query.filter) => {
    setText(search);
    if (search !== query.search || filter !== query.filter) onQuery({search, filter, page:1});
  };
  return <section className="mb-list" aria-label={query.contact ? 'Mailgeschiedenis' : folderNames[query.folder]}>
    <div className="mb-tools">
      <form className="mb-search" role="search" aria-label="Zoeken in je mail" onSubmit={event => {
        event.preventDefault();
        submit(text.trim());
        if (matchMedia('(pointer: coarse)').matches) event.currentTarget.querySelector('input')?.blur();
      }}>
        <input type="search" placeholder={query.contact || follow ? 'Zoek in deze mails' : 'Zoek in '+folderNames[query.folder]}
          aria-label="Zoek in je mail" enterKeyHint="search" maxLength={200} value={text}
          autoComplete="off" onChange={event => {
            const value = event.currentTarget.value;
            setText(value);
            if (!value) submit('');
          }}/>
        <button type="submit" className="mb-icon" title="Zoeken" aria-label="Zoeken"><MailIcon name="search"/></button>
      </form>
      <div role="group" aria-label="Filter" className="mb-filters">
        {(Object.keys(filters) as MailFilter[]).map(filter =>
          <button type="button" key={filter} aria-pressed={query.filter === filter} onClick={() => submit(text.trim(), filter)}>
            {filters[filter]}
          </button>)}
      </div>
    </div>
    <div className="mb-scroll" aria-busy={loading}>
      {follow && !query.contact && <p className="mb-follow-scope">Postvak IN, Verzonden en Archief · vroegste opvolgdatum eerst</p>}
      {result?.datesUnavailable && <p role="alert" className="mb-error">Je opvolgdatums konden niet worden opgehaald.</p>}
      {error && <div className="mb-state"><p role="alert" className="mb-error">{error}</p>
        <button type="button" className="mb-button" onClick={onRetry}>Opnieuw proberen</button>
      </div>}
      {!result && !error && <p className="mb-state" role="status">Mail ophalen…</p>}
      {result && !error && !result.items.length && <div className="mb-state" role="status">
        <p>{query.search ? 'Geen mail gevonden voor ‘'+query.search+'’.' :
          query.filter === 'flagged' ? 'Geen mails om op te volgen.' :
          query.filter === 'unread' ? 'Geen ongelezen mails.' :
          query.contact ? 'Geen mails gevonden voor dit adres.' : 'Deze map is leeg.'}</p>
        {(query.search || query.filter !== 'all') && <button className="mb-button" type="button" onClick={reset}>Alle mails tonen</button>}
        {query.folder === 'sent' && !query.contact && !query.search && query.filter === 'all' && <>
          <p>Afspraakbevestigingen en andere automatische mails kun je apart nakijken.</p>
          <button className="mb-button" type="button" onClick={onAutomatic}>Bekijk automatische mails</button>
        </>}
      </div>}
      {result && !!result.items.length && <ul key={JSON.stringify([query.page,query.search,query.filter])}>
        {result.items.map(mail => <Row key={mail.id} mail={mail} ownAddress={ownAddress} selected={selected} history={!!query.contact || follow}
          busy={busy} onOpen={onOpen} onFlag={onFlag}/>)}
      </ul>}
    </div>
    {result && (result.page > 1 || result.hasMore) && <footer className="mb-pages">
      <button type="button" className="mb-icon" disabled={result.page === 1 || loading} onClick={() => onQuery({page:result.page-1})}
        aria-label="Vorige pagina" title="Vorige pagina"><MailIcon name="left"/></button>
      <span>Pagina {result.page}</span>
      <button type="button" className="mb-icon" disabled={!result.hasMore || loading} onClick={() => onQuery({page:result.page+1})}
        aria-label="Volgende pagina" title="Volgende pagina"><MailIcon name="right"/></button>
    </footer>}
  </section>;
}
