import {useEffect, useId, useRef, useState} from 'react';
import {mailApi, type Detail, type Header} from '../../lib/mailbox/types';
import type {ConversationResult} from '../../lib/mailbox/conversation';
import MailIcon, {folderNames} from './MailIcon';
import './conversation.css';

type Props = {message: Detail; onOpen: (mail: Header) => void};
const date = new Intl.DateTimeFormat('nl-BE', {dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Brussels'});

function ConversationList({message, onOpen}: Props) {
  const panel = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ConversationResult>();

  useEffect(() => {
    if (open && (result || error)) toggle.current?.parentElement?.scrollIntoView({block:'nearest'});
  },[result,error,open]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setResult(undefined);
    setError('');
    mailApi<ConversationResult>({action:'conversation', id:message.id}, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof Error && !(reason instanceof TypeError)
        ? reason.message : 'Je gesprek kon niet worden opgehaald. Controleer je verbinding.');
    });
    return () => controller.abort();
  }, [message.id, open, retry]);

  return <section className="mb-conversation" aria-label="Gesprek" onKeyDown={event => {
    if (open && event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <button ref={toggle} type="button" className="mb-conversation-toggle" aria-expanded={open} aria-controls={panel}
      onClick={() => setOpen(!open)}>
      <MailIcon name="history" size={16}/>{open ? 'Gesprek verbergen' : 'Gesprek bekijken'}
      <MailIcon name={open ? 'down' : 'right'} size={15}/>
    </button>
    <div id={panel} hidden={!open}>
      {error ? <>
        <p role="alert" className="mb-error">{error}</p>
        <button type="button" className="mb-button" onClick={() => setRetry(n => n+1)}>Opnieuw proberen</button>
      </> : !result ? <p role="status">Gesprek ophalen…</p> : <>
        {!result.items.length && <p role="status">Geen andere mails in dit gesprek gevonden.</p>}
        {!!result.items.length && <ul aria-label="Andere mails in dit gesprek">
          {result.items.map(mail => <li key={mail.id}>
            <button type="button" className="mb-conversation-row" onClick={() => onOpen(mail)}>
              <span><bdi>{mail.subject || '(Geen onderwerp)'}</bdi>
                <small>{folderNames[mail.folder]} · <bdi>{mail.folder === 'sent' ? 'Aan '+mail.to.join(', ') : mail.fromName || mail.from}</bdi></small>
              </span>
              <time dateTime={mail.date}>{date.format(new Date(mail.date))}</time>
              <MailIcon name="right" size={16}/>
              {!mail.read && <span className="mb-conversation-unread">Ongelezen</span>}
            </button>
          </li>)}
        </ul>}
        {result.limited && <p>Je ziet alleen de recentste resultaten. Zoek in je mailbox voor oudere mails.</p>}
      </>}
    </div>
  </section>;
}

export default function Conversation(props: Props) {
  const {message} = props;
  if (message.isDraft || !['inbox','sent','archive'].includes(message.folder)) return null;
  return <ConversationList key={message.id} {...props}/>;
}
