import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
const engines = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
assert.match(process.env.NOTE_PORT || '', /^\d+$/);
const origin = 'http://127.0.0.1:' + process.env.NOTE_PORT;
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const base = origin + '/record-workspace-fixture/' + id;
const run = randomUUID().slice(0, 8);
const check = async () => await (await fetch(base + '?check=1')).json();
const findings = [];
const observe = (scenario, ok, details) => {
  if (!ok) findings.push(scenario);
  console.log(ok ? 'OK' : 'AFWIJKING', scenario, JSON.stringify(details));
};
for (const name of ['chromium', 'webkit']) {
  const browser = await engines[name].launch(
    name === 'chromium'
      ? {
          executablePath:
            process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        }
      : {},
  );
  try {
    console.log(name, browser.version());
    const target = name === 'chromium' ? base : base.replace('workspace', 'practice');
    const ctx = await browser.newContext({
      viewport: { width: name === 'webkit' ? 390 : 1366, height: 900 },
    });
    ctx.setDefaultTimeout(7500);
    await ctx.route('**/*', (r) => {
      const url = new URL(r.request().url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname.startsWith('/api/'))
        return r.fulfill({ json: { notifications: [], results: [], items: [], unreadCount: 0 } });
      return r.continue();
    });
    await ctx.routeWebSocket(/.*/, (s) => s.close());
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    page.on('dialog', (d) => d.accept());
    const editor = page.locator('[data-editor-ready] .record-editor__document');
    const raw = page.locator('[name=body]');
    const title = page.locator('[name=title]');
    const draft = page.locator('button[value=draft]');
    const status = page.locator('[data-note-status]');
    const go = async (q = '?verslag=nieuw') => {
      await page.goto(target + q);
      await editor.waitFor();
      if (!(await title.inputValue())) await title.fill(run + ' ' + name);
    };
    const paste = async (html, plain) => {
      await editor.click();
      await editor.evaluate(
        (el, [html, plain]) => {
          const clip = new DataTransfer();
          if (html) clip.setData('text/html', html);
          clip.setData('text/plain', plain);
          el.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData: clip, bubbles: true, cancelable: true }),
          );
        },
        [html, plain],
      );
    };
    const send = async (final = false) => {
      const response = page.waitForResponse(
        (r) => r.request().method() === 'POST' && r.url().startsWith(target),
      );
      await (final ? page.locator('button[value=final]') : draft).click();
      const res = await response;
      if (res.ok()) {
        await page.waitForURL((url) => url.searchParams.has('melding'));
        return { location: page.url(), error: '' };
      }
      await page.locator('[data-note-status][role=alert]').waitFor();
      return res.json();
    };
    await go();
    await editor.click();
    await page.locator('[data-editor-command=bold]').click();
    await page.keyboard.insertText('Zoë ☕');
    await editor.press('Shift+Enter');
    await page.keyboard.insertText('B');
    await editor.press('Enter');
    await page.keyboard.insertText('C');
    const expected = 'Zoë ☕\nB\n\nC';
    assert.equal(await raw.inputValue(), expected);
    const saved = await send();
    assert.ok(saved.location, saved.error);
    const note = new URL(page.url()).searchParams.get('verslag');
    const latest = async () => (await check()).find((x) => x.id === note);
    assert.equal((await latest()).body, expected);
    assert.equal((await latest()).body_document.content[0].content[0].marks[0].type, 'bold');
    assert.ok(await page.locator('.record-formatted-note strong').count());
    const edit = '?verslag=' + note + '&bewerken=1';
    await go(edit);
    assert.equal(await raw.inputValue(), expected);
    const second = await ctx.newPage();
    second.on('dialog', (d) => d.accept());
    await second.goto(target + edit);
    await second.locator('[data-editor-ready]').waitFor();
    await second.locator('.record-editor__document').fill('Andere versie');
    await title.fill('Bijgewerkt');
    assert.ok((await send()).location);
    assert.equal((await latest()).current_version, 2);
    await second.locator('button[value=draft]').click();
    await second.locator('[data-note-status][role=alert]').waitFor();
    assert.match(await second.locator('[data-note-status]').innerText(), /intussen gewijzigd/);
    assert.equal(await second.locator('[name=body]').inputValue(), 'Andere versie');
    assert.equal((await latest()).body, expected);
    await second.close();
    await go(edit);
    assert.ok((await send(true)).location);
    assert.equal((await latest()).status, 'final');
    assert.equal((await latest()).current_version, 3);
    await go('?verslag=nieuw&correctie=' + note);
    await editor.fill('Aanvullende regel');
    assert.ok((await send()).location);
    assert.equal((await check())[0].corrects_note_id, note);
    console.log('OK database create, edit, stale tab, finalize, correction');
    await go();
    const literal = 'Observatie start=09:30 einde=10:00';
    await paste('<p>' + literal + '</p>', literal);
    const shown = await raw.inputValue();
    const pasted = await send();
    const stored = (await check())[0].body;
    assert.equal(shown, literal);
    assert.ok(pasted.location);
    assert.equal(stored, literal);
    assert.equal(await page.locator('.record-formatted-note').innerText(), literal);
    console.log('OK letterlijke start= in editor, database en leesweergave');
    await go();
    await paste('<ol start="4" type="a"><li>Een</li><li>Twee</li></ol>', 'Een\nTwee');
    assert.equal(await raw.inputValue(), 'Een\nTwee');
    assert.ok((await send()).location);
    assert.deepEqual(await page.locator('.record-formatted-note li').allTextContents(), ['Een', 'Twee']);
    await go();
    const quoted = 'Start = "na overleg"';
    await paste(
      '<p><strong>Tekst ' + quoted + '</strong></p><ol start="5"><li>tijd start=08:00</li></ol>',
      '',
    );
    assert.equal(await raw.inputValue(), 'Tekst ' + quoted + '\n\ntijd start=08:00');
    assert.ok((await send()).location);
    assert.equal(await page.locator('.record-formatted-note strong').innerText(), 'Tekst ' + quoted);
    assert.equal(await page.locator('.record-formatted-note li').innerText(), 'tijd start=08:00');
    console.log('OK lijstkenmerken, zichtbare tijden en nadruk');
    await go();
    await paste('', 'A\nB\n\nC');
    observe('Plak gewone tekst', (await raw.inputValue()) === 'A\nB\n\nC', await raw.inputValue());
    await go();
    await paste(
      '<p>Eerste</p><p><strong>Tweede</strong></p><ul><li>Eén</li><li>Twee</li></ul>',
      'Eerste\nTweede\nEén\nTwee',
    );
    assert.ok((await send()).location);
    assert.equal(await page.locator('.record-formatted-note li').count(), 2);
    assert.equal(await page.locator('.record-formatted-note strong').textContent(), 'Tweede');
    console.log('OK HTML alinea’s, nadruk, opsomming');
    await go();
    await editor.fill('Oud');
    await editor.press('ControlOrMeta+a');
    await paste('', 'x'.repeat(20001));
    const rejected = await page.locator('[data-editor-error]').textContent();
    assert.equal(await raw.inputValue(), 'Oud');
    assert.match(rejected, /niet ingevoegd/);
    const review = page.locator('[data-editor-review]');
    const beforeReject = (await check()).length;
    let attempted = 0;
    const countPost = (r) => {
      if (r.method() === 'POST') attempted++;
    };
    page.on('request', countPost);
    await page.locator('button[value=final]').click();
    assert.ok(await review.evaluate((el) => document.activeElement === el));
    await editor.fill('Gecorrigeerd');
    await draft.click();
    assert.ok(await review.evaluate((el) => document.activeElement === el));
    assert.equal((await check()).length, beforeReject);
    assert.equal(attempted, 0);
    page.off('request', countPost);
    await review.click();
    assert.ok((await send(true)).location);
    assert.equal((await check())[0].body, 'Gecorrigeerd');
    console.log('OK geen POST na weigering totdat de auteur controle bevestigt');
    await go();
    await paste('', 'x'.repeat(19997));
    await editor.press('End');
    await editor.press('Enter');
    await page.keyboard.insertText('z');
    assert.equal((await raw.inputValue()).length, 20000);
    assert.ok((await send()).location);
    assert.equal((await check())[0].body.length, 20000);
    console.log('OK 20.000 inclusief alinea');
    await go();
    await editor.fill('Tekst');
    await title.fill('A ');
    const badTitle = await send();
    observe('Titel na trim te kort', badTitle.error.includes('titel'), badTitle.error);
    await go();
    await editor.fill('Tekst');
    await page.locator('[name=occurred_at]').fill('2026-03-29T02:30');
    const spring = await send();
    observe('Niet-bestaande tijd', /tijd|uur/.test(spring.error), spring.error);
    await page.locator('[name=occurred_at]').fill('2026-10-25T02:30');
    const autumn = await send();
    observe(
      'Dubbelzinnige tijd',
      !autumn.location,
      autumn.location ? (await check())[0].occurred_at : autumn.error,
    );
    await go();
    await title.fill('L'.repeat(120));
    await editor.fill('Lang');
    await send(true);
    const longId = new URL(page.url()).searchParams.get('verslag');
    await go('?verslag=nieuw&correctie=' + longId);
    await editor.fill('Extra');
    const length = (await title.inputValue()).length;
    const valid = await title.evaluate((el) => el.checkValidity());
    const long = valid ? await send() : {};
    observe('Correctie op lange titel', length <= 120 && !!long.location, {
      length,
      valid,
      error: long.error,
    });
    await go();
    await editor.fill('Netwerk ' + run + name);
    const match = (row) => row.body === 'Netwerk ' + run + name;
    await page.route(
      target + '**',
      async (r) => {
        if (r.request().method() !== 'POST') return r.fallback();
        const res = await r.fetch();
        assert.equal(res.status(), 200);
        return r.abort('failed');
      },
      { times: 1 },
    );
    await draft.click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    assert.equal(await raw.inputValue(), 'Netwerk ' + run + name);
    assert.equal((await check()).filter(match).length, 1);
    assert.ok(await status.textContent());
    const box = await status.boundingBox();
    observe('Opslagwaarschuwing zichtbaar zonder scroll', box.y >= 0 && box.y + box.height <= 900, {
      y: Math.round(box.y),
    });
    await send();
    const copies = (await check()).filter(match).length;
    assert.equal(copies, 1);
    console.log('OK één concept na herhalen bij verloren antwoord');
    await go();
    await editor.fill('Sessietest');
    await page.locator('[data-note-form]').evaluate((f) => (f.action += '&expired=1'));
    await draft.click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    assert.equal(await raw.inputValue(), 'Sessietest');
    observe(
      'Sessie verlopen (gesimuleerde 303)',
      /aanmeld|inlog/.test(await status.textContent()),
      await status.textContent(),
    );
    await go();
    await editor.fill('Onbevestigd');
    await page.route(target + '**', (r) => r.fulfill({ status: 503, body: 'Niet bereikbaar' }), { times: 1 });
    await draft.click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    assert.equal(await raw.inputValue(), 'Onbevestigd');
    assert.equal(await draft.isEnabled(), true);
    console.log('OK 503 behoud en opnieuw bewerkbaar');
    await go();
    await paste('<p><b>Vóór</b> en na</p>', 'Vóór en na');
    assert.ok((await send()).location);
    const fallbackNote = new URL(page.url()).searchParams.get('verslag');
    const beforeNative = (await check()).find((x) => x.id === fallbackNote);
    assert.ok(beforeNative.body_document);
    const native = await browser.newPage({ javaScriptEnabled: false });
    await native.route('**/*', (r) =>
      new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
    );
    await native.goto(target + '?verslag=' + fallbackNote + '&bewerken=1');
    await native.locator('[name=title]').fill('Alleen titel aangepast');
    await native.locator('button[value=draft]').click();
    await native.waitForURL((u) => u.searchParams.get('melding') === 'concept');
    const afterNative = (await check()).find((x) => x.id === fallbackNote);
    assert.equal(afterNative.body, beforeNative.body);
    observe('Titel wijzigen zonder JS behoudt opmaak', !!afterNative.body_document, {
      storedDocument: !!afterNative.body_document,
    });
    await native.goto(target + '?verslag=nieuw');
    await native.locator('[name=title]').fill('Zonder scripts');
    await native.locator('[name=body]').fill('Zonder scripts\n\nTweede alinea');
    await native.locator('button[value=final]').click();
    await native.waitForLoadState('domcontentloaded');
    observe('Bevestiging definitief zonder JS', (await check())[0].status !== 'final', {
      afterOneClick: (await check())[0].status,
    });
    await native.close();
    await go();
    await paste('', Array(1500).fill('x').join('\n'));
    observe('1500 korte regels', !!(await raw.inputValue()), [
      (await raw.inputValue()).length,
      await page.locator('[data-editor-error]').textContent(),
    ]);
    await go();
    await paste('', Array(80).fill('Lange tekst voor zichtbaarheid').join('\n'));
    await page.route(
      target + '**',
      (r) => r.fulfill({ status: 422, json: { error: 'Opslaan is mislukt' } }),
      { times: 1 },
    );
    await draft.click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    const pos = await status.boundingBox();
    observe('Opslagwaarschuwing lang verslag', pos.y >= 0 && pos.y + pos.height <= 900, {
      y: Math.round(pos.y),
    });
    await go();
    const unique = 'Definitief ' + run + name;
    await editor.fill(unique);
    await page.route(
      target + '**',
      async (r) => {
        const res = await r.fetch();
        assert.equal(res.status(), 200);
        return r.abort('failed');
      },
      { times: 1 },
    );
    await page.locator('button[value=final]').click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    const finals = async () =>
      (await check()).filter((x) => x.body === unique && x.status === 'final').length;
    assert.equal(await finals(), 1);
    await send(true);
    assert.equal(await finals(), 1);
    console.log('OK één definitief verslag na verloren antwoord');
    await go();
    await editor.fill('Test bij offlinegebruik');
    await ctx.setOffline(true);
    await draft.click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    assert.equal(await raw.inputValue(), 'Test bij offlinegebruik');
    await ctx.setOffline(false);
    assert.ok((await send()).location);
    assert.equal((await check())[0].body, 'Test bij offlinegebruik');
    console.log('OK offline, daarna online hervatten');
    await go();
    await editor.fill('Geblokkeerde invoer');
    await page.route(
      target + '**',
      (r) => r.fulfill({ status: 422, json: { error: 'Controleer de tekst' } }),
      { times: 1 },
    );
    await draft.click();
    await page.locator('[data-note-status][role=alert]').waitFor();
    assert.equal(await raw.inputValue(), 'Geblokkeerde invoer');
    assert.equal(await editor.getAttribute('contenteditable'), 'true');
    console.log('OK 422 herstel');
    await go();
    await editor.fill('Dubbelklik ' + run + name);
    await draft.evaluate((el) => {
      el.click();
      el.click();
    });
    await page.waitForURL((u) => u.searchParams.get('melding') === 'concept');
    assert.equal((await check()).filter((x) => x.body === 'Dubbelklik ' + run + name).length, 1);
    console.log('OK tweede directe klik');
  } finally {
    await browser.close();
  }
}
console.log('Aantal afwijkingen', findings.length);
if (findings.length) process.exitCode = 2;
