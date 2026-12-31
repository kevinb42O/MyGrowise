import {useEffect, useId, useRef, useState} from 'react';
import {downloadFile, type Contact, type Compose, type Detail, type Folder} from '../../lib/mailbox/types';
import MailInitials from './MailInitials';
import FollowUp from './FollowUp';
import MailIcon, {folderNames} from './MailIcon';

export type OpenMail = Detail & {contacts: Contact[]; contactsUnavailable?: boolean; datesUnavailable?:boolean};
type ReaderProps = {
  message: OpenMail;
  busy: boolean;
  onConversation: () => void;
  onSchedule: (date:string) => Promise<boolean>;
  onMark: (message: Detail, flag: 'read' | 'flagged') => void;
  onMove: (folder: Folder) => void;
  onCompose: (initial: Compose) => void;
  onHistory: (contact: Contact) => void;
};

const dateTime = new Intl.DateTimeFormat('nl-BE', {dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Brussels'});
const sizeFormat = new Intl.NumberFormat('nl-BE', {maximumFractionDigits: 1});
function fileSize(bytes: number) {
  return bytes >= 1048576 ? sizeFormat.format(bytes / 1048576) + ' MB' : Math.ceil(bytes / 1024) + ' kB';
}

// Keep remote images, HTML and tracking pixels out of the reader. Link visible web addresses only.
export function MailText({text}: {text: string}) {
  if (!text.trim()) return <p className="mb-note">Dit bericht bevat geen leesbare tekst.</p>;
  return <div dir="auto" className="mb-text">{text.split(/(https?:\/\/[^\s<>"'\u202a-\u202e\u2066-\u2069]+)/ig).map((part, i) => {
    if (i % 2 === 0) return part;
    const link = part.replace(/[.,!?;:)\]]+$/, '');
    try {
      const url = new URL(link);
      if (url.username || url.password) return part;
      return <span key={i}><a href={url.href} target="_blank" rel="noopener noreferrer nofollow"><bdi>{link}</bdi></a>{part.slice(link.length)}</span>;
    } catch { return part; }
  })}</div>;
}

export function Files({message}: {message: OpenMail}) {
  const [busy, setBusy] = useState<number>();
  const [error, setError] = useState('');
  async function save(index: number) {
    setBusy(index);
    setError('');
    try {
      const file = await downloadFile(message.id, index);
      const url = URL.createObjectURL(new Blob([file], {type: 'application/octet-stream'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : 'Ophalen mislukt. Controleer je verbinding en probeer opnieuw.');
    } finally { setBusy(undefined); }
  }
  return <section className="mb-files" aria-label="Bijlagen">
    {message.files.map(file => <button key={file.index} type="button" className="mb-button" disabled={busy !== undefined} onClick={() => save(file.index)}>
      <MailIcon name="file"/><bdi>{file.filename}</bdi><small>{busy === file.index ? 'Ophalen…' : fileSize(file.size)}</small><MailIcon name="download" size={16}/>
    </button>)}
    {error && <p className="mb-error" role="alert">{error}</p>}
  </section>;
}

function MoveActions({message,busy,onMove}: Pick<ReaderProps,'message'|'busy'|'onMove'>) {
  const [expanded,setExpanded] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useId();
  useEffect(() => {
    if (!expanded) return;
    const dismiss = (event:PointerEvent) => {
      if (event.target instanceof Node && !group.current?.contains(event.target)) setExpanded(false);
    };
    document.addEventListener('pointerdown',dismiss);
    return () => document.removeEventListener('pointerdown',dismiss);
  },[expanded]);
  const moves: [Folder,string][] = [];
  const {folder} = message;
  if (folder === 'trash' && message.isDraft) return null;
  if (folder === 'inbox' || folder === 'sent') moves.push(['archive','Archiveren']);
  if (folder === 'inbox') moves.push(['junk','Naar spam']);
  if (['archive','trash','junk'].includes(folder)) moves.push(['inbox','Terug naar Postvak IN']);
  if (folder !== 'trash') moves.push(['trash','Naar prullenbak']);
  return <div ref={group} className="mb-moves" onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setExpanded(false);
  }} onKeyDown={event => {
    if (event.key === 'Escape' && expanded) {
      event.stopPropagation();
      setExpanded(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" className="mb-button mb-move-toggle" aria-expanded={expanded} aria-controls={options}
      disabled={busy} onClick={() => setExpanded(!expanded)}>Verplaats<MailIcon name="down" size={16}/></button>
    <div id={options} className="mb-move-options">
      {moves.map(([target,label]) => <button key={target} type="button" disabled={busy}
        className={target === 'trash' ? 'mb-icon mb-remove' : 'mb-icon'} title={label} aria-label={label}
        onClick={() => {setExpanded(false); onMove(target);}}>
        <MailIcon name={target}/><span>{label}</span>
      </button>)}
    </div>
  </div>;
}

export default function MailReader({message, busy, onMark, onMove, onCompose, onHistory, onConversation, onSchedule}: ReaderProps) {
  const {folder, fromName, from, to, flagged, contacts, replyTo} = message;
  const isDraft = folder === 'drafts';
  const trashedDraft = folder === 'trash' && message.isDraft;
  const date = new Date(message.date);
  const readLabel = message.read ? 'Markeer als ongelezen' : 'Markeer als gelezen';
  const followLabel = flagged ? 'Opvolging stoppen' : 'Opvolgen';
  const replyContact = contacts.length === 1 ? contacts[0] : undefined;
  return <>
    <div className="mb-actionbar">
      <button className="mb-icon" type="button" disabled={busy} onClick={() => onMark(message, 'read')} aria-label={readLabel} title={readLabel}>
        <MailIcon name={message.read ? 'unread' : 'read'}/>
      </button>
      <button className="mb-icon mb-flag" type="button" aria-pressed={flagged} aria-label={followLabel} title={followLabel}
        disabled={busy} onClick={() => onMark(message, 'flagged')}><MailIcon name="flag" filled={flagged}/></button>
      <MoveActions message={message} busy={busy} onMove={onMove}/>
    </div>
    <div className="mb-letter" tabIndex={0} role="region" aria-label="Inhoud van de mail">
      <h2 dir="auto">{message.subject || '(Geen onderwerp)'}</h2>
      <div className="mb-sender">
        <MailInitials name={fromName} address={from}/>
        <div className="mb-sender-name"><strong><bdi>{fromName || from || (isDraft ? 'Concept' : 'Onbekende afzender')}</bdi></strong>
          {from && from !== fromName && fromName && <bdi>{from}</bdi>}
          {to.length > 0 && <div className="mb-note">Aan <bdi>{to.join(', ')}</bdi></div>}
          {replyTo && replyTo.toLowerCase() !== from.toLowerCase() && <div className="mb-note">Antwoord naar <strong><bdi>{replyTo}</bdi></strong></div>}
        </div>
        <div className="mb-sender-when">
          <span>{folderNames[folder]}</span>
          {Number.isFinite(date.getTime()) && <time dateTime={message.date}>{dateTime.format(date)}</time>}
        </div>
      </div>
      {message.contactsUnavailable && <p className="mb-note" role="status">Je cliëntgegevens konden niet worden geladen. {isDraft || trashedDraft ? 'Je concept blijft beschikbaar.' : 'Je kunt de mail wel lezen en beantwoorden.'}</p>}
      {message.datesUnavailable && <p className="mb-error" role="alert">Je opvolgdatum kon niet worden opgehaald.</p>}
      {!message.isDraft && ['inbox','sent','archive'].includes(folder) &&
        <FollowUp date={message.followUp} busy={busy} onSchedule={onSchedule} onStop={()=>onMark(message,'flagged')}/>}
      <MailText text={message.text}/>
      {message.files.length > 0 && <Files message={message}/>}
      {!message.isDraft && ['inbox','sent','archive'].includes(folder) &&
        <button type="button" className="mb-conversation-toggle" onClick={onConversation}>
          <MailIcon name="history" size={16}/>Gesprek bekijken<MailIcon name="right" size={15}/>
        </button>}
      {contacts.length > 0 && <section className="mb-match" aria-label="Gevonden cliënten">
        {contacts.length > 1 && <p>Meerdere dossiers gevonden. Controleer voor wie de mail bedoeld is.</p>}
        {contacts.map(contact => <div key={contact.id}>
          <strong><bdi>{contact.name}</bdi></strong>
          <div className="mb-client-links">
            <a href={contact.dossierUrl}><MailIcon name="dossier" size={16}/>Dossier</a>
            <a href={contact.agendaUrl}><MailIcon name="appointment" size={16}/>Afspraak plannen</a>
            <button type="button" onClick={() => onHistory(contact)}><MailIcon name="history" size={16}/>Mailgeschiedenis</button>
          </div>
        </div>)}
      </section>}
    </div>
    <footer className="mb-reply">
      {trashedDraft ? (
        <button type="button" className="mb-button mb-primary" disabled={busy} onClick={() => onMove('drafts')}>
          <MailIcon name="drafts"/>Terug naar Concepten
        </button>
      ) : isDraft ? (message.multiRecipient || to.length > 1 ?
        <span>Dit concept heeft meerdere ontvangers. Bewerk het in Webnode.</span> :
        <button type="button" className="mb-button mb-primary" onClick={() => onCompose({mode:'draft', message, contact:replyContact})}>
          <MailIcon name="write"/>Concept bewerken
        </button>
      ) : <>
        <button type="button" className="mb-button mb-primary" disabled={!(from || replyTo || to.length)}
          onClick={() => onCompose({mode:'reply', message, contact:replyContact})}><MailIcon name="reply"/>Beantwoorden</button>
        <button type="button" className="mb-button" onClick={() => onCompose({mode:'forward', message})}>
          <MailIcon name="forward"/>Doorsturen
        </button>
      </>}
    </footer>
  </>;
}
