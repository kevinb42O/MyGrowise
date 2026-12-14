import { useEffect, useRef, useState, type FormEvent } from 'react';
import { consentText, consentVersion, parseReview, type Review, type ReviewErrors, type ReviewPage } from '../../lib/reviews';
import './homeReviews.css';

const scores = [1, 2, 3, 4, 5];
function Star({ fill = 0 }: { fill?: number }) {
  const shape = 'M12 2.4 15 8.6 21.9 9.5 16.9 14.3 18.1 21.2 12 17.9 5.9 21.2 7.1 14.3 2.1 9.5 9 8.6Z';
  return <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" strokeLinejoin="round">
    <path d={shape} stroke="currentColor" strokeWidth="1.5" fill="none"/>
    <path d={shape} fill="currentColor" style={{ clipPath: `inset(0 ${100 - fill * 100}% 0 0)` }}/>
  </svg>;
}

function Stars({ value }: { value: number }) {
  return <span className="rv-stars" aria-hidden="true">{scores.map(n =>
    <Star key={n} fill={Math.min(1, Math.max(0, value - n + 1))}/>
  )}</span>;
}

function Entry({ name, rating, body, id }: Review) {
  return <article tabIndex={id ? -1 : undefined} className="rv-entry" id={id ? 'review-' + id : undefined}>
    <div className="rv-byline"><strong>{name}</strong>
      <span className="rv-score"><Stars value={rating}/>{rating}/5</span>
    </div>
    <p>{body}</p>
    {id && <a className="rv-report" href={'mailto:info@mygrowise.be?subject=Review%20melden%20' + id}
      aria-label={'Review van ' + name + ' melden'}>Review melden</a>}
  </article>;
}

function ReviewForm({ onSent }: { onSent: () => void }) {
  const [rating, setRating] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<ReviewErrors>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [link, setLink] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const token = useRef('');
  const receipt = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (link) receipt.current?.focus(); }, [link]);

  function showErrors(form: HTMLFormElement, issues: ReviewErrors) {
    setErrors(issues);
    requestAnimationFrame(() => {
      const field = form.querySelector<HTMLElement>('[name="' + Object.keys(issues)[0] + '"]');
      field?.focus({ preventScroll: true });
      field?.scrollIntoView({ block: 'center' });
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const { errors: issues } = parseReview(data);
    setFailure('');
    if (Object.keys(issues).length) return showErrors(form, issues);
    setBusy(true);
    try {
      // Retain the same random capability for a retry, only in page memory.
      if (!token.current) token.current = Array.from(crypto.getRandomValues(new Uint8Array(32)),
        byte => byte.toString(16).padStart(2, '0')).join('');
      data.set('token', token.current);
      const response = await fetch('/api/reviews', { method: 'POST', body: data });
      if (response.status === 422) return showErrors(form, (await response.json()).errors);
      if (response.status === 429) return setFailure('Er zijn te veel reviews verstuurd. Probeer het over een uur opnieuw.');
      if (response.status === 409) setFailure('Je eerdere versie is al ontvangen. Bewaar de verwijderlink voor die versie.');
      else if (!response.ok) throw new Error();
      setLink(location.origin + '/reviews/intrekken#' + token.current);
      onSent();
      setName('');
      setBody('');
    } catch {
      setFailure('Versturen lukte niet. Je tekst staat er nog. Probeer opnieuw.');
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyMessage('Link gekopieerd.');
    } catch {
      input.current?.select();
      setCopyMessage('Kopieer de geselecteerde link en bewaar hem voor jezelf.');
    }
  }

  if (link) return <div ref={receipt} tabIndex={-1} className="rv-receipt" role="status">
    <h3>Bedankt voor je review.</h3>
    <p>{failure || 'We kijken je tekst na voor die online komt.'}</p>
    <label htmlFor="rv-link">Je persoonlijke verwijderlink</label>
    <p>Bewaar deze link voor jezelf. Daarmee kun je de review op elk moment intrekken, ook vóór publicatie.</p>
    <input id="rv-link" ref={input} value={link} readOnly onFocus={e => e.currentTarget.select()}/>
    <div className="rv-actions"><button type="button" className="button rv-primary" onClick={copy}>Link kopiëren</button>
      <a href={link}>Review intrekken</a></div>
    <span aria-live="polite">{copyMessage}</span>
  </div>;

  const previewReady = name.trim() && body.trim();
  return <form className="rv-form" method="post" action="/api/reviews" noValidate onSubmit={submit}
    aria-label="Schrijf een review" aria-busy={busy} autoComplete="off">
    <input name="website" type="text" tabIndex={-1} autoComplete="off" hidden/>
    <fieldset disabled={busy} aria-describedby="rv-choice rv-rating-error">
      <legend>Hoeveel sterren geef je MyGrowise?</legend>
      <div className="rv-options" onPointerLeave={() => setHover(null)} onKeyDown={() => setHover(null)}>
        {[...scores, 0].map(n => <label key={n} className={n === 0 ? 'rv-zero' : ''}
          onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(n); }}>
          <input type="radio" name="rating" value={n} checked={rating === n} required
            aria-label={n + (n === 1 ? ' ster' : ' sterren')} aria-invalid={!!errors.rating}
            onChange={() => { setRating(n); setErrors({ ...errors, rating: undefined }); }}/>
          {n ? <Star fill={(hover ?? rating ?? 0) >= n ? 1 : 0}/> : <span>0 sterren</span>}
        </label>)}
      </div>
      <span id="rv-choice" className="rv-hint" aria-live="polite">{rating === null ? 'Kies een score van 0 tot 5.' : rating + ' van 5 sterren'}</span>
      <span id="rv-rating-error" className="rv-error">{errors.rating}</span>
    </fieldset>
    <div>
      <label htmlFor="rv-name">Hoe wil je hier verschijnen?</label>
      <span className="rv-hint" id="rv-name-hint">Een schuilnaam, voornaam of initiaal is prima.</span>
      <input id="rv-name" name="name" type="text" required maxLength={30} readOnly={busy} value={name}
        aria-describedby="rv-name-hint rv-name-error" aria-invalid={!!errors.name}
        onChange={e => { setName(e.target.value); setErrors({ ...errors, name: undefined }); }}/>
      <span id="rv-name-error" className="rv-error">{errors.name}</span>
    </div>
    <div>
      <label htmlFor="rv-body">Wat ging goed of kon beter?</label>
      <span className="rv-hint" id="rv-body-hint">Denk aan de website, de uitleg of hoe de begeleiding georganiseerd is. Laat namen, gezondheidsgegevens, behandelverhalen en tarieven weg.</span>
      <textarea id="rv-body" name="body" rows={4} required maxLength={500} readOnly={busy} value={body}
        aria-describedby="rv-body-hint rv-body-error rv-count" aria-invalid={!!errors.body}
        onChange={e => { setBody(e.target.value); setErrors({ ...errors, body: undefined }); }}/>
      <span id="rv-count" className="rv-hint">{body.length}/500</span>
      <span id="rv-body-error" className="rv-error">{errors.body}</span>
    </div>
    {previewReady && rating !== null && <div className="rv-preview"><strong>Zo verschijnt je review</strong>
      <Entry name={name.trim()} body={body.trim()} rating={rating} id=""/></div>}
    <div>
      <label className="rv-consent"><input type="checkbox" name="consent" value={consentVersion} required disabled={busy}
        aria-describedby="rv-withdraw-hint rv-consent-error" aria-invalid={!!errors.consent}
        onChange={() => setErrors({ ...errors, consent: undefined })}/>{consentText}</label>
      <span id="rv-consent-error" className="rv-error">{errors.consent}</span>
      <span className="rv-hint rv-withdraw-hint" id="rv-withdraw-hint">Delen is vrijwillig. Je kunt je toestemming altijd intrekken via de verwijderlink die je na verzending krijgt. Dit heeft geen invloed op je begeleiding.</span>
      <a className="rv-privacy" href="/privacy#reviews" target="_blank" rel="noopener">Over controle en privacy</a>
    </div>
    {failure && <div className="rv-error" role="alert">{failure}</div>}
    <button className="button rv-primary" type="submit" disabled={busy}>{busy ? 'Bezig met versturen…' : 'Review versturen'}</button>
  </form>;
}

export default function HomeReviews({ initial }: { initial: ReviewPage | null }) {
  const [page, setPage] = useState(initial);
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const empty = page?.total === 0;

  async function load() {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const offset = page?.items.length || 0;
      const response = await fetch('/api/reviews?offset=' + offset);
      if (!response.ok) throw new Error();
      const next: ReviewPage = await response.json();
      if (page && (page.total !== next.total || next.items.some(item => page.items.some(old => old.id === item.id)))) {
        const first = await fetch('/api/reviews');
        if (!first.ok) throw new Error();
        setPage(await first.json());
      } else {
        setPage({ ...next, items: [...(page?.items || []), ...next.items] });
      }
      requestAnimationFrame(() => list.current?.querySelectorAll('article')[offset]?.focus());
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    const refresh = (event: PageTransitionEvent) => {
      if (event.persisted) fetch('/api/reviews').then(r => r.ok ? r.json() : null).then(setPage).catch(() => setPage(null));
    };
    window.addEventListener('pageshow', refresh);
    return () => window.removeEventListener('pageshow', refresh);
  }, []);

  function toggleForm() {
    setOpen(!open);
    requestAnimationFrame(() => {
      const target = open ? toggle.current : panel.current;
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: open ? 'nearest' : 'start' });
    });
  }

  return <section className={'section home-reviews' + (empty && !open ? ' rv-empty' : '')}
    id="ervaringen" aria-labelledby="rv-title" data-no-motion="">
    <div className="rv-intro">
      <h2 id="rv-title">{empty ? <>Hoe was jouw ervaring<br/> met <em>MyGrowise?</em></> : <>Ervaringen met<br/> <em>MyGrowise.</em></>}</h2>
      {page && page.average !== null && <div className="rv-summary">
        <Stars value={page.average}/><strong>{page.average.toFixed(1).replace('.', ',')} / 5</strong>
        <span>{page.total} {page.total === 1 ? 'review' : 'reviews'}</span>
      </div>}
      <noscript>Schakel JavaScript in om een review te schrijven.</noscript>
      <button ref={toggle} type="button" className="button rv-primary" aria-expanded={open} aria-controls="rv-panel" onClick={toggleForm}>
        {sent ? (open ? 'Bevestiging sluiten' : 'Mijn verwijderlink') : (open ? 'Formulier sluiten' : 'Schrijf een review')}
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <path d={open ? 'M6 6 18 18 M6 18 18 6' : 'M12 21 3.9 13A5.9 5.9 0 0 1 12 4.5 5.9 5.9 0 0 1 20.1 13Z'}/>
        </svg>
      </button>
      {(!empty || open) && <details className="rv-policy"><summary>Hoe controleren we reviews?</summary>
        <p>Iedereen kan een eigen ervaring insturen. We verifiëren identiteit of gebruik niet. We beoordelen positieve en kritische reviews volgens dezelfde regels. We weren onder meer spam, herkenbare gegevens en behandelverhalen.</p>
        <p>De score gaat over het gebruik van MyGrowise en de praktische organisatie van begeleiding. Alle gepubliceerde scores tellen even zwaar mee, ook nul. We ronden het gemiddelde af op één cijfer na de komma.</p>
        <a href="/privacy#reviews" target="_blank" rel="noopener">Lees ons reviewbeleid</a>
      </details>}
    </div>
    <div className="rv-side">
      <div id="rv-panel" hidden={!open} ref={panel} tabIndex={-1} role="region" aria-label="Jouw review">
        <ReviewForm onSent={() => setSent(true)}/>
      </div>
      <div ref={list} hidden={open} className="rv-list">
        {page?.items.map(item => <Entry key={item.id} {...item}/>)}
        {(!page || error) && <p role="status">We konden de ervaringen niet laden. Probeer het straks opnieuw.</p>}
        {(!page || page.items.length < page.total) &&
          <button type="button" className="rv-more" disabled={busy} onClick={load}>
            {busy ? 'Bezig met laden…' : !page || error ? 'Opnieuw proberen' : 'Lees meer ervaringen'}
          </button>}
      </div>
    </div>
  </section>;
}
