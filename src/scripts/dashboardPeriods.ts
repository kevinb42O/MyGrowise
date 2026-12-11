export function setupDashboardPeriods() {
  const root = document.querySelector<HTMLElement>('.dashboard-home')!;
  const nav = root.querySelector<HTMLElement>('.dashboard-home__period')!;
  const status = root.querySelector<HTMLElement>('[data-period-status]')!;
  let current: AbortController | undefined;
  async function change(url: URL, push: boolean) {
    current?.abort();
    const controller = (current = new AbortController());
    const period = url.searchParams.get('periode') || 'alles';
    const links = [...nav.querySelectorAll('a')];
    const selected = links.find((link) => new URL(link.href).searchParams.get('periode') === period);
    if (!selected) return location.reload();
    nav.setAttribute('aria-busy', 'true');
    for (const link of links) link.toggleAttribute('data-loading', link === selected);
    status.classList.add('sr-only');
    status.textContent = 'Omzet laden…';
    try {
      const response = await fetch('/admin/omzet' + url.search, {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
        redirect: 'error',
      });
      if (!response.ok) throw Error('unavailable');
      const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
      if (controller.signal.aborted) return;
      const changes = ['amount', 'quantity', 'chart'].map((key) => {
        const target = root.querySelector('[data-slot="' + key + '"]');
        const next = doc.querySelector<HTMLTemplateElement>('template[data-panel="' + key + '"]')?.content
          .firstElementChild;
        if (!target || !next) throw Error('missing panel');
        next.setAttribute('data-slot', key);
        return { target, next };
      });
      for (const { target, next } of changes) target.replaceWith(next);
      for (const link of links) {
        link.classList.toggle('is-active', link === selected);
        if (link === selected) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      }
      if (push) history.pushState(null, '', url);
      status.textContent = 'Omzet bijgewerkt voor ' + selected.textContent;
    } catch {
      if (!controller.signal.aborted) {
        if (!push) return location.reload();
        status.classList.remove('sr-only');
        status.textContent = 'Omzet kon niet worden vernieuwd. Probeer opnieuw.';
      }
    } finally {
      if (!controller.signal.aborted) {
        nav.removeAttribute('aria-busy');
        selected.removeAttribute('data-loading');
      }
    }
  }
  root.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="/admin?periode="]');
    if (!link) return;
    event.preventDefault();
    void change(new URL(link.href), true);
  });
  window.addEventListener('popstate', () => void change(new URL(location.href), false));
}
