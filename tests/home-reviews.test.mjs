import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { consentVersion, parseReview, moderationChange } from '../src/lib/reviews.ts';
import { requiredAdminPermission, hasAdminPermission } from '../src/lib/adminPermissions.ts';

test('a guest review requires a deliberate integer score, consent and nonempty trimmed text', () => {
  const form = new FormData();
  form.set('name', ' S ');
  form.set('body', ' Eigen ervaring. ');
  form.set('consent', consentVersion);
  assert.ok(parseReview(form).errors.rating);
  for (const invalid of ['', '-1','6','1.5','2e0']) {
    form.set('rating', invalid);
    assert.ok(parseReview(form).errors.rating);
  }
  for (let score = 0; score <= 5; score++) {
    form.set('rating', String(score));
    assert.deepEqual(parseReview(form), { errors: {}, value: { rating: score, name: 'S', body: 'Eigen ervaring.' } });
  }
  form.delete('consent');
  form.set('name',' '.repeat(3));
  form.set('body','\n');
  assert.deepEqual(Object.keys(parseReview(form).errors), ['name','body','consent']);
  form.set('name','a'.repeat(31));
  form.set('body','b'.repeat(501));
  assert.deepEqual(Object.keys(parseReview(form).errors), ['name','body','consent']);
});

test('only superadmins can read or moderate review submissions', () => {
  for (const route of ['/admin/reviews', '/api/admin/reviews']) {
    const permission = requiredAdminPermission(route, route.startsWith('/api') ? 'POST' : 'GET');
    assert.equal(permission, 'reviews.manage');
    for (const role of ['super_admin','support','employee','practitioner','customer']) {
      assert.equal(hasAdminPermission([role], permission), role === 'super_admin');
    }
  }
  assert.equal(moderationChange('rejected','publish','','now'), null);
  assert.equal(moderationChange('pending','reject','no','now'), null);
  assert.equal(moderationChange('published','reject','privacy','now'), null);
});

test('isolated Postgres review lifecycle, projection, pagination, zero, retries and withdrawal', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await db.exec(readFileSync(new URL('../supabase/migrations/20261214170000_homepage_reviews.sql', import.meta.url), 'utf8'));
  const query = async (sql, args=[]) => (await db.query(sql,args)).rows;
  const page = async (offset=0) => (await query('select homepage_review_page($1) as page',[offset]))[0].page;
  const submit = async (n, rating) => (await query('select submit_homepage_review($1,$2,$3,$4,$5) as ok',
    [n.repeat(64),n,'Tekst '+n,rating,consentVersion]))[0].ok;
  const cancel = n => query('select withdraw_homepage_review($1)',[n.repeat(64)]);
  let time = Date.now();
  const moderate = async (n, status, action, reason='') => {
    const change = moderationChange(status,action,reason,new Date(time++).toISOString());
    assert.ok(change);
    const set = Object.keys(change).map((key,i) => key+'=$'+(i+3)).join(',');
    const rows = await query('update homepage_reviews set '+set+' where name=$1 and status=$2 returning id',[n,status,...Object.values(change)]);
    assert.equal(rows.length,1);
  };
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    await assert.rejects(query('select * from homepage_reviews'), /permission denied/);
    await assert.rejects(page(), /permission denied/);
    await assert.rejects(submit('a', 1), /permission denied/);
    await assert.rejects(cancel('a'), /permission denied/);
  }
  await db.exec('set role service_role');
  const empty = {items:[], average:null, total:0};
  assert.deepEqual(await page(),empty);
  for (const invalid of [-1,6,null]) await assert.rejects(submit('a',invalid));
  assert.ok(await submit('a',0));
  assert.ok(await submit('a',0));
  assert.equal(await submit('a',1),false);
  await submit('b',5);
  await submit('c',4);
  await submit('d',3);
  assert.deepEqual(await page(),empty);
  await cancel('d');
  await moderate('c','pending','reject','privacy');
  assert.deepEqual(await query("select name,body,rating,token_hash,reason from homepage_reviews where status='rejected'"),
    [{name:null,body:null,rating:null,token_hash:null,reason:'privacy'}]);
  await moderate('a','pending','publish');
  await moderate('b','pending','publish');
  const both = await page();
  assert.equal(both.average,2.5);
  assert.equal(both.total,2);
  assert.deepEqual(both.items.map(row=>row.rating),[5,0]);
  assert.deepEqual(Object.keys(both.items[0]).sort(),['body','id','name','rating']);
  await cancel('b');
  await cancel('b');
  assert.equal((await page()).average,0);
  assert.equal((await page()).total,1);
  await moderate('a','published','hide');
  assert.deepEqual(await page(),empty);
  await moderate('a','offline','publish');
  for (const n of ['1','2','3','4']) {
    await submit(n,3);
    await moderate(n,'pending','publish');
  }
  assert.deepEqual((await page()).items.map(row=>row.name),['4','3','2']);
  const older = await page(3);
  assert.deepEqual(older.items.map(row=>row.name),['1','a']);
  assert.equal(older.average,2.4);
  assert.equal(older.total,5);
});

test('daily cleanup targets only unpublished records after 30 days in their current status', async () => {
  const { createClient } = await import('@supabase/supabase-js');
  const { removeExpiredReviews } = await import('../src/lib/reviewRetention.ts');
  let request;
  const db = createClient('https://reviews.example.invalid', 'test', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (url, init) => {
      request = new Request(url, init);
      return new Response(null, {status:204});
    } },
  });
  await removeExpiredReviews(db, Date.parse('2026-12-14T08:00:00Z'));
  const url = new URL(request.url);
  assert.equal(request.method, 'DELETE');
  assert.equal(url.pathname, '/rest/v1/homepage_reviews');
  assert.equal(url.searchParams.get('status'), 'in.(pending,offline,rejected)');
  assert.equal(url.searchParams.get('changed_at'), 'lte.2026-11-14T08:00:00.000Z');
});

test('page navigation in moderation clears old confirmation messages and keeps the selected tab', async () => {
  const { adminPageHref } = await import('../src/lib/adminPagination.ts');
  const url = new URL('https://example.invalid/admin/reviews?status=offline&pagina=1&result=publish');
  assert.equal(adminPageHref(url, 'pagina', 2), '/admin/reviews?status=offline&pagina=2');
});

test('both published consent texts still work, unrelated versions do not', async () => {
  const { acceptedConsentVersions } = await import('../src/lib/reviews.ts');
  const form = new FormData();
  for (const version of ['2026-12-14-v2', '2026-12-14-v3']) {
    form.set('consent',version);
    assert.ok(acceptedConsentVersions.includes(version));
    assert.equal(parseReview(form).errors.consent,undefined);
  }
  form.set('consent','other');
  assert.ok(parseReview(form).errors.consent);
});
