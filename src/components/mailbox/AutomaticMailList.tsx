import {useEffect, useRef, useState} from 'react';
import {mailApi} from '../../lib/mailbox/types';
import type {AutomaticMail, AutomaticPage} from '../../lib/mailbox/automatic';
import MailIcon, {automaticLabel, type IconName} from './MailIcon';
import './automatic-mail.css';

const statuses = {
  all:'Alle statussen', sent:'Verzonden', pending:'Gepland', failed:'Mislukt',
  sending:'Bezig', unconfirmed:'Overgeslagen of onbevestigd',
} as const;
type Query = {page:number; queue:string; status:keyof typeof statuses; search:string};
const initial: Query = {page:1, queue:'', status:'all', search:''};
const format = new Intl.DateTimeFormat('nl-BE', {dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Brussels'});
const day = new Intl.DateTimeFormat('nl-BE', {dateStyle:'medium',timeZone:'Europe/Brussels'});
const clock = new Intl.DateTimeFormat('nl-BE', {timeStyle:'short',timeZone:'Europe/Brussels'});

function delivery(mail:AutomaticMail): {label:string; icon:IconName; note:string} {
  switch (mail.status) {
    case 'sent': return {label:'Verzonden',icon:'accepted',
      note:'De mailserver heeft deze mail aanvaard. Je kunt niet zien of de ontvanger de mail kreeg of las.'};
    case 'pending': return {label:'Gepland',icon:'clock',
      note:mail.attempts ? 'De vorige poging lukte niet. Er staat een nieuwe poging gepland.' :
        'Deze mail staat klaar voor automatische verzending. Het precieze tijdstip kan nog veranderen.'};
    case 'sending': return mail.lease_until && Date.parse(mail.lease_until) > Date.now()
      ? {label:'Bezig',icon:'refresh',note:'De verzending is bezig. Vernieuw het overzicht straks om het resultaat te zien.'}
      : {label:'Onderbroken',icon:'warning',note:'De verzending werd onderbroken. Vraag eerst na of de mail is aangekomen.'};
    case 'unconfirmed': return mail.skipped
      ? {label:'Overgeslagen',icon:'skipped',note:'Deze mail is overgeslagen. Er is geen mail verstuurd.'}
      : {label:'Onbevestigd',icon:'warning',note:'Voor deze mail ontbreekt een verzendbevestiging. Vraag eerst na of de mail is aangekomen.'};
    case 'failed': {
      if (mail.issue === 'lease_expired') return {label:'Onzeker',icon:'warning',
        note:'De verzending werd onderbroken. De mail kan toch zijn aangekomen. Vraag dit eerst na voor je opnieuw mailt.'};
      if (mail.issue === 'recipient_changed') return {label:'Geblokkeerd',icon:'warning',
        note:'Het adres of dossier is veranderd. Kijk het dossier en de afspraak na voor je opnieuw mailt.'};
      return {label:'Mislukt',icon:'warning', note:mail.issue === 'not_configured'
        ? 'De mailinstellingen zijn onvolledig. Laat ze nakijken voor je het opnieuw probeert.'
        : 'De verzending is mislukt. Controleer het adres en vraag na of de mail toch is aangekomen voor je opnieuw mailt.'};
    }
  }
}

type MailText = {subject:string;text:string;hiddenLinks?:boolean;attachment?:{name:string;text:string}};
function MailPreview({mail,onClose}: {mail:AutomaticMail;onClose:()=>void}) {
  const {id,queue,hasCopy} = mail;
  const [example,setExample] = useState<MailText>();
  const [failed,setFailed] = useState(false);
  const [retry,setRetry] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { if (element?.open) element.close(); };
  },[]);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    mailApi<MailText>(hasCopy ? {action:'sentCopy',id,queue} : {action:'bookingExample',id},controller.signal).then(result => {
      if (!controller.signal.aborted) setExample(result);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[id,queue,hasCopy,retry]);
  return <dialog className="mb-auto-example" ref={dialog} onClose={onClose} aria-label={hasCopy ? 'Verzendkopie' : 'Voorbeeld van de afspraakmail'}>
    <header>
      <h2><MailIcon name="read" size={19}/>{hasCopy ? 'Verzendkopie' : 'Voorbeeld van je afspraakmail'}</h2>
      <button type="button" className="mb-icon" aria-label={hasCopy ? 'Verzendkopie sluiten' : 'Voorbeeld sluiten'} onClick={() => dialog.current?.close()}>
        <MailIcon name="close"/>
      </button>
    </header>
    <div className="mb-letter" tabIndex={0} role="region" aria-label={hasCopy ? 'Verstuurde tekst' : 'Voorbeeldtekst'}>
    {failed ? <><p role="alert">{hasCopy ? 'De verzendkopie' : 'Het voorbeeld'} is niet beschikbaar. Vernieuw het overzicht of probeer het straks opnieuw.</p>
      <button type="button" className="mb-button" onClick={() => setRetry(n => n+1)}>Opnieuw proberen</button></>
      : example ? <>
        {hasCopy ? <p>Je leest de tekst zoals die verstuurd is.{example.hiddenLinks && ' Persoonlijke links en toegangscodes zijn verborgen.'}</p> :
          <p>Je ziet de bewaarde afspraakgegevens met de tekst van het huidige sjabloon. De uiteindelijke mail kan afwijken. Links zijn weggelaten.</p>}
        <h3>{example.subject}</h3>
        {hasCopy && <div className="mb-auto-address">
          {mail.recipient_email && (mail.recipient_source === 'snapshot' || mail.recipient_source === 'job') &&
            <span>Aan <bdi>{mail.recipient_email}</bdi></span>}
          {mail.sent_at && <time dateTime={mail.sent_at}>{format.format(new Date(mail.sent_at))}</time>}
        </div>}
        <div className="mb-text">{example.text}</div>
        {example.attachment && <details>
          <summary>
            <MailIcon name="file" size={18}/><span>Bijlage · <bdi>{example.attachment.name}</bdi></span>
            <MailIcon name="down" size={17}/>
          </summary>
          <div className="mb-text">{example.attachment.text}</div>
        </details>}
      </> : <p role="status">{hasCopy ? 'Verzendkopie' : 'Voorbeeld'} ophalen…</p>}
    </div>
  </dialog>;
}

function Receipt({mail}: {mail:AutomaticMail}) {
  const [open,setOpen] = useState(false);
  const [preview,setPreview] = useState(false);
  const canPreview = mail.hasCopy || (mail.queue === 'booking_mail_jobs' && (mail.status === 'sent' || mail.status === 'pending'));
  const state = delivery(mail);
  const detailId = 'delivery-'+mail.queue+'-'+mail.id;
  const current = mail.recipient_source === 'current' || mail.recipient_source === 'order';
  const date = mail.sent_at || mail.next_attempt_at || mail.created_at;
  const dateLabel = mail.sent_at ? 'Verzonden' : mail.next_attempt_at ? 'Gepland' : 'Aangemaakt';
  const differentClient = mail.client_name && mail.client_name !== mail.recipient_name;
  const link = '/admin/mail?' + new URLSearchParams({queue:mail.queue,status:mail.status});
  return <li data-attention={state.icon === 'warning' ? (mail.status === 'failed' ? 'failed' : 'uncertain') : undefined}>
    <button type="button" className="mb-auto-row" aria-expanded={open} aria-controls={detailId}
      onClick={() => {setOpen(!open); setPreview(false);}} onKeyDown={event => { if (event.key === 'Escape') setOpen(false); }}>
      <span className="mb-auto-kind"><strong>{mail.title}</strong>
        <span className="mb-auto-meta">
          <small>{mail.category}{differentClient && <> · Over <bdi>{mail.client_name}</bdi></>}</small>
          {mail.hasCopy && <span className="mb-auto-copy"><MailIcon name="read" size={15}/>Verzendkopie</span>}
        </span>
      </span>
      <span className="mb-auto-recipient">
        <bdi>{mail.recipient_name || 'Naam onbekend'}</bdi>
        <small>{current && 'Huidig adres · '}<bdi>{mail.recipient_email || 'Adres onbekend'}</bdi></small>
      </span>
      <span className="mb-auto-status" data-icon={state.icon}>
        <MailIcon name={state.icon} size={18}/>{state.label}
      </span>
      <time dateTime={date}><span className={dateLabel === 'Aangemaakt' ? 'mb-auto-created' : 'sr-only'}>{dateLabel} </span><span>{day.format(new Date(date))}</span>
        <small>{clock.format(new Date(date))}</small>
      </time>
      <MailIcon name={open ? 'down' : 'right'} size={17}/>
    </button>
    <div id={detailId} className="mb-auto-detail" hidden={!open}>
      <div>
        <p>{state.note}</p>
        {current && <p>Je ziet het huidige adres uit {mail.recipient_source === 'order' ? 'de bestelling' : 'het gesprek of account'}.
          {mail.status === 'sent' && ' Het oorspronkelijke verzendadres is niet apart bewaard.'}</p>}
        {mail.queue === 'website_mail_jobs' && mail.recipient_source === 'job' && mail.recipient_name &&
          <p>De naam komt uit de huidige aankoopgegevens.</p>}
        {mail.status === 'sent' && !mail.hasCopy && <p>Voor deze mail is geen verzendkopie beschikbaar.</p>}
        <div className="mb-auto-actions">
          {canPreview && <button type="button" className="mb-button" aria-haspopup="dialog" onClick={() => setPreview(true)}>
            <MailIcon name="read" size={16}/>{mail.hasCopy ? 'Verzendkopie bekijken' : 'Voorbeeld bekijken'}
          </button>}
          <a href={link}>Open Mailopvolging<MailIcon name="right" size={15}/></a>
        </div>
      </div>
      <dl>
        <div><dt>Aangemaakt</dt><dd>{format.format(new Date(mail.created_at))}</dd></div>
        {dateLabel !== 'Aangemaakt' && <div><dt>{dateLabel}</dt><dd>{format.format(new Date(date))}</dd></div>}
        <div><dt>Verzendpogingen</dt><dd>{mail.attempts}</dd></div>
      </dl>
      {open && canPreview && preview && <MailPreview mail={mail} onClose={() => setPreview(false)}/>}
    </div>
  </li>;
}

type Props = {
  contact?:string;
  refresh:number;
  loading:boolean;
  onLoading:(value:boolean)=>void;
  onRetry:()=>void;
};

export default function AutomaticMailList({contact,refresh,loading,onLoading,onRetry}:Props) {
  const [query,setQuery] = useState(initial);
  const [text,setText] = useState('');
  const [result,setResult] = useState<AutomaticPage>();
  const [error,setError] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const filtered = !!(query.queue || query.search || query.status !== 'all');
  const search = (change:Partial<Query>) => {
    const next = {...query, search:text.trim(), page:1, ...change};
    setText(next.search);
    if (next.search === query.search && next.queue === query.queue && next.status === query.status && next.page === query.page) return;
    list.current?.scrollTo(0,0);
    setResult(previous => previous && {...previous,items:[],total:0});
    onLoading(true);
    setQuery(next);
  };
  useEffect(() => {
    const controller = new AbortController();
    onLoading(true);
    setError('');
    mailApi<AutomaticPage>({action:'automatic',...query,contact},controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(e => {
      if (!controller.signal.aborted) setError(e instanceof Error && !(e instanceof TypeError)
        ? e.message : 'Je automatische mails konden niet worden opgehaald. Controleer je verbinding.');
    }).finally(() => {
      if (!controller.signal.aborted) onLoading(false);
    });
    return () => controller.abort();
  },[query,contact,refresh,onLoading]);

  return <section aria-label={automaticLabel} className="mb-list mb-auto">
    <div className="mb-tools">
      <form className="mb-search" role="search" aria-label="Zoeken in automatische mails" onSubmit={event => {
        event.preventDefault();
        search({});
        if (matchMedia('(pointer: coarse)').matches) event.currentTarget.querySelector('input')?.blur();
      }}>
        <input type="search" placeholder="Naam of e-mailadres" aria-label="Zoek op naam of e-mailadres"
          maxLength={254} autoComplete="off" spellCheck={false} enterKeyHint="search" value={text} onChange={event => {
            const value = event.currentTarget.value;
            setText(value);
            if (!value) search({search:''});
          }}/>
        <button type="submit" className="mb-icon" title="Zoeken" aria-label="Zoeken"><MailIcon name="search"/></button>
      </form>
      <div className="mb-auto-filters">
        <label><select aria-label="Categorie" value={query.queue} onChange={event => search({queue:event.currentTarget.value})}>
          <option value="">Categorie</option>
          {result?.categories.map(category => <option key={category.table} value={category.table}>{category.label}</option>)}
        </select><MailIcon name="down" size={16}/></label>
        <label><select aria-label="Verzendstatus" value={query.status} onChange={event => search({status:event.currentTarget.value as Query['status']})}>
          {Object.entries(statuses).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
        </select><MailIcon name="down" size={16}/></label>
      </div>
    </div>
    <div className="mb-auto-summary">
      <span role="status">{loading ? 'Verzendingen ophalen…' : !error && result &&
        (result.total === 1 ? '1 automatische mail' : result.total+' automatische mails')}</span>
      {!filtered && <span className="mb-auto-order">Laatst aangemaakt bovenaan</span>}
      {filtered && <button type="button" onClick={() => search(initial)}><MailIcon name="close" size={15}/>Filters wissen</button>}
    </div>
    <div className="mb-scroll" ref={list} aria-busy={loading}>
      {error ? <div className="mb-state"><p role="alert" className="mb-error">{error}</p>
        <button type="button" className="mb-button" onClick={onRetry}>Opnieuw proberen</button></div>
      : result?.items.length ? <>
        <div className="mb-auto-head" aria-hidden="true"><span>Mail</span><span>Ontvanger</span><span>Status</span><span>Tijdstip</span></div>
        <ul>{result.items.map(mail => <Receipt key={mail.queue+mail.id} mail={mail}/>)}</ul>
      </> : !loading && <div className="mb-state">
        <p>{filtered ? 'Geen automatische mails gevonden met deze filters.' : contact
          ? 'Geen automatische mails gevonden voor dit adres.' : 'Hier verschijnen je automatische mails zodra ze zijn aangemaakt.'}</p>
      </div>}
    </div>
    {result && result.pages > 1 && !error && <footer className="mb-pages">
      <button type="button" className="mb-icon" disabled={result.page === 1 || loading} onClick={() => search({page:result.page-1,search:query.search})}
        aria-label="Vorige pagina"><MailIcon name="left"/></button>
      <span>Pagina {result.page} van {result.pages}</span>
      <button type="button" className="mb-icon" disabled={result.page === result.pages || loading} onClick={() => search({page:result.page+1,search:query.search})}
        aria-label="Volgende pagina"><MailIcon name="right"/></button>
    </footer>}
  </section>;
}
