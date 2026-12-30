import { useEffect, useRef, useState } from 'react';
import { downloadFile, type Detail } from '../../lib/mailbox/types';
import { maxMailBytes, maxMailFiles, recordFilesError } from '../../lib/recordMail';
import { ComposeIcon } from './ComposerEditor';

type Props = {
  draft: boolean; source?: Detail; files: File[]; disabled: boolean; preview: boolean;
  onChange: (files: File[], edited: boolean) => void; onLock: (blocked: boolean) => void;
};

export default function ComposerFiles({draft, source, files, disabled, preview, onChange, onLock}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState('');
  const [restored, setRestored] = useState(false);
  const notify = useRef(onChange);
  notify.current = onChange;
  const selected = useRef(files);
  selected.current = files;

  useEffect(() => {
    if (error) alert.current?.scrollIntoView({block:'nearest'});
  }, [error]);

  useEffect(() => {
    if (!source?.files.length || (!draft && !retry)) return;
    let active = true;
    async function restore(message: Detail) {
      setLoading(true); onLock(true); setError('');
      try {
        if (message.files.length > maxMailFiles || message.files.reduce((sum, item) => sum + item.size, 0) > maxMailBytes) {
          throw new Error();
        }
        const original = await Promise.all(message.files.map(file => downloadFile(message.id, file.index)));
        if (!active) return;
        const next = draft ? original : [...selected.current, ...original];
        const problem = recordFilesError(next);
        if (problem) {
          setError(draft ? problem + ' Bewerk het concept in Webnode.' : 'Originele bijlagen niet toegevoegd. ' + problem);
          return;
        }
        notify.current(next, !draft);
        setRestored(true); onLock(false);
      } catch {
        if (!active) return;
        setError(draft
          ? 'Niet alle bijlagen konden worden overgenomen. Probeer opnieuw of bewerk het concept in Webnode.'
          : 'De originele bijlagen konden niet worden toegevoegd. Voeg ze handmatig toe als je ze wilt meesturen.');
      } finally { if (active) setLoading(false); }
    }
    void restore(source);
    return () => { active = false; };
  }, [source, draft, retry, onLock]);

  const needsOriginal = draft && !restored && !!source?.files.length;
  const locked = loading || needsOriginal;
  const total = files.reduce((sum, file) => sum + file.size, 0);

  if (preview && !files.length) return null;
  return <section className="compose-files" aria-label="Bijlagen">
    {source && source.files.length > 0 && !draft && !restored && !preview &&
      <div className="compose-forward">
        <p>Originele bijlagen worden alleen meegestuurd als je ze toevoegt.</p>
        <button type="button" className="admin-button" disabled={disabled || loading} onClick={() => setRetry(count => count + 1)}>
          Originele bijlagen toevoegen ({source.files.length})
        </button>
      </div>}
    {loading && <p role="status">Bijlagen ophalen…</p>}
    {!!files.length && <ul>
      {files.map((file, i) => <li key={i}>
        <ComposeIcon name="attach"/><bdi>{file.name}</bdi>
        <span>{Math.ceil(file.size / 1000).toLocaleString('nl-BE')} kB</span>
        {!preview && <button type="button" aria-label={file.name + ' verwijderen'} disabled={disabled || locked}
          onClick={() => onChange(files.filter((_, n) => n !== i), true)}>
          <ComposeIcon name="close"/>
        </button>}
      </li>)}
    </ul>}
    {!preview && !locked && <div className="compose-picker">
      <input type="file" multiple ref={input} hidden accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
        disabled={disabled} onChange={event => {
          if (!event.currentTarget.files?.length) return;
          const next = [...files, ...Array.from(event.currentTarget.files)];
          event.currentTarget.value = '';
          const problem = recordFilesError(next);
          setError(problem); onLock(!!problem);
          if (!problem) onChange(next, true);
        }}/>
      <button type="button" className="admin-button" disabled={disabled || files.length >= maxMailFiles}
        onClick={() => input.current?.click()}><ComposeIcon name="attach"/>Bijlage toevoegen</button>
      <span>{files.length ? Math.ceil(total / 1000).toLocaleString('nl-BE') + ' kB van 3 MB' : 'Tot 3 pdf’s, JPG’s of PNG’s, samen max. 3 MB.'}</span>
    </div>}
    {error && !preview && <div ref={alert} className="compose-picker">
      <p role="alert">{error}</p>
      {needsOriginal ? <button type="button" className="admin-button" onClick={() => setRetry(count => count + 1)}>Opnieuw ophalen</button> :
        <button type="button" className="admin-button" disabled={disabled} onClick={() => {setError(''); onLock(false);}}>
          {files.length ? 'Huidige bijlagen behouden' : 'Verder zonder bijlage'}
        </button>}
    </div>}
  </section>;
}
