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
      if (response.status === 429) return setFailure('Er kwamen net veel reviews binnen. Probeer het over een uur nog eens.');
      if (response.status === 409) setFailure('We hebben je eerste versie al ontvangen. Met deze link kun je die verwijderen.');
      else if (!response.ok) throw new Error();
      setLink(location.origin + '/reviews/intrekken#' + token.current);
      onSent();
      setName('');
      setBody('');
    } catch {
      setFailure('Dat lukte even niet. Je tekst staat er nog. Wil je het opnieuw proberen?');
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
    <h3>We hebben je review ontvangen.</h3>
    <p>{failure || 'We lezen je review na voor die online komt. Wil je hem later weghalen? Bewaar dan deze link voor jezelf.'}</p>
    <label className="sr-only" htmlFor="rv-link">Je persoonlijke verwijderlink</label>
    <input id="rv-link" ref={input} value={link} readOnly onFocus={e => e.currentTarget.select()}/>
    <div className="rv-actions"><button type="button" className="button rv-primary" onClick={copy}>Link kopiëren</button>
      <a href={link}>Review verwijderen</a></div>
    <span aria-live="polite">{copyMessage}</span>
  </div>;

  const previewReady = name.trim() && body.trim();
  return <form className="rv-form" method="post" action="/api/reviews" noValidate onSubmit={submit}
    aria-label="Schrijf een review" aria-busy={busy} autoComplete="off">
    <input name="website" type="text" tabIndex={-1} autoComplete="off" hidden/>
    <fieldset disabled={busy} aria-describedby="rv-choice rv-rating-error">
      <legend>Je beoordeling</legend>
      <div className="rv-options" onPointerLeave={() => setHover(null)} onKeyDown={() => setHover(null)}>
        {[...scores, 0].map(n => <label key={n} className={n === 0 ? 'rv-zero' : ''}
          onPointerEnter={e => { if (e.pointerType === 'mouse') setHover(n); }}>
          <input type="radio" name="rating" value={n} checked={rating === n} required
            aria-label={n + (n === 1 ? ' ster' : ' sterren')} aria-invalid={!!errors.rating}
            onChange={() => { setRating(n); setErrors({ ...errors, rating: undefined }); }}/>
          {n ? <Star fill={(hover ?? rating ?? 0) >= n ? 1 : 0}/> : <span>0 sterren</span>}
        </label>)}
      </div>
      <span id="rv-choice" className="sr-only" aria-live="polite">{rating === null ? '' : rating + ' van 5 sterren'}</span>
      <span id="rv-rating-error" className="rv-error">{errors.rating}</span>
    </fieldset>
    <div>
      <label htmlFor="rv-name">Voornaam of schuilnaam</label>
      <input id="rv-name" name="name" type="text" required maxLength={30} readOnly={busy} value={name}
        aria-describedby="rv-name-error" aria-invalid={!!errors.name}
        onChange={e => { setName(e.target.value); setErrors({ ...errors, name: undefined }); }}/>
      <span id="rv-name-error" className="rv-error">{errors.name}</span>
    </div>
    <div>
      <label htmlFor="rv-body">Je ervaring</label>
      <textarea id="rv-body" name="body" rows={3} required maxLength={500} readOnly={busy} value={body}
        placeholder="Wat is je bijgebleven?" aria-describedby="rv-body-hint rv-body-error rv-count" aria-invalid={!!errors.body}
        onChange={e => { setBody(e.target.value); setErrors({ ...errors, body: undefined }); }}/>
      <div className="rv-caption">
        <span id="rv-body-hint">Hou namen en medische details privé.</span>
        <span id="rv-count">{body.length}/500</span>
      </div>
      <span id="rv-body-error" className="rv-error">{errors.body}</span>
    </div>
    {previewReady && rating !== null && <details className="rv-preview"><summary>Bekijk je review</summary>
      <Entry name={name.trim()} body={body.trim()} rating={rating} id=""/></details>}
    <div>
      <label className="rv-consent"><input type="checkbox" name="consent" value={consentVersion} required disabled={busy}
        aria-describedby="rv-withdraw-hint rv-consent-error" aria-invalid={!!errors.consent}
        onChange={() => setErrors({ ...errors, consent: undefined })}/>{consentText}</label>
      <span id="rv-consent-error" className="rv-error">{errors.consent}</span>
      <p className="rv-withdraw-hint" id="rv-withdraw-hint">Je krijgt een link om je review zelf te verwijderen.{' '}
        <a href="/privacy#reviews" target="_blank" rel="noopener">Meer over privacy</a>
      </p>
    </div>
    {failure && <div className="rv-error" role="alert">{failure}</div>}
    <button className="button rv-primary" type="submit" disabled={busy}>{busy ? 'Versturen…' : 'Verstuur je review'}
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
    </button>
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
      if (open) target?.scrollIntoView({ block: 'nearest' });
      else document.getElementById('ervaringen')?.scrollIntoView({ block: 'start' });
    });
  }

  return <section className={'section home-reviews' + (open ? ' rv-open' : empty ? ' rv-empty' : '')}
    id="ervaringen" aria-labelledby="rv-title" data-no-motion="">
    <div className="rv-intro">
      <h2 id="rv-title">{sent && (open || empty) ? <>Dank je <em>wel!</em></> : open || empty
        ? <>Hoe was het<br/> <em>voor jou?</em></> : <>Ervaringen met<br/> <em>MyGrowise.</em></>}</h2>
      {!sent && (open || empty) && <p className="rv-invite">We horen graag wat je fijn vond aan MyGrowise of wat je nog miste.</p>}
      {!open && page && page.average !== null && <div className="rv-summary">
        <Stars value={page.average}/><strong>{page.average.toFixed(1).replace('.', ',')} / 5</strong>
        <span>{page.total} {page.total === 1 ? 'review' : 'reviews'}</span>
      </div>}
      <noscript>Schakel JavaScript in om een review te schrijven.</noscript>
      <button ref={toggle} type="button" className={open ? 'rv-close' : 'button rv-primary'}
        aria-expanded={open} aria-controls="rv-panel" onClick={toggleForm}>
        {open ? <span className="sr-only">Sluiten</span> : sent ? 'Mijn verwijderlink' : 'Schrijf een review'}
        <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <path d={open ? 'M6 6 18 18 M6 18 18 6' : 'M12 21 3.9 13A5.9 5.9 0 0 1 12 4.5 5.9 5.9 0 0 1 20.1 13Z'}/>
        </svg>
      </button>
      {!open && !empty && <a className="rv-policy" href="/privacy#reviews" target="_blank" rel="noopener">Hoe werken de reviews?</a>}
    </div>
    <div className="rv-side">
      <div id="rv-panel" hidden={!open} ref={panel} tabIndex={-1} role="region" aria-label="Jouw review">
        <ReviewForm onSent={() => setSent(true)}/>
      </div>
      <div ref={list} hidden={open} className="rv-list">
        {page?.items.map(item => <Entry key={item.id} {...item}/>)}
        {(!page || error) && <p role="status">De reviews zijn even niet beschikbaar.</p>}
        {(!page || page.items.length < page.total) &&
          <button type="button" className="rv-more" disabled={busy} onClick={load}>
            {busy ? 'Bezig met laden…' : !page || error ? 'Opnieuw proberen' : 'Lees meer ervaringen'}
          </button>}
      </div>
    </div>
  </section>;
}
