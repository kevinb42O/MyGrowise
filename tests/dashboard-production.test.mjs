// Exercise the actual Astro middleware and Vercel adapter. Never load project .env files.
import { PGlite } from '@electric-sql/pglite';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, cpSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const id = '11111111-1111-4111-8111-111111111111';
const user = { id, email: 'test@example.invalid', email_confirmed_at: '2026-01-01', user_metadata: {} };
const token = 'test.' + Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64url') + '.test';
const origin = 'https://mygrowise.be';

test('dashboard production bundle with isolated upstreams', { timeout: 120000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'growise-dashboard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const f of ['src', 'package.json', 'tsconfig.json', 'astro.config.mjs', 'tailwind.config.mjs'])
    cpSync(join(root, f), join(dir, f), { recursive: true });
  for (const f of ['node_modules', 'public', 'data']) symlinkSync(join(root, f), join(dir, f), 'dir');
  const env = {
    PATH: process.env.PATH,
    HOME: dir,
    COMMERCE_SALES_ENABLED: 'true',
    ASTRO_TELEMETRY_DISABLED: '1',
    TZ: 'UTC',
    PUBLIC_SUPABASE_URL: 'https://mock.invalid',
    PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'test',
    SUPABASE_SECRET_KEY: 'test',
  };
  execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build'], { cwd: dir, env, stdio: 'pipe' });
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('create role authenticated; create role service_role bypassrls; create role anon;');
  await db.exec(readFileSync(join(root, 'supabase/migrations/20261211113040_dashboard_form_submissions.sql'), 'utf8'));
  await db.exec('set role service_role');
  const original = { ...process.env };
  t.after(() => {
    for (const key of Object.keys(process.env)) if (!(key in original)) delete process.env[key];
    Object.assign(process.env, original);
  });
  for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
  Object.assign(process.env, env);
  let role = 'super_admin';
  const calls = [];
  const outside = [];
  const upstreamURLs = [];
  let receiptsAvailable = true;
  let guestAccess = false;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input.url ?? input);
    if (url.origin !== env.PUBLIC_SUPABASE_URL) {
      outside.push(url.origin);
      throw Error('Unexpected upstream');
    }
    upstreamURLs.push(decodeURIComponent(url.href));
    const table = url.pathname.split('/').at(-1);
    calls.push([table, init?.method, init?.body]);
    if (table === 'dashboard_form_submissions') {
      if (!receiptsAvailable) return Response.json({ code: 'unavailable' }, { status: 500 });
      try {
        await db.query('insert into dashboard_form_submissions(id) values ($1)', [JSON.parse(init.body).id]);
        return new Response(null, { status: 201 });
      } catch (e) {
        return Response.json({ code: e.code, message: e.message }, { status: 409 });
      }
    }
    if (table === 'mark_admin_recurring_cost_paid' && JSON.parse(init.body).p_expected_due_on === '2026-05-01')
      return Response.json({ code: 'P0001', message: 'cost_changed' }, { status: 400 });
    if (table === 'dashboard_record_choices') {
      assert.equal(role,'super_admin');
      return Response.json({source:{kind:'account',id,partner:null,name:'Noor',email:'noor@example.invalid'},items:[],total:0,hasExact:false});
    }
    if (table === 'confirm_customer_record') {
      assert.equal(role,'super_admin');
      if(JSON.parse(init.body).p_email_check==='wrong') return Response.json({message:'identity_check_required'},{status:400});
      return Response.json(id);
    }
    if (table === 'dashboard_customer_overview') {
      assert.equal(role, 'super_admin');
      const filters = JSON.parse(init.body);
      if (filters.p_search === 'offline') return Response.json({message:'Database unavailable'}, {status:400});
      const customer = {
        id, name:'Noor Voorbeeld', email:'noor+voorbeeld@example.invalid', createdAt:'2026-03-29T22:15:00Z',
        confirmed:true, lastSignIn:'2026-07-01T22:15:00Z', patientId:id, patientStatus:'active',
        orderCount:2, paidCount:1, totalCents:2500,
      };
      return Response.json({accounts:45,week:5,month:30,total:26,page:2,pages:2,pageSize:25,
        items:filters.p_search === 'onbekend' ? [] : [customer]});
    }
    if (table === 'search_dashboard_customers') {
      return Response.json([], { headers: { 'content-range': '25-25/26' } });
    }
    const rows = {
      patient_directory_page: {items:[],total:0,page:1,pages:1},
      dashboard_revenue: { hasSales:true, unit:'day', buckets:[{date:'2026-01-01',count:1,total:1234}] },
      support_rate_limit: guestAccess,
      support_guest_tokens: [{ conversation_id: id }],
      save_catalog_product: id,
      create_customer_support_conversation: id,
      admin_recurring_costs: [
        {
          id,
          label: 'Hosting',
          amount_cents: 2500,
          currency: 'EUR',
          interval_months: 12,
          next_due_on: '2027-05-01',
          updated_at: '2026-05-01T14:23:00.123456+00:00',
        },
      ],
      data_subject_requests: [{ id, status: 'received' }],
      admin_work_items: [{ id, title: 'Test' }],
      user,
      token: { user, access_token: token, refresh_token: 'new-refresh', expires_in: 3600, token_type: 'bearer' },
      users: { users: [user] },
      user_roles: [{ role, user_id: id }],
      practitioners: [{ id, name: 'Test' }],
      profiles: [{ id, full_name: 'Test' }],
      internal_thread_participants: [{ thread_id: id, user_id: id }],
      internal_messages: [{ id }],
      assessment_deliveries: [{ id, updated_at: '2026-12-29T10:00:00.123456+00:00', order_items: { order_id: id } }],
      bookings: [
        {
          id,
          practitioner_id: id,
          client_name: 'Test',
          status: 'confirmed',
          starts_at: '2026-07-12T10:00:00Z',
          ends_at: '2026-07-12T11:00:00Z',
          created_at: '2026-07-10T22:30:00Z',
          practitioners: { name: 'Test' },
        },
      ],
    };
    const value = rows[table] ?? [];
    const single = new Headers(init?.headers).get('accept')?.includes('object');
    return Response.json(single && Array.isArray(value) ? (value[0] ?? null) : value);
  });
  const app = (await import(pathToFileURL(join(dir, '.vercel/output/_functions/entry.mjs')))).default;
  const tested = new Set();
  const request = async (path, fields, cookie = 'mg_session=' + token) => {
    if (fields && path.startsWith('/api/')) tested.add(path.slice(5).replaceAll(id, '[id]'));
    const response = await app.fetch(
      new Request(origin + path, {
        headers: { cookie, origin },
        ...(fields && { method: 'POST', body: new URLSearchParams(fields) }),
      }),
    );
    const text = await response.text();
    return { response, text };
  };
  const cases = [
    ['internal/messages/' + id, { body: 'Test' }, '/admin/berichten?view=team&thread=' + id + '&sent=1'],
    ['internal/messages', {}, '/admin/berichten?view=team&compose=1&error='],
    [
      'admin/privacy',
      { customer_user_id: id, request_type: 'access' },
      '/admin/klanten/' + id + '?privacy_request=created#privacy',
    ],
    ['admin/privacy/' + id, { status: 'resolved' }, '/admin/privacy?message=updated'],
    [
      'admin/work-items',
      { title: 'Test', category: 'support', priority: '2' },
      '/admin/instellingen?actie=created#acties',
    ],
    ['admin/work-items/' + id, { status: 'resolved' }, '/admin/instellingen?message=work-item-updated'],
    ['admin/bookings/' + id, { status: 'confirmed' }, '/admin/boekingen?message=updated'],
    [
      'account/support',
      { subject: 'Hulp bij mijn aankoop', body: 'Testbericht', category: 'general' },
      '/account/ondersteuning?conversation=' + id + '&created=1',
    ],
    ['checkout/wise-order', { product: 'test' }, '/aanbod/test?melding=niet-beschikbaar'],
    ['admin/privacy', {}, '/admin/klanten/?privacy_error=1#privacy'],
    ['admin/privacy/' + id, {}, '/admin/privacy?error=update_failed'],
    ['admin/work-items', {}, '/admin/instellingen?actie=invalid#acties'],
    ['admin/bookings/invalid', {}, '/admin/boekingen?error=update_failed'],
    ['account/password-reset', {}, '/account/wachtwoord-vergeten?sent=1&next=%2Faccount'],
    ['account/verification-resend', {}, '/account/inloggen?error=verification_sent'],
    ['admin/recurring-costs/invalid', {}, '/admin/instellingen?kosten=invalid#kosten'],
    ['admin/users', { operation: 'invalid' }, '/admin/gebruikers?message=invalid_input'],
    ['admin/wise-reconciliation/' + id, { payment_received: 'confirmed' }, '/admin/bestellingen?melding=bevestigd'],
    ['admin/mail', {}, '/admin/mail?processed=1'],
    ['admin/support/mail-retry', {}, '/admin/berichten?mail_retry=1'],
    ['admin/support/' + id, {}, '/admin/berichten?conversation=' + id + '&error=invalid'],
    ['account/support', {}, '/account/ondersteuning?error=invalid'],
    ['account/support/' + id, {}, '/account/ondersteuning?conversation=' + id + '&error=invalid'],
    ['account/support/claim', {}, '/berichten/gesprek?error=invalid'],
    ['account/begeleiding/' + id + '/annuleren', {}, '/account/begeleiding?cancelled=1'],
    ['account/notificaties/' + id + '/lezen', {}, '/account/notificaties?error=1'],
    ['checkout/wise-claim', { order: id, product: 'test' }, '/aanbod/test?order=' + id + '&gemeld=1'],
    ['contact', {}, '/contact?error=unavailable#formulier'],
    [
      'admin/catalog/save',
      {
        type: 'guide',
        status: 'draft',
        title: 'Test',
        summary: 'Een geldige beschrijving voor dit aanbod.',
        availability: 'upcoming',
        sortOrder: '1',
      },
      '/admin/vragenlijsten/' + id + '?opgeslagen=1',
    ],
    ['admin/catalog/mail', {}, '/admin/mail'],
    ['admin/catalog/pricing', { mediumMin: 2, largeMin: 4, priceLabel: 'Test' }, '/admin/vragenlijsten?opgeslagen=1'],
    ['admin/products', { type: 'module' }, '/admin/modules'],
    ['admin/content', {}, '/admin/content/nieuw', 307],
    ['admin/content/' + id, {}, '/admin/content/' + id, 307],
    ['admin/afnames/' + id, { status: 'received', version:'2026-12-29T10:00:00.123456+00:00' }, '/admin/afnames/' + id + '?opgeslagen=1'],
  ];
  for (const [path, fields, target, status = 303] of cases)
    await t.test(path, async () => {
      role = /^(account|checkout)\//.test(path) ? 'customer' : 'super_admin';
      const submission = { submission_id: crypto.randomUUID(), ...fields };
      const { response } = await request('/api/' + path, submission);
      assert.equal(response.status, status);
      if(path==='admin/afnames/'+id){
        const saves=()=>calls.filter(([name])=>name==='update_assessment_delivery_if_current');
        assert.equal(JSON.parse(saves().at(-1)[2]).p_version,fields.version);
        const count=saves().length;
        const outdated=await request('/api/'+path,{status:'completed',version:'2026-12-29T09:00:00+00:00'});
        assert.equal(outdated.response.status,409);
        assert.equal(saves().length,count);
      }
      const destination = new URL(response.headers.get('location'), origin);
      assert.equal(destination.origin, origin);
      const actual = destination.pathname + destination.search + destination.hash;
      if (path === 'internal/messages') assert.ok(actual.startsWith(target) && destination.searchParams.get('error'));
      else if (path.startsWith('admin/wise-reconciliation/')) assert.ok([target, target + '-mail'].includes(actual));
      else assert.equal(actual, target);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      if (
        /^(internal\/messages|admin\/(privacy|work-items|support|mail)|account\/support)/.test(path) &&
        path !== 'account/support/claim'
      ) {
        const replay = await request('/api/' + path, submission);
        assert.equal(replay.response.status, 409);
      }
    });
  for (const [path, expected] of [
    ['afmelden', '/contact'],
    ['antwoord', '/berichten/gesprek?error=expired'],
    ['link', '/berichten/gesprek?requested=1'],
    ['toegang', '/berichten/gesprek?error=limited'],
  ])
    await t.test('guest support ' + path, async () => {
      const { response } = await request('/api/berichten/' + path, {}, '');
      assert.equal(response.status, 303);
      assert.equal(response.headers.get('location'), origin + expected);
      assert.equal(response.headers.get('cache-control'), 'private, no-store');
      if (path === 'afmelden')
        assert.match(response.headers.get('set-cookie'), /mg_support_guest=[^;]*;.*Expires=Thu, 01 Jan 1970/i);
    });
  await t.test('guest login writes the cookie on the actual production redirect', async () => {
    guestAccess = true;
    try {
      const { response } = await request('/api/berichten/toegang', { token: 'x'.repeat(43) }, '');
      assert.equal(response.status, 303);
      assert.equal(response.headers.get('location'), origin + '/berichten/gesprek');
      assert.match(response.headers.get('set-cookie'), /mg_support_guest=.{43};.*HttpOnly/i);
    } finally {
      guestAccess = false;
    }
  });
  await t.test('two simultaneous message requests and a lost-response retry insert exactly once', async () => {
    role = 'super_admin';
    const path = '/api/internal/messages/' + id;
    const fields = { submission_id: crypto.randomUUID(), body: 'Test' };
    calls.length = 0;
    const results = await Promise.all([request(path, fields), request(path, fields)]);
    assert.deepEqual(results.map((r) => r.response.status).sort(), [303, 409]);
    assert.equal((await request(path, fields)).response.status, 409);
    assert.equal((await request(path, { body: 'Test' })).response.status, 400);
    assert.equal(calls.filter(([name, method]) => name === 'internal_messages' && method === 'POST').length, 1);
    assert.equal((await request(path, { ...fields, submission_id: crypto.randomUUID() })).response.status, 303);
    assert.equal(calls.filter(([name, method]) => name === 'internal_messages' && method === 'POST').length, 2);
  });
  await t.test('without a receipt the message is never sent', async () => {
    role = 'super_admin';
    calls.length = 0;
    receiptsAvailable = false;
    try {
      const result = await request('/api/internal/messages/' + id, {
        submission_id: crypto.randomUUID(),
        body: 'Test',
      });
      assert.equal(result.response.status, 503);
      assert.ok(!calls.some(([name, method]) => name === 'internal_messages' && method === 'POST'));
    } finally {
      receiptsAvailable = true;
    }
  });
  await t.test('rendered settings include both exact cost revisions and fresh IDs on new forms', async () => {
    role = 'super_admin';
    const first = await request('/admin/instellingen');
    assert.equal(first.response.status, 200);
    assert.equal(first.text.match(/name="expected_due_on" value="2027-05-01"/g)?.length, 2);
    assert.equal(first.text.match(/name="expected_updated_at" value="2026-05-01T14:23:00.123456\+00:00"/g)?.length, 2);
    const keys = (html) => Array.from(html.matchAll(/name="submission_id" value="([a-f0-9-]{36})"/g), (m) => m[1]);
    const forms = keys(first.text);
    assert.ok(forms.length >= 1);
    assert.equal(new Set(forms).size, forms.length);
    const second = keys((await request('/admin/instellingen')).text);
    assert.equal(second.length, forms.length);
    assert.ok(second.every((key) => !forms.includes(key)));
  });
  await t.test('recurring cost redirects preserve microseconds and reject outdated or incomplete forms', async () => {
    role = 'super_admin';
    const path = '/api/admin/recurring-costs/' + id;
    const fields = {
      operation: 'paid',
      expected_due_on: '2027-05-01',
      expected_updated_at: '2026-05-01T14:23:00.123456+00:00',
    };
    calls.length = 0;
    for (const [form, result] of [
      [fields, 'paid'],
      [{ ...fields, expected_due_on: '2026-05-01' }, 'changed'],
      [{ operation: 'paid' }, 'invalid'],
      [
        {
          ...fields,
          operation: 'update',
          amount: '12,34',
          label: 'Hosting',
          interval_months: '1',
          next_due_on: '2027-06-01',
        },
        'updated',
      ],
    ]) {
      const { response } = await request(path, form);
      assert.equal(response.status, 303);
      assert.equal(response.headers.get('location'), origin + '/admin/instellingen?kosten=' + result + '#kosten');
    }
    const writes = calls.filter(([name]) =>
      ['mark_admin_recurring_cost_paid', 'update_admin_recurring_cost'].includes(name),
    );
    assert.equal(writes.length, 3);
    for (const [, , body] of writes) assert.equal(JSON.parse(body).p_expected_updated_at, fields.expected_updated_at);
  });
  await t.test('a renewed session retains all three cookies on a redirect', async () => {
    role = 'super_admin';
    const { response } = await request('/api/admin/catalog/mail', {}, 'mg_refresh=old; mg_remember=1');
    assert.equal(response.status, 303);
    for (const name of ['mg_session', 'mg_refresh', 'mg_remember'])
      assert.ok(
        response.headers.getSetCookie().some((c) => c.startsWith(name + '=') && c.includes('HttpOnly')),
        name,
      );
  });
  await t.test('booking list formats Belgian summer time even on a UTC host', async () => {
    const { text } = await request('/admin/boekingen');
    assert.match(text, /12 jul 2026, 12:00/);
    role = 'practitioner';
    const practice = await request('/praktijk/boekingen');
    assert.equal(practice.response.status, 200);
    assert.match(practice.text, /12 jul.{0,20}12:00/);
  });
  for (const base of ['/admin/clienten', '/praktijk/clienten'])
    await t.test('private directory ' + base, async () => {
      role = base.startsWith('/admin') ? 'super_admin' : 'practitioner';
      calls.length = 0;
      const term = 'voorbeeld@example.invalid';
      const legacy = await request(base + '?q=' + term + '&klantzoek=' + term + '&status=all', undefined, '');
      assert.equal(legacy.response.status, 303);
      assert.doesNotMatch(decodeURIComponent(legacy.response.headers.get('location')), /test|klantzoek|q=/);
      const directoryRole = role;
      role = 'customer';
      const login = await request('/account/inloggen?next=' + encodeURIComponent(base + '?q=' + term + '&klantzoek=' + term + '&status=all'));
      assert.equal(login.response.status, 303);
      assert.equal(login.response.headers.get('location'), base + '?status=all');
      role = directoryRole;
      const { response, text } = await request(base, { operation: 'directory_search', q: term, status: 'all' });
      assert.equal(response.status, 200);
      assert.match(text, /method="post"[^>]+data-client-search-form/);
      assert.ok(calls.some(([table, , body]) => table === 'patient_directory_page' && body.includes(term)));
      assert.ok(!calls.some(([table]) => table === 'create_patient'));
      assert.doesNotMatch(text, /href="[^"]*voorbeeld/);
      const account = await request(base, { operation: 'account_search', klantzoek: term });
      assert.equal(account.response.status, role === 'super_admin' ? 200 : 403);
      if (role === 'super_admin') {
        assert.match(account.text, /data-account-search="true"/);
        assert.ok(
          calls.some(
            ([name, method, body]) =>
              name === 'search_unlinked_customer_accounts' && method === 'POST' && JSON.parse(body).p_search === term,
          ),
        );
      }
      const agenda = await app.fetch(
        new Request(origin + '/api' + base.replace('/clienten', '/agenda'), {
          method: 'POST',
          headers: { cookie: 'mg_session=' + token, origin, 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'clients', q: term, page: 2 }),
        }),
      );
      assert.equal(agenda.status, 200);
      assert.deepEqual(await agenda.json(), { clients: [], hasMore: false });
      assert.ok(
        calls.some(
          ([name, , body]) =>
            name === 'agenda_client_choices' && JSON.parse(body).p_offset === 100 && JSON.parse(body).p_search === term,
        ),
      );
    });
  await t.test('only the owner can review and confirm a record link, using the session identity',async()=>{
    const api='/api/admin/clienten/koppeling';
    const post=async (body,from=origin)=>app.fetch(new Request(origin+api,{
      method:'POST',headers:{cookie:'mg_session='+token,origin:from,'content-type':'application/json'},body:JSON.stringify(body),
    }));
    const search={action:'search',kind:'account',id,search:'noor@example.invalid',page:1};
    const save={action:'confirm',account:{kind:'account',id},record:null,assignee:null,create:true,verified:true,check:'',actor:'ignored'};
    const start=calls.length;
    for(const viewer of ['employee','practitioner','support','customer']){
      role=viewer;
      assert.equal((await post(search)).status,403);
      assert.equal((await post(save)).status,403);
    }
    role='super_admin';
    assert.equal((await post(save,'https://different.example')).status,403);
    assert.equal((await post({...save,verified:false})).status,400);
    assert.equal((await post({...save,create:false})).status,400);
    assert.equal((await post({...search,id:'unknown'})).status,400);
    assert.ok(!calls.slice(start).some(([table])=>['dashboard_record_choices','confirm_customer_record'].includes(table)));
    const options=await post(search);
    assert.equal(options.status,200);
    assert.match(options.headers.get('cache-control'),/no-store/);
    assert.equal((await options.json()).source.id,id);
    assert.ok(!upstreamURLs.some(u=>u.includes(search.search)));
    assert.ok(calls.slice(start).some(([table,,payload])=>table==='security_audit_log' && !payload.includes(search.search)));
    const result=await post(save);
    assert.deepEqual(await result.json(),{recordId:id});
    const body=JSON.parse(calls.find(([table])=>table==='confirm_customer_record')[2]);
    assert.equal(body.p_actor,id);
    assert.equal(body.p_create,true);
    assert.equal(body.p_verified,true);
    assert.ok(body.p_request);
    const rejected=await post({...save,check:'wrong'});
    assert.equal(rejected.status,409);
    assert.match((await rejected.json()).error,/Controleer de identiteit/);
  });
  await t.test('owner filters, private paging, dossier link and Brussels sign-in time', async () => {
    role = 'super_admin';
    const term = 'noor+voorbeeld@example.invalid';
    const base = '/admin/klanten';
    const start = calls.length;
    const { response, text } = await request(base, {
      q:term, pagina:'2', periode:'month', status:'confirmed', aankopen:'with', dossier:'with',
    });
    assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.match(text,/Nieuw deze week/);
    assert.match(text,/Nieuw deze maand/);
    assert.match(text,/Bevestigd/);
    assert.match(text,/00:15/);
    assert.match(text,/1 betaald/);
    assert.ok(text.includes('/admin/clienten/'+id+'?onderdeel=gegevens'));
    assert.match(text,/pagina 2 van 2/);
    const pager = text.match(/<nav class="admin-pagination"[\s\S]*?<\/nav>/)?.[0] || '';
    for (const [field, value] of Object.entries({q:term,periode:'month',status:'confirmed',aankopen:'with',dossier:'with'})) {
      assert.ok(pager.includes('name="'+field+'" value="'+value+'"'), field);
    }
    const callsHere = calls.slice(start);
    const [[,method,body]] = callsHere.filter(([table]) => table === 'dashboard_customer_overview');
    assert.equal(method,'POST');
    assert.deepEqual(JSON.parse(body),{p_actor:id,p_search:term,p_page:2,p_size:25,p_period:'month',
      p_confirmation:'confirmed',p_purchases:'with',p_dossier:'with'});
    assert.ok(callsHere.some(([table,,payload]) => table === 'security_audit_log' && !payload.includes(term)));
    assert.ok(!callsHere.some(([table]) => table === 'users'));
    assert.doesNotMatch(text,/href="[^"]*voorbeeld/);
    assert.match((await request(base,{q:'onbekend'})).text,/Geen klanten gevonden/);
    const offline = await request(base,{q:'offline'});
    assert.equal(offline.response.status,503);
    assert.match(offline.text,/opnieuw te proberen/);
    assert.doesNotMatch(offline.text,/Database unavailable/);
  });
  await t.test('customer pagination keeps the search term out of URL and upstream query strings', async () => {
    role = 'support';
    const base = '/admin/klanten';
    const start = calls.length;
    const legacy = await request(base + '?q=voorbeeld&pagina=2');
    assert.equal(legacy.response.headers.get('location'), base + '?pagina=2');
    const { response, text } = await request(base, { q: 'voorbeeld', pagina: '2' });
    assert.equal(response.status, 200);
    assert.doesNotMatch(text, /Laatste aanmelding|Nieuw deze week|Open dossier/);
    assert.ok(!calls.slice(start).some(([table])=>table==='dashboard_customer_overview'));
    assert.match(text, /pagina 2 van 2/);
    assert.match(text, /name="pagina" value="1"/);
    assert.doesNotMatch(text, /href="[^"]*voorbeeld/);
    assert.ok(
      calls.some(
        ([name, method, body]) =>
          name === 'search_dashboard_customers' && method === 'POST' && JSON.parse(body).p_search === 'voorbeeld',
      ),
    );
  });
  assert.ok(
    calls.some(
      ([name, method, body]) => name === 'agenda_client_choices' && method === 'POST' && body.includes('voorbeeld'),
    ),
  );
  assert.deepEqual(
    upstreamURLs.filter((url) => url.includes('voorbeeld')),
    [],
  );
  await t.test('dashboard reuses authentication and only refreshes revenue on period changes', async () => {
    role = 'super_admin';
    const start = calls.length;
    const page = await request('/admin');
    assert.equal(page.response.status, 200);
    assert.equal(calls.slice(start).filter(([name]) => name === 'user').length, 1);
    assert.match(page.text, /12,34/);
    assert.match(page.text, /Virginie/);
    assert.equal((await request('/admin/dagplanning?view=invalid')).response.status, 400);
    for (const view of ['next', 'today', 'tomorrow']) {
      const checkpoint = calls.length;
      const plan = await request('/admin/dagplanning?view=' + view);
      assert.equal(plan.response.status, 200);
      assert.equal(plan.response.headers.get('cache-control'), 'private, no-store');
      assert.ok(plan.text.includes('data-view="' + view + '"'));
      assert.doesNotMatch(plan.text, /Omzetontwikkeling|Recente bestellingen/);
      assert.deepEqual(calls.slice(checkpoint).map(([name])=>name).sort(), ['bookings','practitioners','user','user_roles']);
    }
    assert.doesNotMatch(page.text, /DashboardIsland|<h2>Aandacht nodig</);
    const before = calls.length;
    const partial = await request('/admin/omzet?periode=7d');
    assert.equal(partial.response.headers.get('cache-control'), 'private, no-store');
    assert.match(partial.text, /Laatste 7 dagen/);
    assert.doesNotMatch(partial.text, /Recente bestellingen/);
    assert.deepEqual(calls.slice(before).map(([name])=>name).sort(), ['dashboard_revenue','practitioners','user','user_roles']);
    for (const viewer of ['super_admin','support']) {
      role = viewer;
      const signals = await request('/api/admin/dashboard-signals');
      assert.equal(signals.response.status,200);
      const data = JSON.parse(signals.text);
      assert.ok(Array.isArray(data.notifications.notifications));
      assert.ok(Array.isArray(data.attention.items));
      assert.equal(data.updates !== null, viewer === 'super_admin');
    }
    role = 'employee';
    assert.equal((await request('/api/admin/dashboard-signals')).response.status,403);
    assert.equal((await request('/admin/omzet')).response.status,303);
    assert.equal((await request('/admin/dagplanning?view=today')).response.status,303);
  });
  await t.test('all API files returning Fetch redirects have a production scenario', () => {
    const api = join(root, 'src/pages/api');
    const routes = readdirSync(api, { recursive: true })
      .filter((file) => file.endsWith('.ts') && /Response\.redirect\s*\(/.test(readFileSync(join(api, file), 'utf8')))
      .map((file) => file.replace(/(?:\/index)?\.ts$/, '').replaceAll('\\', '/'));
    assert.deepEqual(
      routes.filter((route) => !tested.has(route)),
      [],
    );
  });
  assert.deepEqual(outside, []);
});
