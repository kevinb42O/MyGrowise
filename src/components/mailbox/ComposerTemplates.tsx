import { useRef, useState } from 'react';
import { mailApi, type Template } from '../../lib/mailbox/types';
import { htmlLimit, subjectLimit, templateHtml, variables } from './ComposerContent';
import ComposerEditor from './ComposerEditor';

const emptyTemplate = {id: '', name: '', subject: '', html: ''};

export default function ComposerTemplates({ templates, onDone, onBack, onDirty, onBusy, dirty }: {
  templates: Template[];
  onDone: (next: Template[], notice: string) => void; onBack: () => void;
  onDirty: (dirty: boolean) => void; onBusy: (busy: boolean) => void; dirty: boolean;
}) {
  const [template, setTemplate] = useState(emptyTemplate);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  function change(patch: Partial<Template>, edited = true) {
    setTemplate(current => ({...current, ...patch}));
    if (edited) { onDirty(true); setError(''); }
  }

  async function submit(remove = false) {
    if (saving.current) return;
    if (remove) {
      if (!window.confirm('Wil je dit sjabloon verwijderen?')) return;
    } else {
      if (!template.name.trim() || !template.subject.trim() || !text.trim()) {
        return setError('Vul de naam, het onderwerp en de sjabloontekst in.');
      }
      if (template.html.length > htmlLimit) return setError('Kort je tekst in of vereenvoudig de opmaak.');
      const found = (template.subject + ' ' + text).match(/\{\{[^{}]*\}\}/g) || [];
      if (found.some(token => !variables.some(key => token === '{{' + key + '}}'))) {
        return setError('Gebruik de veldnamen onder ‘Veld invoegen’.');
      }
    }
    saving.current = true;
    setBusy(true); onBusy(true); setError('');
    try {
      const result = await mailApi<Template[]>(remove ? {action: 'deleteTemplate', id: template.id} : {
        action: 'template', id: template.id || undefined, name: template.name.trim(), subject: template.subject.trim(), html: templateHtml(template.html),
      });
      onDone(result, remove ? 'Sjabloon verwijderd.' : 'Sjabloon bewaard. Kies het bij ‘Sjabloon’ om het te gebruiken.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Bewerken lukt nu niet. Probeer het later opnieuw.');
    } finally { saving.current = false; setBusy(false); onBusy(false); }
  }

  return <>
    <div className="compose-scroll">
      <label className="compose-row">
        Sjabloon
        <select value={template.id} disabled={busy} onChange={event => {
          if (dirty && !window.confirm('Wil je je wijzigingen aan dit sjabloon weggooien?')) return;
          setError(''); setText(''); onDirty(false);
          setTemplate(templates.find(item => item.id === event.target.value) || emptyTemplate);
        }}>
          <option value="">Nieuw sjabloon</option>
          {templates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="compose-row">Naam
        <input disabled={busy} maxLength={80} autoComplete="off" placeholder="Bijvoorbeeld routebeschrijving"
          value={template.name} onChange={event => change({name:event.target.value})}/>
      </label>
      <label className="compose-row">Onderwerp
        <input disabled={busy} maxLength={subjectLimit} autoComplete="off" value={template.subject}
          placeholder="Onderwerp van de mail" onChange={event => change({subject:event.target.value})}/>
      </label>
      <p className="compose-hint">Laat cliëntgegevens weg. Gebruik de velden hieronder om gegevens in te vullen zodra je een cliënt kiest en het sjabloon toepast.</p>
      <ComposerEditor key={template.id} template initial={template.html} disabled={busy}
        onChange={(html, next, edited) => { setText(next); change({html}, edited); }}/>
    </div>
    {error && <p className="compose-error" role="alert">{error}</p>}
    <footer>
      {template.id && <button type="button" className="compose-delete" disabled={busy} onClick={() => submit(true)}>Verwijderen</button>}
      <button type="button" className="admin-button" disabled={busy} onClick={onBack}>Terug</button>
      <button type="button" className="admin-button admin-button--primary" disabled={busy} onClick={() => submit()}>
        {busy ? 'Even geduld…' : 'Sjabloon bewaren'}</button>
    </footer>
  </>;
}
