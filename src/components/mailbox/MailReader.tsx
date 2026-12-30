import {useState} from 'react';
import {downloadFile, type Contact, type Compose, type Detail, type Folder} from '../../lib/mailbox/types';
import MailIcon, {folderNames} from './MailIcon';

export type OpenMail = Detail & {contacts: Contact[]; contactsUnavailable?: boolean};
type ReaderProps = {
  message: OpenMail;
  busy: boolean;
  onMark: (message: Detail, flag: 'read' | 'flagged') => void;
  onMove: (folder: Folder) => void;
  onCompose: (initial: Compose) => void;
  onHistory: (contact: Contact) => void;
};

const dateTime = new Intl.DateTimeFormat('nl-BE', {dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Brussels'});
const sizeFormat = new Intl.NumberFormat('nl-BE', {maximumFractionDigits: 1});
function fileSize(bytes: number) {
  return bytes >= 1048576 ? sizeFormat.format(bytes / 1048576) + ' MB' : Math.ceil(bytes / 1024) + ' kB';
}

// Keep remote images, HTML and tracking pixels out of the reader. Link visible web addresses only.
function MailText({text}: {text: string}) {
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

function Files({message}: {message: OpenMail}) {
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
      <MailIcon name="download"/><bdi>{file.filename}</bdi><small>{busy === file.index ? 'Ophalen…' : fileSize(file.size)}</small>
    </button>)}
    {error && <p className="mb-error" role="alert">{error}</p>}
  </section>;
}

export default function MailReader({message, busy, onMark, onMove, onCompose, onHistory}: ReaderProps) {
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
      {(folder === 'inbox' || folder === 'sent') &&
        <button className="mb-icon" type="button" title="Archiveren" aria-label="Archiveren" disabled={busy} onClick={() => onMove('archive')}><MailIcon name="archive"/></button>}
      {folder === 'inbox' &&
        <button className="mb-icon" type="button" title="Naar spam" aria-label="Naar spam" disabled={busy} onClick={() => onMove('junk')}><MailIcon name="junk"/></button>}
      {['archive','trash','junk'].includes(folder) && !trashedDraft &&
        <button className="mb-icon" type="button" title="Terug naar Postvak IN" aria-label="Terug naar Postvak IN" disabled={busy} onClick={() => onMove('inbox')}><MailIcon name="inbox"/></button>}
      {folder !== 'trash' &&
        <button className="mb-icon mb-remove" type="button" title="Naar prullenbak" aria-label="Naar prullenbak" disabled={busy} onClick={() => onMove('trash')}><MailIcon name="trash"/></button>}
    </div>
    <div className="mb-letter" tabIndex={0} role="region" aria-label="Inhoud van de mail">
      <h2 dir="auto">{message.subject || '(Geen onderwerp)'}</h2>
      <div className="mb-sender">
        <div><strong><bdi>{fromName || from || (isDraft ? 'Concept' : 'Onbekende afzender')}</bdi></strong>
          {from && from !== fromName && fromName && <bdi>{from}</bdi>}
        </div>
        <span>{folderNames[folder]}{Number.isFinite(date.getTime()) && <> · <time dateTime={message.date}>{dateTime.format(date)}</time></>}</span>
      </div>
      {to.length > 0 && <div className="mb-note">Aan <bdi>{to.join(', ')}</bdi></div>}
      {replyTo && replyTo.toLowerCase() !== from.toLowerCase() && <div className="mb-note">Antwoord naar <strong><bdi>{replyTo}</bdi></strong></div>}
      {message.contactsUnavailable && <p className="mb-note" role="status">Je cliëntgegevens konden niet worden geladen. {isDraft || trashedDraft ? 'Je concept blijft beschikbaar.' : 'Je kunt de mail wel lezen en beantwoorden.'}</p>}
      <MailText text={message.text}/>
      {message.files.length > 0 && <Files message={message}/>}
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
