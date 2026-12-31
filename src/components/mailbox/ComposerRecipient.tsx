import { useEffect, useId, useRef, useState } from 'react';
import { mailApi, type Contact } from '../../lib/mailbox/types';

export default function ComposerRecipient({ to, contact, onChange, disabled, compact }: {
  compact:boolean;
  to: string; contact?: Contact; onChange: (address: string, person?: Contact) => void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(-1);
  const [options, setOptions] = useState<Contact[]>([]);
  const [status, setStatus] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const search = to.trim();
  const searching = open && !disabled && !contact && search.length >= 2;

  useEffect(() => {
    setIndex(-1);
    setOptions([]);
    if (!searching) return;
    const controller = new AbortController();
    setStatus('Cliënten zoeken…');
    const timer = window.setTimeout(async () => {
      try {
        const people = await mailApi<Contact[]>({action: 'contacts', search}, controller.signal);
        if (controller.signal.aborted) return;
        const available = people.filter(item => item.email);
        setOptions(available);
        setStatus(available.length || search.includes('@') ? '' : 'Geen cliënt gevonden. Je kan ook een e-mailadres invullen.');
      } catch {
        if (!controller.signal.aborted) setStatus('Zoeken lukt even niet. Je kan een e-mailadres invullen.');
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [search, searching]);

  useEffect(() => {
    if (index >= 0) list.current?.children[index]?.scrollIntoView({block:'nearest'});
  }, [index]);

  function choose(person: Contact) {
    onChange(person.email, person);
    setOpen(false);
    input.current?.focus();
  }

  return <div className="compose-recipient" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <div className="compose-row">
      <label htmlFor={id}>Aan</label>
      <input id={id} ref={input} type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false}
        maxLength={254} placeholder="Naam of e-mailadres" value={to} disabled={disabled}
        role="combobox" aria-autocomplete="list" aria-expanded={searching} aria-controls={searching ? id + '-options' : undefined}
        aria-activedescendant={searching && index >= 0 ? id + '-' + index : undefined}
        onFocus={() => setOpen(true)} onChange={event => {
          setOptions([]); setIndex(-1); setOpen(true); onChange(event.target.value);
        }} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && searching) {
            event.preventDefault(); event.stopPropagation(); setOpen(false);
          } else if (['ArrowDown', 'ArrowUp'].includes(event.key) && !contact) {
            event.preventDefault(); setOpen(true);
            if (options.length) setIndex(i => Math.max(0, Math.min(options.length - 1, i + (event.key === 'ArrowDown' ? 1 : -1))));
          } else if (event.key === 'Enter' && searching) {
            event.preventDefault();
            if (index >= 0 && options[index]) choose(options[index]); else setOpen(false);
          }
        }}/>
    </div>
    {contact && <div className="compose-associated">
      <strong><bdi>{contact.name}</bdi></strong>
      {contact.date && (compact ? <details>
        <summary>Volgende afspraak</summary>
        <span>{contact.date}{contact.time && ' om ' + contact.time}</span>
      </details> : <span>Volgende afspraak op {contact.date}{contact.time && ' om ' + contact.time}</span>)}
    </div>}
    {searching && <div className="compose-results">
      <div id={id + '-options'} ref={list} role="listbox" aria-label="Cliënten">
        {options.map((person, i) => <button key={person.id} type="button" id={id + '-' + i}
          role="option" aria-selected={index === i} onClick={() => choose(person)} onMouseDown={event => event.preventDefault()}>
          <strong>{person.name}</strong> <span>{person.email}</span>
        </button>)}
      </div>
      {status && <p role="status">{status}</p>}
    </div>}
  </div>;
}
