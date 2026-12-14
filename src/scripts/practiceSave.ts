// Keep the current form in the browser until the server confirms the save.
// A normal POST with a redirect remains available without JavaScript.
export function handlePracticeSave(form: HTMLFormElement, alert: HTMLElement) {
  let pending = false;
  const status = document.querySelector<HTMLElement>('[data-save-status]');
  form.addEventListener('input', () => {
    alert.hidden = true;
    if (status) status.hidden = true;
  });
  form.addEventListener('submit', async event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (pending) return;
    const body = new FormData(form);
    pending = true;
    if (status) status.hidden = true;
    form.setAttribute('aria-busy', 'true');
    form.inert = true;
    alert.hidden = true;
    let message = 'We konden het opslaan niet bevestigen. Je invoer staat hier nog. Controleer in een nieuw tabblad of je wijzigingen al zijn opgeslagen.';
    try {
      const response = await fetch(form.action, {
        method: 'POST', body, signal: AbortSignal.timeout(45_000), headers: { Accept: 'application/json' },
      });
      if (response.status === 401 || (response.redirected && new URL(response.url).pathname.endsWith('/login'))) {
        message = 'Je sessie is verlopen. Meld je in een nieuw tabblad opnieuw aan en probeer het hier nog eens.';
      } else if (response.headers.get('content-type')?.includes('application/json')) {
        const result = await response.json();
        if (response.ok && result.saved === true && typeof result.path === 'string') {
          const target = new URL(result.path, location.origin);
          if (target.origin === location.origin) {
            form.dispatchEvent(new Event('form-saved'));
            location.assign(target.href);
            return;
          }
        }
        if (typeof result.error === 'string') message = result.error;
      }
    } catch {
      // A connection failure can occur after the database has committed.
    } finally {
      form.inert = false;
      form.removeAttribute('aria-busy');
      pending = false;
    }
    alert.textContent = message;
    alert.hidden = false;
    alert.focus();
  });
}
