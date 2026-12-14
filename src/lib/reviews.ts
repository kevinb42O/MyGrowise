export const consentVersion = '2026-12-14-v3';
// Both forms cover the same moderation and public display, including tabs open during rollout.
export const acceptedConsentVersions = [consentVersion, '2026-12-14-v2'];
export const consentText = 'Dit is mijn eigen ervaring. MyGrowise mag mijn naam, sterren en tekst na controle op de homepage delen.';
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
  if (!/^[0-5]$/.test(rating)) errors.rating = 'Hoeveel sterren geef je ons?';
  if (!name || name.length > 30 || /[\r\n\0]/.test(name)) errors.name = name ? 'Kies een naam van maximaal 30 tekens.' : 'Welke naam mogen we bij je review zetten?';
  if (!body || body.length > 500 || body.includes('\0')) errors.body = body ? 'Je review mag maximaal 500 tekens lang zijn.' : 'Vertel in een paar woorden hoe het voor je was.';
  const consent = field('consent');
  if (!acceptedConsentVersions.includes(consent)) errors.consent = 'Vink dit aan als we je review mogen delen.';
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
