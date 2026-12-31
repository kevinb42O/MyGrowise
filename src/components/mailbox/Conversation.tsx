import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {mailApi, type Compose, type Header} from '../../lib/mailbox/types';
import type {ConversationResult} from '../../lib/mailbox/conversation';
import {replyAddress, isOutgoingMail} from './ComposerContent';
import {Files, MailText, type OpenMail} from './MailReader';
import MailInitials from './MailInitials';
import MailIcon from './MailIcon';
import './conversation.css';

type Props = {
  message: OpenMail;
  ownAddress: string;
  onCompose: (initial: Compose) => void;
  onMark: (mail: Header, flag:'read') => Promise<boolean>;
};
type DetailState = OpenMail | {error:string};
const date = new Intl.DateTimeFormat('nl-BE', {dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Brussels'});
const batch = 6;
const failure = (reason:unknown) => reason instanceof Error && !(reason instanceof TypeError)
  ? reason.message : 'Ophalen mislukt. Controleer je verbinding en probeer opnieuw.';

type ThreadProps = Props & ConversationResult & {refreshing:boolean; error?:string; retry:()=>void};
function Thread({message, ownAddress, onCompose, onMark, items, limited, refreshing, error, retry}: ThreadProps) {
  const last = items.at(-1) || message;
  const previousLast = useRef(last.id);
  const [jumpToNew, setJumpToNew] = useState(false);
  const [expanded, setExpanded] = useState(new Set([last.id]));
  const [showFiles, setShowFiles] = useState(false);
  const [limit, setLimit] = useState(batch);
  const [details, setDetails] = useState<Record<string,DetailState>>({[message.id]:message});
  const requests = useRef(new Map<string,AbortController>());
  const seen = useRef(new Set([message.id]));
  const panel = useRef<HTMLDivElement>(null);
  const latest = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const positions = useRef({thread:0,files:0});
  const positioned = useRef(false);
  const files = useMemo(() => items.filter(mail => mail.attachments || (mail.id === message.id && message.files.length)),
    [items, message.id, message.files.length]);
  const recent = useMemo(() => files.slice(-limit).reverse(),[files,limit]);
  const lastDetail = details[last.id];
  const replyTo = replyAddress(last,ownAddress);

  // The list and the conversation refresh together, but keep the open rows,
  // scroll position and current attachment view while reading older mail.
  useLayoutEffect(() => {
    if (previousLast.current === last.id) return;
    previousLast.current = last.id;
    setExpanded(current => new Set(current).add(last.id));
    setJumpToNew(true);
  }, [last.id]);
  function goToNew() {
    const area = panel.current;
    const target = latest.current;
    if (!area || !target) return;
    setExpanded(current => new Set(current).add(last.id));
    setJumpToNew(false);
    area.scrollTop += target.getBoundingClientRect().top - area.getBoundingClientRect().top - 2;
    target.focus({preventScroll:true});
  }

  useEffect(() => {
    const active = requests.current;
    return () => {
      active.forEach(request => request.abort());
      active.clear();
    };
  }, []);

  useEffect(() => {
    // Limit simultaneous IMAP connections even if a conversation has many files.
    const wanted = showFiles ? recent : items.filter(mail => expanded.has(mail.id));
    for (const mail of wanted) {
      const {id} = mail;
      if (details[id] || requests.current.has(id)) continue;
      if (requests.current.size >= 2) break;
      const request = new AbortController();
      requests.current.set(id,request);
      const finish = (detail:DetailState) => {
        if (request.signal.aborted) return;
        requests.current.delete(id);
        setDetails(current => ({...current, [id]:detail}));
      };
      mailApi<OpenMail>({action:'open',id}, request.signal).then(finish, reason => finish({error:failure(reason)}));
    }
  }, [details, expanded, items, recent, showFiles]);

  // Opening the files panel can retrieve a body. Only a visible, expanded
  // message counts as read, never an attachment lookup or a collapsed row.
  useEffect(() => {
    if (showFiles || !panel.current) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.mail;
        if (!entry.isIntersecting || entry.intersectionRect.height < 1 || !id) continue;
        if (id === last.id && details[id]) setJumpToNew(false);
        if (seen.current.has(id)) continue;
        const mail = details[id];
        if (!mail || 'error' in mail || mail.read) continue;
        seen.current.add(id);
        void onMark(mail,'read').then(ok => {
          if (!ok) { seen.current.delete(id); return; }
          setDetails(current => ({...current, [id]:{...mail,read:true}}));
        });
      }
    }, {root:panel.current});
    panel.current.querySelectorAll('[data-mail]').forEach(element => observer.observe(element));
    return () => observer.disconnect();
  }, [expanded, details, onMark, showFiles, last.id]);

  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = showFiles ? positions.current.files : positions.current.thread;
  }, [showFiles]);
  useLayoutEffect(() => {
    const area = panel.current;
    if (positioned.current || !area || showFiles || !lastDetail) return;
    positioned.current = true;
    if (area.scrollTop || !latest.current) return;
    const top = latest.current.getBoundingClientRect().top - area.getBoundingClientRect().top;
    // Keep the previous sender in sight when that still leaves enough room
    // for the start of the reply, even on a narrow phone.
    const reserve = Math.min(200, Math.round(area.clientHeight * .65));
    const available = area.clientHeight - latest.current.offsetHeight - reserve;
    if (top <= available) return;
    const previous = latest.current.parentElement?.previousElementSibling;
    const context = previous?.matches('.mb-thread-mail') ? previous.getBoundingClientRect().height : 0;
    area.scrollTop = top - (context <= available ? context : 0) - 2;
  }, [lastDetail,showFiles]);
  useEffect(() => { panel.current?.focus({preventScroll:true}); }, []);

  function switchView() {
    positions.current[showFiles ? 'files' : 'thread'] = panel.current?.scrollTop || 0;
    setShowFiles(!showFiles);
    toggle.current?.focus({preventScroll:true});
  }
  function answer(mail:OpenMail) {
    onCompose({mode:'reply',message:mail,contact:mail.contacts.length === 1 ? mail.contacts[0] : undefined});
  }
  function content(id:string) {
    const detail = details[id];
    if (!detail) return <p className="mb-note" role="status">{showFiles ? 'Bijlagen ophalen…' : 'Mail openen…'}</p>;
    if ('error' in detail) return <>
      <p className="mb-error" role="alert">{detail.error}</p>
      <button type="button" className="mb-button" onClick={() => setDetails(current => {
        const next = {...current};
        delete next[id];
        return next;
      })}>Opnieuw proberen</button>
    </>;
    return <>
      {!showFiles && <MailText text={detail.text}/>}
      {detail.files.length > 0 ? <Files message={detail}/> : showFiles && <p className="mb-note">Geen bijlagen gevonden.</p>}
      {!showFiles && id !== last.id &&
        <button type="button" className="mb-answer-one" onClick={() => answer(detail)}>
          <MailIcon name="reply" size={16}/>Hierop antwoorden
        </button>}
    </>;
  }
  return <>
    <div className="mb-actionbar mb-thread-bar">
      {limited && <span className="mb-partial" role="status">Mogelijk ontbreken er mails</span>}
      {jumpToNew && !showFiles ?
        <button type="button" className="mb-thread-new" onClick={goToNew}>Nieuw bericht<MailIcon name="down" size={14}/></button> :
        <span>{items.length === 1 ? '1 mail' : items.length+' mails'}</span>}
      {!!files.length && <button type="button" ref={toggle} aria-pressed={showFiles} className="mb-button" onClick={switchView}>
        <MailIcon name="file" size={16}/>Bijlagen
      </button>}
    </div>
    <div className="mb-letter mb-conversation" tabIndex={0} role="region" aria-label="Gesprek" ref={panel}>
      <div hidden={showFiles}>
        <h2 dir="auto">{items[0]?.subject || '(Geen onderwerp)'}</h2>
        {items.length === 1 && <p className="mb-note">Geen andere mails in dit gesprek gevonden.</p>}
        {items.map(mail => {
          const {id} = mail;
          const outgoing = isOutgoingMail(mail,ownAddress);
          const open = expanded.has(id);
          const detail = details[id];
          const read = id === message.id ? message.read : detail && 'read' in detail ? detail.read : mail.read;
          const person = outgoing ? 'Jij' : mail.fromName || mail.from || 'Onbekende afzender';
          const address = outgoing ? mail.to.join(', ') : mail.from;
          return <div key={id} className="mb-thread-mail" data-sent={outgoing}>
            <button type="button" ref={id === last.id ? latest : undefined} aria-expanded={open}
              className="mb-conversation-row" onClick={() => {
                const next = new Set(expanded);
                if (open) next.delete(id);
                else next.add(id);
                setExpanded(next);
              }}>
              {outgoing ? <span className="mb-thread-sent"><MailIcon name="sent" size={17}/></span> :
                <MailInitials name={mail.fromName} address={mail.from}/>}
              <span className="mb-thread-from">
                <strong><bdi>{person}</bdi></strong>
                {!read && <span className="mb-thread-unread">Ongelezen</span>}
                {address && address !== person && <small>{outgoing ? 'Aan ' : ''}<bdi>{address}</bdi></small>}
              </span>
              <time dateTime={mail.date}>{mail.attachments && <MailIcon name="file" size={15}/>}{date.format(new Date(mail.date))}</time>
              <MailIcon name={open ? 'down' : 'right'} size={16}/>
            </button>
            {open && <div className="mb-thread-body" data-mail={id}>
              {mail.subject && mail.subject !== items[0].subject && !/^re:/i.test(mail.subject) && <strong dir="auto">{mail.subject}</strong>}
              {!outgoing && mail.replyTo && mail.replyTo.toLowerCase() !== mail.from.toLowerCase() &&
                <p className="mb-note">Antwoord naar <strong><bdi>{mail.replyTo}</bdi></strong></p>}
              {content(id)}
            </div>}
          </div>;
        })}
      </div>
      {showFiles && <div>
        <h2>Bijlagen uit dit gesprek</h2>
        {recent.map(mail => <div key={mail.id} className="mb-thread-files">
          <strong><bdi>{isOutgoingMail(mail,ownAddress) ? 'Jij' : mail.fromName || mail.from}</bdi></strong>
          <time dateTime={mail.date}>{date.format(new Date(mail.date))}</time>
          {content(mail.id)}
        </div>)}
        {limit < files.length && <button type="button" className="mb-button" onClick={() => setLimit(limit + batch)}>Meer bijlagen</button>}
      </div>}
    </div>
    <footer className="mb-reply mb-thread-reply">
      {error && !showFiles ? <>
        <span role="alert">Gesprek niet bijgewerkt. {error}</span>
        <button type="button" className="mb-button" onClick={retry}>Opnieuw proberen</button>
      </> : showFiles ? <button type="button" className="mb-button" onClick={switchView}><MailIcon name="left"/>Terug naar gesprek</button> :
        <>
          <button type="button" className="mb-button mb-primary" disabled={refreshing || !replyTo || !lastDetail || 'error' in lastDetail}
            onClick={() => lastDetail && !('error' in lastDetail) && answer(lastDetail)}>
            <MailIcon name="reply"/>Beantwoorden
          </button>
          {replyTo && <span>Aan <bdi>{replyTo}</bdi></span>}
        </>}
    </footer>
  </>;
}

export default function Conversation({refresh,...props}:Props & {refresh:number}) {
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{refresh:number; retry:number; result?:ConversationResult; error?:string}>();
  const {id} = props.message;
  const refreshing = response?.refresh !== refresh || response.retry !== retry;
  const error = refreshing ? undefined : response?.error;
  useEffect(() => {
    const controller = new AbortController();
    mailApi<ConversationResult>({action:'conversation',id}, controller.signal).then(result => {
      if (!controller.signal.aborted) setResponse({refresh,retry,result});
    }).catch(reason => {
      if (!controller.signal.aborted) setResponse(current => ({refresh,retry,result:current?.result,error:failure(reason)}));
    });
    return () => controller.abort();
  }, [id, retry, refresh]);

  if (response?.result) return <Thread {...props} {...response.result} refreshing={refreshing} error={error}
    retry={() => setRetry(n => n+1)}/>;
  return <div className="mb-state">
    {error ? <>
      <p role="alert" className="mb-error">{error}</p>
      <button type="button" className="mb-button" onClick={() => setRetry(n => n+1)}>Opnieuw proberen</button>
    </> : <p role="status">Gesprek ophalen…</p>}
  </div>;
}
