import type { AttentionItem, AttentionSummary } from '../lib/adminAttention';

const priority = ['integrations', 'mail:configuration', 'mail', 'disputes', 'bookings', 'privacy',
  'support', 'reviews', 'payments', 'assessmentsReceived', 'assessmentsPending', 'messages', 'tasks', 'costs', 'products', 'content'];

export function workdayQueue(items: AttentionItem[]) {
  const groups = new Map<string, AttentionItem>();
  for (const item of items) {
    if (!item.count || !item.href.startsWith('/admin/')) continue;
    const key = item.key.startsWith('mail:') && item.key !== 'mail:configuration' ? 'mail' : item.key;
    // The inbox and bell already surface receipts. Count the conversations here.
    if (!priority.includes(key)) continue;
    groups.set(key, { ...item, key, count: item.count + (groups.get(key)?.count || 0) });
  }
  return priority.flatMap(key => groups.get(key) || []);
}

export function updateWorkday(summary: AttentionSummary | null) {
  const list = document.querySelector<HTMLElement>('[data-workday-list]');
  const status = document.querySelector<HTMLElement>('[data-workday-status]');
  if (!list || !status) return;
  if (!summary) {
    list.querySelector('.dashboard-home__calm')?.remove();
    delete list.dataset.signature;
    status.textContent = 'Controle mislukt. We proberen het zo opnieuw.';
    return;
  }
  const items = workdayQueue(summary.items);
  const time = new Intl.DateTimeFormat('nl-BE', { timeZone: 'Europe/Brussels', timeStyle: 'short' });
  status.textContent = summary.unavailable.length ? 'Niet alle taken konden worden gecontroleerd.'
    : 'Gecontroleerd om ' + time.format(new Date(summary.checkedAt));
  for (const [key, selector] of [['bookings', '[data-slot=pending] strong'], ['tasks', 'strong[data-slot=tasks]']]) {
    const node = document.querySelector(selector);
    const item = summary.items.find(item => item.key === key);
    if (node && item) node.textContent = item.count.toLocaleString('nl-BE');
  }
  const signature = JSON.stringify([items, summary.unavailable]);
  if (list.dataset.signature === signature) return;
  list.dataset.signature = signature;
  const focused = document.activeElement;
  const restore = focused instanceof HTMLAnchorElement && list.contains(focused) ? focused.href : '';
  const rows = items.map(item => {
    const link = document.createElement('a');
    link.href = item.href;
    if (['integrations', 'mail', 'mail:configuration', 'disputes'].includes(item.key)) link.className = 'needs-action';
    const count = document.createElement('strong');
    count.textContent = String(item.count);
    const arrow = document.createElement('span');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '→';
    link.append(count, item.label, arrow);
    return link;
  });
  list.replaceChildren(...rows);
  if (restore) rows.find(row => row.href === restore)?.focus({ preventScroll: true });
  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'dashboard-home__calm';
    empty.textContent = summary.unavailable.length ? 'Een deel van het overzicht ontbreekt.' : 'Geen open taken.';
    list.append(empty);
  }
}
