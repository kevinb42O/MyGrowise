import { ownHeadshotPath } from './headshotPresentation';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseAdmin, supabaseFetch } from './supabase/server';
import { hasAdminPermission, requiresPracticeManagerLookup, isUserRole, type AdminPermission, type UserRole } from './adminPermissions';

export const SUPABASE_SESSION_COOKIE = 'mg_session';
export const SESSION_TTL_SECONDS = 60 * 60;
export type { UserRole } from './adminPermissions';
export type UserSession = {
  sub: string; email: string; name: string; roles: UserRole[]; practitionerId: string | null;
  practiceManager?: boolean; emailConfirmed: boolean; issuedAt: number; expiresAt: number;
  headshotPath?: string | null;
};

const configured = () => Boolean(import.meta.env.PUBLIC_SUPABASE_URL?.trim() && import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() && import.meta.env.SUPABASE_SECRET_KEY?.trim());
export const isSupabaseAuthConfigured = configured;
export const hasRole = (session: UserSession | null | undefined, role: UserRole) => Boolean(session?.roles.includes(role));
export const isCustomerAccount = (session: UserSession | null | undefined) =>
  Boolean(session && session.roles.includes('customer') && !session.roles.some((role) => ['super_admin', 'support', 'employee', 'practitioner'].includes(role)));
export const hasPermission = (session: UserSession | null | undefined, permission: AdminPermission) =>
  Boolean(session && (hasAdminPermission(session.roles, permission) || (permission === 'practice.manage' && session.practiceManager)));
const trustedAppOrigins = new Set(['https://mygrowise.be', 'https://www.mygrowise.be', 'https://mygrowise.vercel.app']);
export const isTrustedFormOrigin = (request: Request) => {
  const originHeader = request.headers.get('origin');
  if (!originHeader) return true;
  // Chrome may send Origin: null for a native form navigation even when its
  // browser-controlled Fetch Metadata identifies the request as same-origin.
  // Cross-site and sandboxed requests remain rejected.
  if (originHeader === 'null') return request.headers.get('sec-fetch-site') === 'same-origin';

  let origin: URL;
  try {
    origin = new URL(originHeader);
  } catch {
    return false;
  }
  if (originHeader !== origin.origin) return false;
  if (trustedAppOrigins.has(origin.origin)) return true;
  return import.meta.env.DEV && origin.origin === new URL(request.url).origin;
};
export const sanitizeAppRedirect = (value: unknown) => {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\') || /[\u0000-\u001f]/.test(value)) return '';
  let target: URL;
  try { target = new URL(value, 'https://mygrowise.invalid'); } catch { return ''; }
  if (target.origin !== 'https://mygrowise.invalid') return '';
  const path = target.pathname;
  if (/^\/(?:(?:admin|praktijk)\/clienten|admin\/klanten)\/?$/.test(path)) {
    target.searchParams.delete('q');
    target.searchParams.delete('klantzoek');
  }
  if (path === '/account/inloggen' || path === '/account/aanmaken') return '';
  if (path === '/admin' || path.startsWith('/admin/') || path === '/praktijk' || path.startsWith('/praktijk/')) return `${path}${target.search}`;
  if (path === '/account' || path.startsWith('/account/')) return `${path}${target.search}`;
  if (path === '/bestellen' || path === '/samenstellen' || path === '/aankopen' || path.startsWith('/aankopen/')) return `${path}${target.search}`;
  if (path === '/berichten/gesprek') return path;
  if (/^\/aanbod\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) return `${path}${target.search}`;
  if (/^\/begeleiding\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) || path === '/afspraak' || /^\/afspraak\/[a-z0-9-]+$/.test(path)) return `${path}${target.search}`;
  return '';
};

const toSession = async (user: { id: string; email?: string | null; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown>; banned_until?: string | null }, expiresAt?: number): Promise<UserSession | null> => {
  if (user.banned_until && new Date(user.banned_until).getTime() > Date.now()) return null;
  const client = getSupabaseAdmin();
  const [{ data: roleRows, error: roleError }, { data: practitioner, error: practitionerError }] = await Promise.all([
    client.from('user_roles').select('role').eq('user_id', user.id),
    client.from('practitioners').select('id').eq('user_id', user.id).maybeSingle(),
  ]);
  if (roleError || practitionerError) throw roleError || practitionerError;
  const roles = (roleRows || []).map((row: { role: string }) => row.role).filter(isUserRole);
  if (!roles.length) return null;
  const { data: manager, error: managerError } = requiresPracticeManagerLookup(roles)
    ? await client.from('practice_managers').select('user_id').eq('user_id', user.id).maybeSingle()
    : { data: null, error: null };
  if (managerError) throw new Error('practice_permissions_unavailable');
  const now = Math.floor(Date.now() / 1000);
  return { headshotPath: ownHeadshotPath(user.app_metadata?.headshot_path, user.id), practiceManager: Boolean(manager), sub: user.id, email: user.email || '', name: String(user.user_metadata?.full_name || user.email || 'MyGrowise'), roles, practitionerId: practitioner?.id || null, emailConfirmed: Boolean(user.email_confirmed_at), issuedAt: now, expiresAt: expiresAt || now + SESSION_TTL_SECONDS };
};

const publicAuthClient = () => {
  const url = import.meta.env.PUBLIC_SUPABASE_URL?.trim(); const publishableKey = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !publishableKey) throw new Error('Supabase authentication is not configured.');
  return createClient(url, publishableKey, { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: supabaseFetch } });
};

export const authenticateSupabaseUser = async (email: string, password: string, recordAudit = true, requestId?: string) => {
  if (!configured()) return null;
  const { data, error } = await publicAuthClient().auth.signInWithPassword({ email, password });
  if (error || !data.user || !data.session) return null;
  const user = await toSession(data.user, data.session.expires_at);
  if (user && recordAudit) await getSupabaseAdmin().from('security_audit_log').insert({ actor_user_id: user.sub, action: 'account.login', object_type: 'user', object_id: user.sub, request_id: requestId || null, metadata: { surface: user.roles.some((role) => role !== 'customer') ? 'staff' : 'account' } });
  return user ? { user, accessToken: data.session.access_token, refreshToken: data.session.refresh_token } : null;
};

export const registerSupabaseCustomer = async (name: string, email: string, password: string, emailRedirectTo: string) => {
  if (!configured()) throw new Error('configuration');
  if (name.trim().length < 2 || name.trim().length > 120 || password.length < 12 || password.length > 256) throw new Error('invalid');
  const { data, error } = await publicAuthClient().auth.signUp({ email, password, options: { data: { full_name: name.trim().replace(/\s+/g, ' ') }, emailRedirectTo } });
  if (error || !data.user) {
    if (error?.message.toLowerCase().includes('already') || error?.code === 'email_exists' || error?.code === 'user_already_exists') throw new Error('email_taken');
    if (error) {
      // Keep PII and provider response text out of logs; status/code are enough to diagnose Auth failures.
      console.error('[account.register] Supabase signup failed', { status: error.status ?? null, code: error.code ?? null });
      if (error.code === 'email_address_invalid' || error.code === 'validation_failed' || error.code === 'weak_password') throw new Error('invalid');
    }
    throw new Error('signup_unavailable');
  }
  if (!data.session) return { confirmationRequired: true as const };
  const user = await toSession(data.user, data.session.expires_at);
  return user ? { confirmationRequired: false as const, user, accessToken: data.session.access_token, refreshToken: data.session.refresh_token } : { confirmationRequired: true as const };
};

export const resendSupabaseCustomerConfirmation = async (email: string, emailRedirectTo: string) => {
  if (!configured()) throw new Error('configuration');
  const { error } = await publicAuthClient().auth.resend({ type: 'signup', email, options: { emailRedirectTo } });
  if (error) throw error;
};

export const verifySupabaseSession = async (token?: string): Promise<UserSession | null> => {
  if (!token || !configured()) return null;
  // Access tokens are JWTs. An expired token cannot be accepted, so avoid an
  // unnecessary network round trip on every request with a stale cookie.
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) return null;
  } catch {
    return null;
  }
  const { data, error } = await getSupabaseAdmin().auth.getUser(token);
  if (error) {
    // A network failure must not erase a valid cookie and masquerade as logout.
    if (!error.status || error.status === 429 || error.status >= 500) throw error;
    return null;
  }
  if (!data.user) return null;
  return toSession(data.user);
};

export const verifyCurrentPassword = async (email: string, password: string) => Boolean(await authenticateSupabaseUser(email, password, false));
export const requestSupabasePasswordReset = async (email: string, redirectTo: string) => {
  if (!configured()) throw new Error('configuration');
  const { error } = await publicAuthClient().auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
};

// Each request owns its auth client; rotating tokens never leak across users.
export const refreshSupabaseSession = async (refreshToken: string) => {
  const { data, error } = await publicAuthClient().auth.refreshSession({ refresh_token: refreshToken });
  if (error) {
    // Rate limits, transport errors and provider outages must preserve cookies.
    if (!error.status || error.status === 429 || error.status >= 500) throw error;
    return null;
  }
  if (!data.session || !data.user) return null;
  const user = await toSession(data.user, data.session.expires_at);
  return user ? { user, accessToken: data.session.access_token, refreshToken: data.session.refresh_token } : null;
};

export const revokeSupabaseSession = async (accessToken: string) => {
  const { error } = await getSupabaseAdmin().auth.admin.signOut(accessToken, 'local');
  if (error && error.status !== 401 && error.status !== 403 && error.status !== 404) throw error;
};
