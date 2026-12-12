import { useEffect, useRef, type ReactNode } from 'react';
import AgendaDialog from './AgendaDialog';

type Props = { title: string; onDismiss: () => void; busy: boolean; dirty: boolean; children: ReactNode };
export default function AgendaPanel({ planning, folded, setFolded, ...props }: Props & {
  planning: boolean; folded: boolean; setFolded: (next: boolean) => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!planning) return;
    const trigger = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => { if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true }); };
  }, [planning]);
  if (!planning) return <AgendaDialog {...props}/>;
  const dismiss = () => {
    if (!props.busy && (!props.dirty || window.confirm('Je wijzigingen zijn nog niet opgeslagen. Wil je ze verwerpen?'))) props.onDismiss();
  };
  return <aside ref={panel} tabIndex={-1} role="dialog" aria-labelledby="planner-title"
    className={'agenda-panel unified-agenda__editor' + (folded ? ' is-folded' : '')}
    onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) dismiss(); }}>
    <header>
      <h2 id="planner-title">{props.title}</h2>
      <button type="button" className="agenda-panel-toggle" aria-expanded={!folded} onClick={() => setFolded(!folded)}>{folded ? 'Verder' : 'Agenda'}</button>
      <button type="button" onClick={dismiss} disabled={props.busy} aria-label="Sluiten">
        <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg>
      </button>
    </header>
    {props.children}
  </aside>;
}
