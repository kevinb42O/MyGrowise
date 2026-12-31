import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { downloadFile, type Detail } from '../../lib/mailbox/types';
import { attachmentType, maxMailBytes, maxMailFiles, recordFilesError } from '../../lib/recordMail';
import { ComposeIcon } from './ComposerEditor';
import { imageError, separateImageEdit, type ImageActions } from './ComposerImages';

async function checkImages(files: File[]) {
  for (const file of files) {
    if (attachmentType(file) === 'application/pdf') continue;
    const problem = await imageError(file);
    if (problem) return problem;
  }
  return '';
}

type Props = {
  draft: boolean; source?: Detail; files: File[]; disabled: boolean; preview: boolean; images:ImageActions;
  onChange: (files: File[], edited: boolean) => void; onLock: (blocked: boolean) => void;
};

export default function ComposerFiles({draft, source, files, images, disabled, preview, onChange, onLock}: Props) {
  const section = useRef<HTMLElement>(null);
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

  const needsOriginal = draft && !restored && !!source?.files.length;
  const locked = loading || needsOriginal;
  const inline = images.selected();
  const all = [...files,...inline];
  const total = all.reduce((sum, file) => sum + file.size, 0);
  // Undo can restore an image after attachments were added. Recheck the whole
  // message after every edit, including removal and replacement by a template.
  const conflict = locked ? '' : inline.length !== images.active.length
    ? 'Een afbeelding ontbreekt. Verwijder ze uit je bericht en voeg ze opnieuw toe.'
    : recordFilesError(all);

  useLayoutEffect(() => {
    onLock(locked || !!error || !!conflict);
    if (error || conflict) alert.current?.scrollIntoView({block:'nearest'});
  }, [onLock,locked,error,conflict]);

  useEffect(() => {
    if (!source?.files.length || (!draft && !retry)) return;
    let active = true;
    async function restore(message: Detail) {
      setLoading(true); setError('');
      try {
        if (message.files.length > maxMailFiles || message.files.reduce((sum, item) => sum + item.size, 0) > maxMailBytes) {
          throw new Error();
        }
        const original = await Promise.all(message.files.map(file => downloadFile(message.id, file.index)));
        if (!active) return;
        const next = draft ? original : [...selected.current, ...original];
        const problem = recordFilesError(draft ? next : [...next,...images.selected()])
          || await checkImages(original);
        if (!active) return;
        if (problem) {
          setError(draft ? problem + ' Bewerk het concept in Webnode.' : 'Originele bijlagen niet toegevoegd. ' + problem);
          return;
        }
        if (draft) {
          for (const [i,info] of message.files.entries()) {
            if (!info.cid) continue;
            images.register(info.cid,next[i]);
          }
        }
        notify.current(draft ? next.filter((_,i)=>!message.files[i].cid) : next, !draft);
        setRestored(true);
      } catch {
        if (!active) return;
        setError(draft
          ? 'Niet alle bijlagen konden worden overgenomen. Probeer opnieuw of bewerk het concept in Webnode.'
          : 'De originele bijlagen konden niet worden toegevoegd. Voeg ze handmatig toe als je ze wilt meesturen.');
      } finally { if (active) setLoading(false); }
    }
    void restore(source);
    return () => { active = false; };
  }, [source, draft, retry, images]);

  async function attach(added:File[]) {
    if (!added.length || locked || disabled || preview) return;
    const problem = recordFilesError([...all,...added]);
    setError(problem);
    if (problem) return;
    if (added.some(file=>attachmentType(file) !== 'application/pdf')) {
      setLoading(true);
      const invalid = await checkImages(added);
      setLoading(false);
      if (invalid) {setError(invalid); return;}
    }
    onChange([...files,...added],true);
  }

  useEffect(() => {
    if (preview || disabled || locked) return;
    images.add = async (file,editor)=>{
      const problem = recordFilesError([...all,file]);
      if (problem) {setError(problem); return;}
      setLoading(true);
      setError('');
      try {
        const invalid = await imageError(file);
        if (invalid) {setError(invalid); return;}
        if (editor.isDestroyed || !editor.isEditable) return;
        const cid = 'mg-'+crypto.randomUUID()+'@mygrowise.be';
        images.register(cid,file);
        if (!editor.chain().focus().command(separateImageEdit).insertContent([{type:'mailImage',attrs:{cid}},{type:'paragraph'}]).run()) {
          setError('Je afbeelding kon hier niet worden ingevoegd. Kies een andere plaats in de tekst.');
        }
      } catch {
        setError('De afbeelding kon niet worden ingevoegd. Kies een geldige JPG of PNG.');
      } finally {setLoading(false);}
    };
    return ()=>{images.add=undefined;};
  });

  // Capture before the browser or rich text editor can open a dropped file.
  useEffect(() => {
    const dialog = section.current?.closest('dialog');
    if (!dialog) return;
    const clear = ()=>dialog.removeAttribute('data-dragging');
    const handle = (event:DragEvent)=>{
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      if (section.current?.closest('[hidden]')) {clear(); return;}
      if (event.type === 'drop') {
        clear();
        void attach(Array.from(event.dataTransfer.files));
      } else if (!locked && !disabled) {
        dialog.setAttribute('data-dragging','');
        event.dataTransfer.dropEffect = 'copy';
      }
    };
    const leave = (event:DragEvent)=>{
      if (!(event.relatedTarget instanceof Node) || !dialog.contains(event.relatedTarget)) clear();
    };
    dialog.addEventListener('dragover',handle,true);
    dialog.addEventListener('drop',handle,true);
    dialog.addEventListener('dragleave',leave,true);
    return ()=>{
      clear();
      dialog.removeEventListener('dragover',handle,true);
      dialog.removeEventListener('drop',handle,true);
      dialog.removeEventListener('dragleave',leave,true);
    };
  });

  // Keep the drop guard mounted so a file cannot open over the reviewed mail.
  if (preview) return <section ref={section} hidden/>;
  return <section ref={section} className="compose-files" aria-label="Bijlagen">
    {source && source.files.length > 0 && !draft && !restored &&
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
        <button type="button" aria-label={file.name + ' verwijderen'} disabled={disabled || locked}
          onClick={() => onChange(files.filter((_, n) => n !== i), true)}>
          <ComposeIcon name="close"/>
        </button>
      </li>)}
    </ul>}
    {!locked && <div className="compose-picker">
      <input type="file" multiple ref={input} hidden accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
        disabled={disabled} onChange={event => {
          if (!event.currentTarget.files?.length) return;
          void attach(Array.from(event.currentTarget.files));
          event.currentTarget.value = '';
        }}/>
      <button type="button" className="admin-button" disabled={disabled || all.length >= maxMailFiles}
        onClick={() => input.current?.click()}><ComposeIcon name="attach"/>Bijlage toevoegen</button>
      <span>{all.length ? all.length+' van 3 bestanden · '+Math.ceil(total / 1000).toLocaleString('nl-BE') + ' kB van 3 MB' :
        'Tot 3 pdf’s, JPG’s of PNG’s, samen max. 3 MB.'}</span>
    </div>}
    {(error || conflict) && <div ref={alert} className="compose-picker">
      <p role="alert">{error || conflict}</p>
      {needsOriginal ? <button type="button" className="admin-button" onClick={() => setRetry(count => count + 1)}>Opnieuw ophalen</button> :
        error && <button type="button" className="admin-button" disabled={disabled} onClick={() => setError('')}>
          {all.length ? 'Huidige bijlagen behouden' : 'Verder zonder bijlage'}
        </button>}
    </div>}
  </section>;
}
