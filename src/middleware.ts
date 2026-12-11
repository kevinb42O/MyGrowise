import { claimDashboardSubmission, requiresSubmissionId } from './lib/dashboardSubmissions';
import { resolveAuthSession, clearAuthSession } from './lib/authSession';
import {legacyRoutes,retiredLegacyRoutes} from './lib/legacyRoutes';
import { defineMiddleware } from 'astro:middleware';
import { SUPABASE_SESSION_COOKIE, hasPermission, hasRole, isCustomerAccount, isSupabaseAuthConfigured, isTrustedFormOrigin, sanitizeAppRedirect } from './lib/adminAuth';
import { firstAccessibleAdminPath, requiredAdminPermission } from './lib/adminPermissions';
import { hasInternalMessagingAccess } from './lib/adminPermissions';

export const onRequest = defineMiddleware(async (context, next) => {
  const request = context.request;
  const isSafeMethod = ['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase());
  const hasOrigin = request.headers.has('origin');
  // Native same-origin form posts may arrive with no Origin or Origin: null.
  // isTrustedFormOrigin uses browser Fetch Metadata for the latter case.
  if (!isSafeMethod && hasOrigin && !isTrustedFormOrigin(request)) {
    return new Response(`Cross-site ${request.method} form submissions are forbidden`, { status: 403 });
  }

  const path = context.url.pathname;
  // Retire old search links before the login redirect can embed personal data in next.
  if (isSafeMethod && /^\/(?:(?:admin|praktijk)\/clienten|admin\/klanten)\/?$/.test(path)
    && (context.url.searchParams.has('q') || context.url.searchParams.has('klantzoek'))) {
    const clean = new URL(context.url);
    clean.searchParams.delete('q');
    clean.searchParams.delete('klantzoek');
    return new Response(null, { status: 303, headers: {
      location: clean.pathname + clean.search, 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer',
    } });
  }
  const oldPath=path.replace(/\/$/,'')||'/';
  if(['GET','HEAD'].includes(request.method)){
    if(Object.hasOwn(legacyRoutes,oldPath))return context.redirect(legacyRoutes[oldPath],301);
    if(retiredLegacyRoutes.has(oldPath))return new Response('Dit oude aanbod is niet meer beschikbaar.',{status:410,headers:{'content-type':'text/plain; charset=utf-8'}});
  }
  context.locals.requestId = crypto.randomUUID();
  const isAdminPage = path.startsWith('/admin');
  const isAdminApi = path.startsWith('/api/admin');
  const isPracticePage = path.startsWith('/praktijk');
  const isPracticeApi = path.startsWith('/api/praktijk');
  const isAccountPage = path.startsWith('/account');
  const isAccountApi = path.startsWith('/api/account');
  const isProfileApi = path === '/api/profile/headshot';
  const isInternalApi = path.startsWith('/api/internal');
  const isCheckoutApi = path === '/api/checkout' || path.startsWith('/api/checkout/');
  const isBookingPage = path === '/afspraak' || path.startsWith('/afspraak/') || /^\/begeleiding\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path);
  const isBookingApi = path === '/api/bookings';
  const isOptionalSessionPath = path.startsWith('/aanbod/') || path === '/aankopen' || path.startsWith('/aankopen/') || path.startsWith('/api/aankopen/') || path.startsWith('/api/boeken/') || path === '/api/checkout/catalog-order' || path === '/verdieping' || path.startsWith('/verdieping/') || path === '/zelf-aan-de-slag' || path === '/modules' || path.startsWith('/modules/') || isBookingPage || isBookingApi || path === '/bestellen' || path === '/samenstellen' || path === '/vragenlijsten' || path === '/profielen' || path.startsWith('/vragenlijsten/') || path.startsWith('/profielen/') || path === '/contact' || path === '/api/contact' || path === '/berichten/gesprek';

  const privateNext = async () => {
    const result = await next();
    // Fetch redirects have immutable headers. Leave Astro's streamed page response intact.
    const response = result.status >= 300 && result.status < 400 && result.headers.has('location')
      ? new Response(result.body, result)
      : result;
    response.headers.set('Cache-Control', 'private, no-store');
    return response;
  };

  // The adapter appends Set-Cookie to guest redirects too, including logout.
  if (path.startsWith('/api/berichten/')) return privateNext();
  if (!isAdminPage && !isAdminApi && !isPracticePage && !isPracticeApi && !isAccountPage && !isAccountApi && !isProfileApi && !isInternalApi && !isCheckoutApi && !isOptionalSessionPath) return next();

  if (path === '/praktijk/activeren' || path === '/api/admin/login' || path === '/api/admin/logout' || path === '/api/account/login' || path === '/api/account/register' || path === '/api/account/logout' || path === '/api/account/password-reset' || path === '/api/account/verification-resend' || path === '/account/bevestigingslink' || path === '/account/wachtwoord-vergeten' || path === '/account/wachtwoord-herstellen') return privateNext();

  let session;
  try {
    const resolved = isSupabaseAuthConfigured() ? await resolveAuthSession(context.cookies) : null;
    session = resolved?.user ?? null;
    context.locals.authAccessToken = resolved?.accessToken;
  } catch (error) {
    console.error('[auth] Session verification unavailable', { requestId: context.locals.requestId, path, error: error instanceof Error ? error.name : 'unknown' });
    return new Response('De beveiligde omgeving is tijdelijk niet bereikbaar. Probeer het over enkele seconden opnieuw.', {
      status: 503,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '5' },
    });
  }
  if (isOptionalSessionPath) {
    if (session) context.locals.currentUser = session;
    else if (context.cookies.has(SUPABASE_SESSION_COOKIE)) clearAuthSession(context.cookies);
    return privateNext();
  }
  if (path === '/admin/login') {
    if (session) {
      const destination = firstAccessibleAdminPath(session.roles);
      if (destination) return context.redirect(destination, 303);
      // A professional session is valid, but it does not grant access to the
      // organisation dashboard. Keep this login page available to show the
      // access error instead of silently sending the user to /praktijk.
    }
    return privateNext();
  }
  if (path === '/praktijk/login') {
    if (session) {
      if (hasRole(session, 'practitioner') && session.practitionerId) return context.redirect('/praktijk', 303);
      // A superadmin without a practitioner profile must not be routed into
      // the practice workspace.
    }
    return privateNext();
  }
  if (path === '/account/inloggen' || path === '/account/aanmaken') {
    if (isCustomerAccount(session)) {
      const nextPath = sanitizeAppRedirect(context.url.searchParams.get('next'));
      return context.redirect(nextPath || '/account', 303);
    }
    return privateNext();
  }

  if (!session) {
    if (path.startsWith('/account/modules/')) return context.redirect(path.replace('/account/modules/','/aankopen/modules/'),303);
    clearAuthSession(context.cookies);
    if (isAdminApi || isPracticeApi || isAccountApi || isProfileApi || isInternalApi || isCheckoutApi) {
      return new Response(JSON.stringify({ error: 'Niet aangemeld.' }), {
        status: 401,
        headers: { 'content-type': 'application/json; charset=utf-8' },
      });
    }
    const destination = `${path}${context.url.search}`;
    const loginPath = isAccountPage ? '/account/inloggen' : isPracticePage ? '/praktijk/login' : '/admin/login';
    return context.redirect(`${loginPath}?next=${encodeURIComponent(destination)}`, 303);
  }

  const adminPermission = (isAdminPage || isAdminApi) ? requiredAdminPermission(path, context.request.method) : null;
  if ((isAdminPage || isAdminApi) && (!adminPermission || !hasPermission(session, adminPermission))) {
    if (isAdminApi) return new Response(JSON.stringify({ error: 'Geen toegang.' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });
    const accessiblePath = firstAccessibleAdminPath(session.roles);
    if (accessiblePath && path !== '/admin/login') return context.redirect(accessiblePath, 303);
    return context.redirect('/admin/login?error=forbidden', 303);
  }
  if (isInternalApi && !hasInternalMessagingAccess(session.roles)) {
    return new Response(JSON.stringify({ error: 'Geen toegang.' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });
  }
  if ((isPracticePage || isPracticeApi) && (!hasRole(session, 'practitioner') || !session.practitionerId)) {
    if (isPracticeApi) return new Response(JSON.stringify({ error: 'Geen toegang.' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });
    return context.redirect('/praktijk/login?error=forbidden', 303);
  }
  if ((isAccountPage || isAccountApi) && !isCustomerAccount(session)) {
    if (isAccountApi) return new Response(JSON.stringify({ error: 'Geen toegang.' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });
    return context.redirect('/account/inloggen', 303);
  }
  if (isCheckoutApi && !isCustomerAccount(session)) return new Response(JSON.stringify({ error: 'Geen toegang.' }), { status: 403, headers: { 'content-type': 'application/json; charset=utf-8' } });

  if (request.method === 'POST' && requiresSubmissionId(path)) {
    if (!isTrustedFormOrigin(request)) return new Response('Ongeldige aanvraag.', { status: 403 });
    const problem = await claimDashboardSubmission(request);
    if (problem) return problem;
  }
  context.locals.adminUser = session;
  context.locals.currentUser = session;
  return privateNext();
});
