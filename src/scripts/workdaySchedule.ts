import { brusselsDateTime, toBrusselsLocalInput } from '../lib/brusselsTime';

export function setupWorkday() {
  const root = document.querySelector<HTMLElement>('.workday')!;
  const notice = root.querySelector<HTMLElement>('[data-plan-notice]')!;
  const privacy = root.querySelector<HTMLButtonElement>('[data-privacy]')!;
  const current = () => root.querySelector<HTMLElement>('.workday-plan')!;
  const privacyKey = 'workday-hide-names';
  function mask(hidden: boolean) {
    root.toggleAttribute('data-masked', hidden);
    privacy.setAttribute('aria-pressed', String(hidden));
    privacy.querySelector('span')!.textContent = hidden ? 'Namen tonen' : 'Namen verbergen';
  }
  try { mask(sessionStorage.getItem(privacyKey) === '1'); } catch { /* Optional display preference. */ }
  privacy.addEventListener('click', () => {
    const hidden = !root.hasAttribute('data-masked');
    mask(hidden);
    try { sessionStorage.setItem(privacyKey, hidden ? '1' : '0'); } catch { /* Session only. */ }
  });

  let pending: AbortController | undefined;
  let lastCheck = Date.now();
  async function load(view: string, automatic = false) {
    const panel = current();
    if (!panel || (automatic && (pending || document.hidden || !navigator.onLine))) return;
    pending?.abort();
    const controller = pending = new AbortController();
    panel.setAttribute('aria-busy', 'true');
    notice.textContent = '';
    lastCheck = Date.now();
    try {
      const response = await fetch('/admin/dagplanning?view=' + encodeURIComponent(view), {
        cache: 'no-store', credentials: 'same-origin', redirect: 'manual',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      if (controller.signal.aborted) return;
      if (response.type === 'opaqueredirect' || response.status === 401 || response.status === 403) {
        mask(true);
        return location.reload();
      }
      if (!response.ok) throw Error();
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      const next = doc.querySelector<HTMLElement>('.workday-plan');
      if (controller.signal.aborted) return;
      if (!next || next.dataset.view !== view) throw Error();
      if (next.dataset.actor !== panel.dataset.actor) return location.reload();
      const active = document.activeElement;
      const scroll = panel.querySelector('.workday-schedule')!.scrollTop;
      const focus = active instanceof HTMLElement && panel.contains(active) ? active : null;
      // Support links share a destination which changes when a visit's status changes.
      const visit = focus?.closest<HTMLElement>('[data-visit]')?.dataset.visit;
      const controls = 'a,button';
      const target = focus && [...next.querySelectorAll<HTMLElement>(controls)].find(el =>
        (focus instanceof HTMLAnchorElement && el instanceof HTMLAnchorElement &&
          el.closest<HTMLElement>('[data-visit]')?.dataset.visit === visit && el.className === focus.className &&
          ((visit && focus.classList.contains('visit-person')) || el.getAttribute('href') === focus.getAttribute('href'))) ||
        (focus.dataset.viewChoice && el.dataset.viewChoice === focus.dataset.viewChoice) ||
        (focus.hasAttribute('data-refresh-plan') && el.hasAttribute('data-refresh-plan')));
      panel.replaceWith(next);
      if (view === panel.dataset.view) next.querySelector('.workday-schedule')!.scrollTop = scroll;
      if (focus) (target || next.querySelector<HTMLElement>('[aria-pressed=true]'))?.focus({ preventScroll: true });
    } catch {
      if (!controller.signal.aborted) notice.textContent = 'Vernieuwen lukt even niet. Je planning is mogelijk niet meer actueel. Probeer opnieuw.';
    } finally {
      if (pending === controller) {
        pending = undefined;
        panel.removeAttribute('aria-busy');
      }
    }
  }
  root.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLElement>('[data-view-choice],[data-refresh-plan]');
    if (button) void load(button.dataset.viewChoice || current().dataset.view!);
  });
  const tick = () => {
    if (document.hidden || !current()) return;
    const now = new Date();
    const hour = Number(toBrusselsLocalInput(now).slice(11, 13));
    document.querySelector('[data-greeting]')!.textContent = hour < 12 ? 'Goedemorgen' : hour < 18 ? 'Goedemiddag' : 'Goedenavond';
    document.querySelector('[data-workday-date]')!.textContent =
      brusselsDateTime({ weekday: 'long', month: 'long', day: 'numeric' }).format(now);
    if (Date.now() - lastCheck >= 10000) void load(current().dataset.view!, true);
  };
  window.setInterval(tick, 60000);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('focus', tick);
  window.addEventListener('online', tick);
  window.addEventListener('pageshow', event => { if (event.persisted) tick(); });
}
