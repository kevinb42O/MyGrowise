import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {folders, mailApi, type Compose, type Contact, type Folder, type Header,
  type ListQuery, type ListResult, type MailboxProps} from '../../lib/mailbox/types';
import Conversation from './Conversation';
import Composer from './Composer';
import MailIcon, {automaticLabel, folderNames} from './MailIcon';
import AutomaticMailList from './AutomaticMailList';
import MailList from './MailList';
import MailReader, {type OpenMail} from './MailReader';
import './mailbox.css';

const start: ListQuery = {folder:'inbox', page:1, filter:'all', search:''};
type Destination = Folder | 'automatic';
const destinations = folders.flatMap<Destination>(folder => folder === 'sent' ? [folder, 'automatic'] : [folder]);
const labels = {...folderNames, automatic:automaticLabel};
const failure = (e: unknown) => e instanceof Error && !(e instanceof TypeError)
  ? e.message : 'De mailbox is even niet bereikbaar. Controleer je verbinding en probeer opnieuw.';
type Notice = {text: string; error?: boolean};

export default function Mailbox({settings, initialContact, initialAutomatic = false}: MailboxProps) {
  const [templates, setTemplates] = useState(settings.templates);
  const [contact, setContact] = useState(initialContact);
  const [automatic, setAutomatic] = useState(initialAutomatic);
  const beforeHistory = useRef<ListQuery>(start);
  const [query, setQuery] = useState<ListQuery>({...start, contact:initialContact?.email});
  const [result, setResult] = useState<ListResult>();
  const [unread, setUnread] = useState<number>();
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [selected, setSelected] = useState<string>();
  const [message, setMessage] = useState<OpenMail>();
  const [openError, setOpenError] = useState('');
  const [retry, setRetry] = useState(0);
  const [changes, setChanges] = useState(0);
  const [notice, setNotice] = useState<Notice | undefined>(() => settings.templatesUnavailable
    ? {text:'Je eigen sjablonen konden niet worden geladen. Je kunt wel mail schrijven en versturen.', error:true}
    : undefined);
  const [compose, setCompose] = useState<Compose>();
  const reader = useRef<HTMLElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const lastRow = useRef<HTMLElement | null>(null);
  const [thread, setThread] = useState(false);
  const [threadRevision, setThreadRevision] = useState(0);
  const revision = useRef(0);
  const [fullReader, setFullReader] = useState(false);
  const fullscreen = !!selected && fullReader;
  const resizeLabel = fullscreen ? 'Verkleinen' : 'Volledig scherm';
  const position = useRef<{content: Element; top: number; enlarged: number} | null>(null);

  const resizeReader = useCallback(() => {
    const area = reader.current?.querySelector<HTMLElement>('.mb-letter');
    const content = area?.querySelector(':scope > :not([hidden])');
    if (!fullscreen && area && content) {
      position.current = {content, top:area.scrollTop, enlarged:0};
    } else if (position.current && (position.current.content !== content || area?.scrollTop !== position.current.enlarged)) {
      // The reader moved on to another message, the files view or a new scroll position.
      position.current = null;
    }
    setFullReader(!fullscreen);
  }, [fullscreen]);

  // On Safari a click in the reader can leave focus on the document body.
  useEffect(() => {
    if (!fullscreen || compose) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) resizeReader();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [fullscreen, compose, resizeReader]);

  useLayoutEffect(() => {
    // The browser can clamp scrollTop to zero when the entire message fits.
    // Restore it on return, but never undo a scroll made in the larger view.
    const saved = position.current;
    const area = reader.current?.querySelector<HTMLElement>('.mb-letter');
    if (saved && area && area.contains(saved.content)) {
      if (fullscreen) saved.enlarged = area.scrollTop;
      else area.scrollTop = saved.top;
    }
    if (!fullscreen) position.current = null;
  }, [fullscreen]);

  const reload = useCallback(() => setRefresh(n => n+1), []);
  const close = useCallback(() => {
    setThread(false);
    setSelected(undefined);
    setMessage(undefined);
    setOpenError('');
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const row = lastRow.current;
      if (row?.isConnected) {
        row.focus({preventScroll:true});
        row.scrollIntoView({block:'nearest'});
      } else root.current?.querySelector<HTMLElement>('.mb-filters button[aria-pressed=true]')?.focus({preventScroll:true});
    });
  }, []);

  function changeQuery(changes: Partial<ListQuery>) {
    setThread(false);
    setSelected(undefined);
    setMessage(undefined);
    setOpenError('');
    setListError('');
    setLoading(true);
    setResult(undefined);
    setQuery(previous => ({...previous, ...changes}));
    setNotice(undefined);
  }
  function navigate(folder: Destination, match?: Contact, restore = false) {
    if (match && !contact) beforeHistory.current = query;
    setContact(match);
    setAutomatic(folder === 'automatic');
    changeQuery(restore ? {...beforeHistory.current, contact:undefined}
      : {...start, folder:folder === 'automatic' ? 'inbox' : folder, contact:match?.email});
    const link = new URL(location.href);
    if (folder === 'automatic') link.searchParams.set('map','automatisch');
    else link.searchParams.delete('map');
    if (match) link.searchParams.set('client', match.id);
    else link.searchParams.delete('client');
    window.history.replaceState(window.history.state, '', link);
  }
  function choose(folder: Destination) {
    if (folder === 'automatic' && automatic) { reload(); return; }
    navigate(folder, folder === 'automatic' ? contact : undefined);
  }
  function back() {
    if (!thread) return close();
    setThread(false);
    requestAnimationFrame(() => reader.current?.querySelector<HTMLButtonElement>('.mb-conversation-toggle')?.focus());
  }
  function open(mail: Header, target: HTMLButtonElement) {
    setFullReader(false);
    setThread(false);
    lastRow.current = target;
    if (selected === mail.id) {
      reader.current?.focus();
      return;
    }
    setMessage(undefined);
    setOpenError('');
    setSelected(mail.id);
    setNotice(undefined);
  }

  // Never apply an older fetch over a newer folder, search or flag change.
  useEffect(() => {
    if (automatic) return;
    const controller = new AbortController();
    const before = revision.current;
    setLoading(true);
    setListError('');
    mailApi<ListResult>({action:'list', ...query}, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (before !== revision.current) { reload(); return; }
      if (!data.items.length && query.page > 1) {
        setQuery({...query, page:query.page-1});
        return;
      }
      setResult(data);
      setUnread(data.unread);
      setMessage(current => {
        const updated = data.items.find(row => row.id === current?.id);
        return current && updated ? {...current, flagged:updated.flagged, followUp:updated.followUp, datesUnavailable:data.datesUnavailable, read:updated.read} : current;
      });
    }).catch(e => {
      if (!controller.signal.aborted) setListError(failure(e));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [automatic, query, refresh, reload]);

  useEffect(() => {
    if (compose || loading || changes) return;
    const update = () => { if (!document.hidden && !root.current?.querySelector('dialog[open]')) reload(); };
    const timer = window.setInterval(update, 90000);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [compose, loading, changes, reload]);

  async function schedule(date:string) {
    if (!message) return false;
    const {id} = message;
    setChanges(n => n+1);
    try {
      await mailApi({action:'schedule',id,date});
      revision.current++;
      setMessage(current => current?.id === id ? {...current,flagged:true,followUp:date,datesUnavailable:false} : current);
      setNotice({text:'Opvolgdatum bewaard. Je vindt deze mail terug onder ‘Opvolgen’.'});
      return true;
    } catch (e) {
      setNotice({text:failure(e),error:true});
      return false;
    } finally { reload(); setChanges(n => n-1); }
  }

  const mark = useCallback(async (mail: Header, flag: 'read'|'flagged') => {
    const value = !mail[flag];
    setChanges(n => n+1);
    try {
      await mailApi({action:'mark', id:mail.id, flag, value});
      revision.current++;
      const patch = flag === 'flagged' && !value ? {flagged:false,followUp:undefined} : {[flag]:value};
      setResult(data => data && ({...data, items:data.items.map(row => row.id === mail.id ? {...row, ...patch} : row)}));
      setMessage(current => current?.id === mail.id ? {...current, ...patch} : current);
      if (flag === 'read' && mail.folder === 'inbox') {
        setUnread(n => n === undefined ? n : Math.max(0, n + (value ? -1 : 1)));
      }
      if (flag === 'read' && mail.folder === 'inbox') window.dispatchEvent(new Event('mailbox:changed'));
      if (flag === 'flagged') setNotice({text:value ? 'Gemarkeerd om op te volgen.' : 'Opvolging gestopt.'});
      // Going back on a phone can precede IMAP's confirmation. Refresh the filter after the write.
      if ((flag === 'read' && query.filter === 'unread') || (flag === 'flagged' && !value)) reload();
      return true;
    } catch (e) {
      setNotice({text:failure(e), error:true});
      return false;
    } finally { setChanges(n => n-1); }
  }, [reload, query.filter]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    reader.current?.focus({preventScroll:true});
    mailApi<OpenMail>({action:'open', id:selected}, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setMessage(data);
      if (!data.read) void mark(data, 'read');
      else if (query.filter === 'unread') reload();
    }).catch(e => {
      if (!controller.signal.aborted) setOpenError(failure(e));
    });
    return () => controller.abort();
  }, [selected, retry, mark, query.filter, reload]);

  async function move(folder: Folder) {
    if (!message) return;
    const {id} = message;
    setChanges(n => n+1);
    try {
      await mailApi({action:'move', id, folder});
      revision.current++;
      setResult(data => data && ({...data, items:data.items.filter(row => row.id !== id)}));
      setSelected(current => current === id ? undefined : current);
      setMessage(current => current?.id === id ? undefined : current);
      setNotice({text:'Verplaatst naar '+folderNames[folder]+'.'});
      window.dispatchEvent(new Event('mailbox:changed'));
      reload();
    } catch (e) {
      setNotice({text:failure(e), error:true});
    } finally { setChanges(n => n-1); }
  }

  const count = unread ? ' ('+unread+')' : '';
  const busy = changes > 0;
  const active = automatic ? 'automatic' : contact ? 'history' : query.folder;
  return <>
    <div className="mbox" ref={root} data-reading={!!selected} data-fullscreen={fullscreen} onKeyDown={event => {
      if (event.key !== 'Escape' || !selected || fullscreen || compose || event.defaultPrevented) return;
      if (!(event.target instanceof HTMLInputElement)) back();
    }}>
      <header className="mb-head">
        <div><h1>Mailbox</h1><span>{settings.address}</span></div>
        <button type="button" className="mb-icon" title="Mail ophalen" aria-label="Mail ophalen"
          disabled={loading || busy} onClick={reload}><MailIcon name="refresh" size={20}/></button>
        <button type="button" className="mb-button mb-primary" onClick={() => setCompose({mode:'new', contact})}>
          <MailIcon name="write"/>Nieuwe mail
        </button>
      </header>
      <nav className="mb-folders" aria-label="Mailmappen">
        {destinations.map(folder => <button type="button" key={folder} aria-current={folder === active ? 'page' : undefined}
          onClick={() => choose(folder)}>
          <MailIcon name={folder}/>{labels[folder]}
          {folder === 'inbox' && !!unread && <strong aria-label={unread+' ongelezen'}>{unread}</strong>}
        </button>)}
      </nav>
      <label className="mb-choose">
        <MailIcon name={active}/>
        <select aria-label="Mailmap" value={active} onChange={event => event.currentTarget.value === 'history'
          ? navigate('inbox',contact) : choose(event.currentTarget.value as Destination)}>
          {contact && <option value="history">Mailgeschiedenis</option>}
          {destinations.map(folder => <option key={folder} value={folder}>{labels[folder]}{folder === 'inbox' && count}</option>)}
        </select>
        <MailIcon name="down"/>
      </label>
      {contact && <div className="mb-history">
        <div><strong>Mailgeschiedenis van <bdi>{contact.name}</bdi></strong>
          <span>{automatic ? 'Automatische mails naar' : 'Postvak IN, Verzonden en Archief voor'} <bdi>{contact.email}</bdi></span></div>
        <div className="mb-client-links">
          <button type="button" onClick={() => navigate(automatic ? 'inbox' : 'automatic',contact)}>
            <MailIcon name={automatic ? 'history' : 'automatic'} size={16}/>{automatic ? 'Eigen mails' : automaticLabel}
          </button>
          <a href={contact.dossierUrl}><MailIcon name="dossier" size={16}/>Dossier</a>
          <a href={contact.agendaUrl}><MailIcon name="appointment" size={16}/>Afspraak plannen</a>
        </div>
        <button type="button" className="mb-icon" aria-label="Mailgeschiedenis sluiten" title="Mailgeschiedenis sluiten"
          onClick={() => automatic ? navigate('automatic') : navigate('inbox',undefined,true)}><MailIcon name="close"/></button>
      </div>}
      {notice && <div className="mb-notice" data-error={!!notice.error}>
        <span role={notice.error ? 'alert' : 'status'}>{notice.text}</span>
        <button type="button" aria-label="Melding sluiten" className="mb-icon" onClick={() => setNotice(undefined)}><MailIcon name="close"/></button>
      </div>}
      <div className="mb-panes" data-open={!!selected}>
        {automatic ? <AutomaticMailList key={contact?.id} contact={contact?.email} refresh={refresh} loading={loading}
          onLoading={setLoading} onRetry={reload}/> :
        <MailList key={contact?.id || query.folder} query={query} selected={selected} result={result} loading={loading}
          ownAddress={settings.address} onAutomatic={() => choose('automatic')}
          busy={busy || !!(selected && !message && !openError)} onQuery={changeQuery} error={listError}
          onRetry={reload} onOpen={open} onFlag={mail => mark(mail, 'flagged')}/>}
        {selected && <article className="mb-reader" aria-label={thread ? 'Gesprek lezen' : 'Mail lezen'} tabIndex={-1} ref={reader}>
          <div className="mb-reader-nav">
            <button type="button" className="mb-button mb-back" aria-label="Terug" onClick={back}>
              <MailIcon name="left"/><span>Terug</span>
            </button>
            <button type="button" className="mb-button mb-resize" title={resizeLabel} aria-label={resizeLabel}
              aria-pressed={fullscreen} onClick={event => {
                event.currentTarget.focus({preventScroll:true});
                resizeReader();
              }}>
              <MailIcon name={fullscreen ? 'shrink' : 'expand'}/><span>{resizeLabel}</span>
            </button>
          </div>
          {message && thread ? <Conversation refresh={refresh} key={message.id+':'+threadRevision} message={message} ownAddress={settings.address}
            onCompose={setCompose} onMark={mark}/> :
            message ? <MailReader key={message.id} message={message} busy={busy} onMark={mark} onMove={move}
            onConversation={() => setThread(true)} onSchedule={schedule}
            onCompose={setCompose} onHistory={match => navigate('inbox', match)}/> :
            openError ? <div className="mb-state"><p className="mb-error" role="alert">{openError}</p>
              <button type="button" className="mb-button" onClick={() => {setOpenError(''); setRetry(n => n+1);}}>Opnieuw proberen</button>
            </div> : <p className="mb-state" role="status">Mail openen…</p>}
        </article>}
      </div>
    </div>
    {compose && <Composer initial={compose} settings={{...settings, templates}} onTemplates={setTemplates}
      onClose={() => setCompose(undefined)} onDone={text => {
        if (compose.mode === 'draft') close();
        if (thread && compose.mode === 'reply') setThreadRevision(n => n+1);
        setCompose(undefined);
        setNotice({text});
        reload();
      }}/>}
  </>;
}
