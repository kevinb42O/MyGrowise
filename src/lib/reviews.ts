export const consentVersion = '2026-12-14-v2';
export const consentText = 'Dit is mijn eigen ervaring. Ik geef MyGrowise uitdrukkelijk toestemming om mijn schermnaam, sterren en tekst te controleren en na goedkeuring openbaar op de homepage te tonen.';
export const tokenPattern = /^[a-f0-9]{64}$/;
export const reviewStates = { pending: 'Te bekijken', published: 'Gepubliceerd', offline: 'Offline', rejected: 'Afgewezen' };
export type ReviewState = keyof typeof reviewStates;
export const rejectionReasons = {
  privacy: 'Herkenbare of gevoelige gegevens', spam: 'Spam of reclame', duplicate: 'Dubbele inzending',
  abuse: 'Belediging of bedreiging', misleading: 'Misleidende informatie', unrelated: 'Buiten het reviewbeleid, zoals een behandelverhaal',
};
export type Review = { id: string; name: string; body: string; rating: number };
export type ReviewPage = { items: Review[]; total: number; average: number | null };
export type ReviewErrors = Partial<Record<'rating' | 'name' | 'body' | 'consent', string>>;

export function parseReview(form: FormData) {
  const field = (key: string) => {
    const value = form.get(key);
    return typeof value === 'string' ? value.trim() : '';
  };
  const name = field('name');
  const body = field('body').replace(/\r\n?/g, '\n');
  const rating = field('rating');
  const errors: ReviewErrors = {};
  if (!/^[0-5]$/.test(rating)) errors.rating = 'Kies een score van 0 tot 5 sterren.';
  if (!name || name.length > 30 || /[\r\n\0]/.test(name)) errors.name = 'Vul een voornaam of schuilnaam van maximaal 30 tekens in.';
  if (!body || body.length > 500 || body.includes('\0')) errors.body = 'Schrijf een korte ervaring van maximaal 500 tekens.';
  if (field('consent') !== consentVersion) errors.consent = 'Geef toestemming als je je review wilt delen.';
  return { errors, value: { name, body, rating: Number(rating) } };
}

export function moderationChange(status: ReviewState, action: string, reason: string, now: string) {
  if (action === 'publish' && (status === 'pending' || status === 'offline')) return { status: 'published', changed_at: now };
  if (action === 'hide' && status === 'published') return { status: 'offline', changed_at: now };
  if (action === 'reject' && (status === 'pending' || status === 'offline') && Object.hasOwn(rejectionReasons, reason)) {
    return { status: 'rejected', changed_at: now, reason, name: null, body: null, rating: null, token_hash: null };
  }
  return null;
}
