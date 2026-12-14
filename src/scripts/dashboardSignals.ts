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

// The existing attention request already counts pending reviews. The bell and
// moderation page may load before or after it, so replay the latest snapshot.
type ReviewSignal = { count: number | null; stale: boolean };
let reviews: ReviewSignal = { count: null, stale: false };
const reviewListeners = new Set<(signal: ReviewSignal) => void>();

export function onReviewSignal(listener: (signal: ReviewSignal) => void) {
  reviewListeners.add(listener);
  listener(reviews);
}

export function updateReviewSignal(count: number | null) {
  const next = { count: count ?? reviews.count, stale: count === null };
  if (reviews.count === next.count && reviews.stale === next.stale) return;
  reviews = next;
  for (const listener of reviewListeners) listener(reviews);
}
