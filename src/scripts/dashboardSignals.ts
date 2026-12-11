type Signal = 'notifications' | 'attention' | 'updates';
let initial: Promise<Record<Signal, unknown>> | undefined;
const consumed = new Set<Signal>();

// Share only the first snapshot on /admin. Polls and post-mutation reads must be fresh.
export async function readSignal(key: Signal, path: string) {
  const options = { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(15000) } as const;
  if (!/^\/admin\/?$/.test(location.pathname) || consumed.has(key)) return fetch(path, options);
  consumed.add(key);
  initial ??= fetch('/api/admin/dashboard-signals', options).then((response) => {
    if (!response.ok) throw Error('unavailable');
    return response.json();
  });
  const data = (await initial!)[key];
  return data == null ? new Response(null, { status: 503 }) : Response.json(data);
}
