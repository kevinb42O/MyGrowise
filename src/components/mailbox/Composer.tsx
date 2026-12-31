import { useEffect, useId, useRef, useState } from 'react';
import { MailValidationError, type ComposeProps } from '../../lib/mailbox/types';
import { paymentAmount, paymentEuros } from '../../lib/paymentRequest';
import { fillTemplate, initialMessage, messageError, standardTemplates, subjectLimit, templateHasAmount, unresolved } from './ComposerContent';
import ComposerEditor, { ComposeIcon } from './ComposerEditor';
import MailIcon from './MailIcon';
import {useComposerImages} from './ComposerImages';
import ComposerFiles from './ComposerFiles';
import ComposerRecipient from './ComposerRecipient';
import ComposerTemplates from './ComposerTemplates';
import useAutoDraft from './useAutoDraft';
import './Composer.css';

const titles = {new:'Nieuwe mail', reply:'Beantwoorden', forward:'Doorsturen', draft:'Concept bewerken'};
const sendDelay = 10;
const unconfirmed = 'De verzending is niet bevestigd. Controleer eerst of de mail is aangekomen. Verstuur hem niet opnieuw.';

// On phones the keyboard may resize only the visual viewport, leaving a 100dvh
// dialog and its footer under the keyboard. Leave pinch zoom to the browser.
function fitToKeyboard(dialog: HTMLDialogElement) {
  const viewport = window.visualViewport;
  if (!viewport) return;
  function resize() {
    if (!viewport) return;
    const open = viewport.scale === 1 && window.innerHeight - viewport.height > 64;
    dialog.toggleAttribute('data-keyboard', open);
    if (!open) return;
    dialog.style.setProperty('--keyboard-top', viewport.offsetTop + 'px');
    dialog.style.setProperty('--keyboard-height', viewport.height + 'px');

    const focused = document.activeElement;
    const scroller = focused?.closest('.compose-scroll');
    if (!(focused instanceof HTMLElement) || !scroller || !dialog.contains(scroller)) return;
    const selection = focused.isContentEditable && window.getSelection();
    const caret = selection && selection.rangeCount && selection.getRangeAt(0).getBoundingClientRect();
    const target = caret && caret.height ? caret : focused.getBoundingClientRect();
    const bounds = scroller.getBoundingClientRect();
    if (target.top < bounds.top || target.height > bounds.height) scroller.scrollTop += target.top - bounds.top - 8;
    else if (target.bottom > bounds.bottom) scroller.scrollTop += target.bottom - bounds.bottom + 8;
  }
  viewport.addEventListener('resize', resize);
  viewport.addEventListener('scroll', resize);
  window.addEventListener('resize', resize);
  resize();
  return () => {
    viewport.removeEventListener('resize', resize);
    viewport.removeEventListener('scroll', resize);
    window.removeEventListener('resize', resize);
  };
}

export default function Composer({ initial, settings, onClose, onDone, onTemplates }: ComposeProps) {
  const { mode, message } = initial;
  const isDraft = mode === 'draft';
  const unavailable = isDraft && (message?.multiRecipient || (message?.to.length || 0) > 1);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const [start] = useState(() => initialMessage(initial, settings.address));
  const [to, setTo] = useState(start.to);
  const [contact, setContact] = useState(initial.contact?.email.toLowerCase() === start.to.toLowerCase() ? initial.contact : undefined);
  const [subject, setSubject] = useState(start.subject);
  const [html, setHtml] = useState(start.html);
  const images = useComposerImages(html);
  const [text, setText] = useState('');
  const [editorKey, setEditorKey] = useState(0);
  const [files, setFiles] = useState<File[]>([]);
  const [filesPending, setFilesPending] = useState(isDraft && !!message?.files.length);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const sizeLabel = fullscreen ? 'Verkleinen' : 'Volledig scherm';
  const [seconds, setSeconds] = useState(0);
  const countdown = useRef<number | undefined>(undefined);
  const undo = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState(false);
  const [sendReady, setSendReady] = useState(false);
  const [manager, setManager] = useState(false);
  const [templateDirty, setTemplateDirty] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const originalId = useId();
  const [showTemplates, setShowTemplates] = useState(mode !== 'reply');
  const templateId = useId();
  const [selected, setSelected] = useState('');
  const [amount, setAmount] = useState('');
  const [personalisedFor, setPersonalisedFor] = useState('');
  const template = [...standardTemplates, ...settings.templates].find(item => item.id === selected);
  const needsAmount = template && templateHasAmount(template);
  const templateMismatch = personalisedFor && personalisedFor !== (contact?.id || to.trim().toLowerCase());
  const draft = useAutoDraft(initial, {to,subject,html,text,files,images,contactId:contact?.id},
    seconds > 0 || busy || uncertain || !!unavailable || filesPending || !!templateMismatch);
  const {dirty,needsConfirmation} = draft;
  const recipientChanged = templateMismatch || draft.recipientChanged;
  const confirmedTo = useRef<string | undefined>(undefined);
  const waiting = seconds > 0;

  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement;
    element?.showModal();
    const stopResizing = element && fitToKeyboard(element);
    return () => {
      window.clearInterval(countdown.current);
      stopResizing?.();
      if (element?.open) element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({preventScroll:true});
    };
  }, []);
  useEffect(() => {
    heading.current?.focus({preventScroll:true});
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [manager, preview]);
  // The review and send buttons can occupy the same spot. A double click on
  // Controleren must never dispatch the message, even on a touch screen.
  useEffect(() => {
    if (!preview) { setSendReady(false); return; }
    const timer = window.setTimeout(() => setSendReady(true), 450);
    return () => window.clearTimeout(timer);
  }, [preview]);
  useEffect(() => {
    if (!dirty && !templateDirty && !busy && !waiting) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, templateDirty, busy, waiting]);
  useEffect(() => {
    if (!waiting) return;
    // A cached page can resume its timers after Back. Never dispatch a
    // previously cancelled mail when the tab is restored.
    window.addEventListener('pagehide',cancelSend);
    if (needsConfirmation) cancelSend();
    return () => window.removeEventListener('pagehide',cancelSend);
  }, [waiting, needsConfirmation]);
  useEffect(() => {
    if (seconds === sendDelay) undo.current?.focus({preventScroll:true});
  }, [seconds]);

  // Keep the reviewed snapshot in the open dialog. No send request exists
  // until the grace period expires. Closing the page cancels the timer.
  function scheduleSend() {
    if (countdown.current !== undefined || !preview || !sendReady || busy || pending.current || uncertain) return;
    const deadline = Date.now() + sendDelay * 1000;
    setError('');
    setSeconds(sendDelay);
    countdown.current = window.setInterval(() => {
      const remaining = Math.ceil((deadline - Date.now()) / 1000);
      if (remaining > 0) return setSeconds(remaining);
      window.clearInterval(countdown.current);
      countdown.current = undefined;
      setSeconds(0);
      void submit(false);
    }, 250);
  }

  function changed() {
    confirmedTo.current = undefined;
    draft.changed(); setError(''); setNotice('');
  }
  function cancelSend() {
    if (countdown.current === undefined) return;
    window.clearInterval(countdown.current);
    countdown.current = undefined;
    setSeconds(0);
    setPreview(false);
    setNotice('Verzending geannuleerd. Je kunt je mail verder aanpassen.');
  }
  function dismiss() {
    if (pending.current || busy) return;
    if (countdown.current !== undefined) return cancelSend();
    if (manager) {
      if (templateDirty && !window.confirm('Wil je je wijzigingen aan dit sjabloon weggooien?')) return;
      setManager(false); setTemplateDirty(false);
      return;
    }
    if (preview && !uncertain) { setPreview(false); setError(''); return; }
    if (uncertain) { onDone(error || unconfirmed); return; }
    if (dirty) {
      if (!draft.invalid && !draft.failure && !filesPending && !recipientChanged) {
        void submit(true);
        return;
      }
      if (draft.saving || !window.confirm('Je laatste wijzigingen zijn niet bewaard. Sluit je de mail zonder die wijzigingen?')) return;
    }
    if (draft.failure) onDone('Controleer in Concepten welke versie is bewaard.');
    else if (draft.saved && dirty) onDone('Je vorige versie staat in Concepten. De laatste wijzigingen zijn niet bewaard.');
    else if (draft.saved) onDone(draft.notice);
    else onClose();
  }

  function applyTemplate() {
    if (!template) return;
    const cents = paymentAmount(amount);
    if (needsAmount && !cents) return setError('Vul een bedrag groter dan nul in, bijvoorbeeld 65,00.');
    if ((text.trim() || subject.trim() || html.includes('<img')) && !window.confirm('Wil je de tekst en het onderwerp vervangen door het sjabloon?')) return;
    const next = fillTemplate(template, contact, settings, cents ? paymentEuros(cents) : undefined);
    changed(); setSubject(next.subject); setHtml(next.html); setEditorKey(key => key + 1);
    setPersonalisedFor(contact?.id || to.trim().toLowerCase());
    setNotice(unresolved.test(next.html + next.subject) ? 'Niet alle gegevens zijn bekend. Vul de velden tussen dubbele accolades zelf aan.' :
      needsAmount ? 'Controleer het bedrag, de rekening en of de betaling nog openstaat.' : 'Sjabloon ingevuld. Kijk de gegevens na.');
    setSelected(''); setAmount('');
    if (mode === 'reply') setShowTemplates(false);
  }

  function check(draft: boolean) {
    if (busy || pending.current || uncertain || unavailable || filesPending) return false;
    const reason = messageError(to.trim(), subject.trim(), html, text, draft, files.length > 0);
    if (reason) { setError(reason); return false; }
    confirmedTo.current = undefined;
    if (recipientChanged) {
      const question = to.trim()
        ? 'Je hebt de ontvanger gewijzigd. Zijn de naam, de afspraak en alle bijlagen bedoeld voor '+(contact ? contact.name+' ('+to.trim()+')' : to.trim())+'?'
        : 'Je hebt de ontvanger verwijderd. Wil je dit concept zonder ontvanger bewaren?';
      if (!window.confirm(question)) return false;
      confirmedTo.current = to.trim();
    }
    setError(''); setNotice('');
    return true;
  }

  async function submit(saveDraft: boolean) {
    if ((saveDraft ? !check(true) : !(preview && sendReady)) || pending.current || uncertain || busy || filesPending || unavailable) return;
    pending.current = true;
    setError(''); setBusy(true);
    try {
      const result = await draft.finish(saveDraft,confirmedTo.current);
      if (result.status === (saveDraft ? 'draft' : 'sent')) {
        onDone(result.notice || (saveDraft ? 'Concept bewaard.' : 'Mail verstuurd.'));
        return;
      }
      if (result.status !== 'failed') {
        setUncertain(true); setError(result.notice || unconfirmed);
      } else {
        setError(result.notice || 'De mail is niet verstuurd. Controleer je gegevens.');
      }
    } catch (reason) {
      if (reason instanceof MailValidationError) {
        setError(reason.message);
      } else if (saveDraft) {
        setError('Bewaren is niet bevestigd. Controleer in Concepten of je bericht is bewaard.');
      } else {
        setError(unconfirmed); setUncertain(true);
      }
    } finally { pending.current = false; setBusy(false); }
  }

  const writing = !unavailable && !manager && !preview;
  return <dialog ref={dialog} className="compose" data-fullscreen={fullscreen} data-writing={writing} data-mode={mode} aria-labelledby={titleId}
    onCancel={event => {event.preventDefault(); dismiss();}}
    onKeyDown={event => {
      // The rich text editor consumes Escape before the dialog's cancel event.
      if (event.key === 'Escape' && !event.nativeEvent.isComposing &&
          event.target instanceof Element && event.target.closest('.compose-writing')) {
        event.preventDefault();
        dismiss();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (!preview && !manager) void submit(true);
      }
    }}>
    <header>
      <div>
        <h2 id={titleId} ref={heading} tabIndex={-1}>
          {manager ? 'Sjablonen beheren' : preview ? 'Controleer je mail' : titles[mode]}
        </h2>
        {!manager && !unavailable && !uncertain && !seconds && <p className="compose-save" role="status">
          {!dirty && draft.saved > 0 && !draft.failure && <MailIcon name="accepted" size={15}/>}
          {draft.saving ? 'Concept bewaren…' : draft.failure ? 'Concept niet bevestigd' :
            dirty ? (draft.invalid || filesPending || recipientChanged ? 'Wijzigingen nog niet bewaard' : 'Concept wordt zo bewaard') :
            draft.saved ? 'Concept automatisch bewaard' : 'Je concept wordt automatisch bewaard'}
        </p>}
      </div>
      <button type="button" className="compose-close compose-resize" title={sizeLabel} aria-label={sizeLabel}
        aria-pressed={fullscreen} onClick={() => setFullscreen(value => !value)}>
        <MailIcon name={fullscreen ? 'shrink' : 'expand'} size={20}/>
      </button>
      <button type="button" className="compose-close" disabled={busy} onClick={dismiss}
        aria-label={manager || (preview && !uncertain) ? 'Terug naar je mail' : 'Sluiten'}><ComposeIcon name="close"/></button>
    </header>
    {unavailable ? <p className="compose-error" role="alert">Dit concept heeft meerdere ontvangers. Bewerk het in Webnode.</p> : <>
      {manager && <ComposerTemplates templates={settings.templates} dirty={templateDirty}
        onDirty={setTemplateDirty} onBusy={setBusy} onBack={dismiss} onDone={(next, hint) => {
          onTemplates(next); setManager(false); setTemplateDirty(false); setSelected('');
          setNotice(hint); setAmount(''); setError('');
        }}/>}
      <div className="compose-scroll" ref={scroll} hidden={manager}>
        <div className="compose-letter">
          {preview ? <div className="compose-addresses">
            <div><span>Aan</span><div>{contact && <strong><bdi>{contact.name}</bdi> </strong>}<bdi>{to.trim()}</bdi></div></div>
            <div><span>Van</span><bdi>{settings.address}</bdi></div>
            {!!files.length && <div>
              <span>{files.length === 1 ? 'Bijlage' : 'Bijlagen'}</span>
              <ul>{files.map((file,i)=><li key={i}>
                <ComposeIcon name="attach"/><bdi>{file.name}</bdi>
                <small>{Math.ceil(file.size / 1000).toLocaleString('nl-BE')} kB</small>
              </li>)}</ul>
            </div>}
            <h3 dir="auto">{subject.trim()}</h3>
          </div> : <>
            <ComposerRecipient compact={mode === 'reply'} to={to} contact={contact} disabled={busy}
              onChange={(address, person) => {
                setTo(address); setContact(person); changed();
                // An address typed before applying a template may now be linked to
                // its contact. Never mix details from two different contacts.
                if (!person || (personalisedFor && personalisedFor !== address.trim().toLowerCase())) return;
                if (personalisedFor) setPersonalisedFor(person.id);
                if ((!unresolved.test(text) && !unresolved.test(subject)) || mode === 'forward') return;
                const next = fillTemplate({id:'', name:'', html, subject}, person, settings);
                if (next.html !== html || next.subject !== subject) {
                  setHtml(next.html); setSubject(next.subject); setEditorKey(key => key + 1);
                  setPersonalisedFor(person.id);
                  setNotice(unresolved.test(next.html + next.subject)
                    ? 'Vul de overige velden tussen dubbele accolades zelf aan.' : 'Gegevens ingevuld. Kijk je bericht na.');
                }
              }}/>
            {recipientChanged && <div className="compose-recheck" role="status">
              <MailIcon name="warning"/>
              <p><strong>Je hebt de ontvanger gewijzigd.</strong> Controleer de naam, de afspraak en je bijlagen. Automatisch bewaren is gepauzeerd.</p>
            </div>}
            <div className="compose-options">
              <label className="compose-row compose-subject">Onderwerp
                <input maxLength={subjectLimit} autoComplete="off" disabled={busy} value={subject}
                  placeholder="Waarover gaat je mail?" onChange={event => {setSubject(event.target.value); changed();}}/>
              </label>
              {mode === 'reply' && message && <div className="compose-helpers">
                <button type="button" aria-expanded={showOriginal} aria-controls={originalId}
                  onClick={() => setShowOriginal(!showOriginal)}>
                  <MailIcon name="history" size={16}/>Oorspronkelijk bericht<MailIcon name="down" size={14}/>
                </button>
                <button type="button" aria-expanded={showTemplates} aria-controls={templateId}
                  disabled={busy} onClick={()=>setShowTemplates(!showTemplates)}>
                  <MailIcon name="drafts" size={16}/>Sjablonen<MailIcon name="down" size={14}/>
                </button>
              </div>}
              {mode === 'reply' && message && <div className="compose-original" id={originalId} hidden={!showOriginal}>
                <p tabIndex={0} dir="auto">{message.text}</p>
              </div>}
              <div className="compose-template" id={templateId} hidden={!showTemplates}>
                <select aria-label="Sjabloon" value={selected} disabled={busy} onChange={event => {
                  setSelected(event.target.value); setAmount(''); setNotice(''); setError('');
                }}>
                  <option value="">Sjabloon kiezen</option>
                  <optgroup label="Standaard">
                    {standardTemplates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </optgroup>
                  {!!settings.templates.length && <optgroup label="Eigen sjablonen">
                    {settings.templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </optgroup>}
                </select>
                {needsAmount && <label>Bedrag in euro
                  <input inputMode="decimal" autoComplete="off" placeholder="0,00" maxLength={12}
                    disabled={busy} value={amount} onChange={event => setAmount(event.target.value)}/>
                </label>}
                {template ? <button className="admin-button" type="button" disabled={busy} onClick={applyTemplate}>Invullen</button> :
                  <button type="button" className="compose-manage" disabled={busy} aria-label="Sjablonen beheren" onClick={() => setManager(true)}>
                    <span>Sjablonen&nbsp;</span>beheren
                  </button>}
              </div>
            </div>
            {notice && <p className="compose-hint" role="status">{notice}</p>}
          </>}
          <ComposerEditor key={editorKey} images={images} initial={html} signature={settings.signature} preview={preview} disabled={busy || manager}
            onChange={(next, plain, edited) => {setHtml(next); setText(plain); if (edited) changed();}}/>
        </div>
        <div className="compose-extras">
          <ComposerFiles images={images} draft={isDraft} source={isDraft || mode === 'forward' ? message : undefined}
            preview={preview} disabled={busy} files={files} onLock={setFilesPending}
            onChange={(next, edited) => {setFiles(next); if(edited) changed();}}/>
          {!preview && <p className="compose-hint">Mail alleen praktische informatie. Deel geen verslagen of medische gegevens via mail.</p>}
        </div>
      </div>
      {!manager && <>
        {(error || draft.failure || draft.warning) && <p className="compose-error" role="alert">{error || draft.failure || draft.warning}</p>}
        <footer data-countdown={seconds > 0}>
          {seconds > 0 ? <>
            <div className="compose-timer">
              <strong role="timer">Verzending over {seconds} {seconds === 1 ? 'seconde' : 'seconden'}</strong>
              <span role="status">Laat dit venster open.</span>
            </div>
            <button type="button" ref={undo} className="admin-button admin-button--primary"
              onClick={event => {if (event.detail < 2) dismiss();}}>
              <MailIcon name="reply"/>Ongedaan maken
            </button>
          </> : uncertain ? <button type="button" className="admin-button" onClick={dismiss}>Sluiten</button> :
            preview ? <>
              <button type="button" className="admin-button" disabled={busy} onClick={dismiss}>Aanpassen</button>
              <button type="button" className="admin-button admin-button--primary" disabled={busy || !sendReady || needsConfirmation} onClick={scheduleSend}>
                <ComposeIcon name="send"/>{busy ? 'Versturen…' : 'Mail versturen'}
              </button>
            </> : <>
              <button type="button" className="admin-button" disabled={busy || filesPending} onClick={() => submit(true)}>
                {busy ? 'Bewaren…' : 'Concept bewaren'}
              </button>
              <button type="button" className="admin-button admin-button--primary" disabled={busy || filesPending || needsConfirmation}
                onClick={() => {
                  if (!check(false)) return;
                  // Avoid a lingering editor selection obscuring the chosen colours.
                  window.getSelection()?.removeAllRanges();
                  setPreview(true);
                }}>Controleren<MailIcon name="right" size={16}/></button>
            </>}
        </footer>
      </>}
    </>}
  </dialog>;
}
