// All responses are synthetic. No Astro server, session or database required.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire, stripTypeScriptTypes} from 'node:module';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel: process.env.CHROME_CHANNEL || undefined});
const schedule = status => `<section class="workday-plan" data-view="today" data-actor="support">
  <button aria-pressed="true" data-view-choice="today">Vandaag</button>
  <div class="workday-schedule">${['a','b','c'].map(visit => `
    <div data-visit="${visit}">
      <a class="visit-person" href="/admin/boekingen?status=${visit === 'c' ? status : 'confirmed'}">Afspraak ${visit}</a>
    </div>`).join('')}
  </div>
</section>`;
try {
  const page = await browser.newPage();
  await page.clock.install();
  let status = 'confirmed';
  await page.route('**/*', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: `
      <main class="workday"><span data-greeting></span><span data-workday-date></span>
        <p data-plan-notice></p><button data-privacy><span></span></button>${schedule(status)}</main>
      <script type="module">import {setupWorkday} from '/scripts/workdaySchedule'; setupWorkday();</script>` });
    if (path === '/admin/dagplanning') return route.fulfill({ contentType: 'text/html', body: schedule(status) });
    if (path !== '/scripts/workdaySchedule' && path !== '/lib/brusselsTime') return route.abort();
    const source = readFileSync(new URL('../src' + path + '.ts', import.meta.url), 'utf8');
    return route.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(source) });
  });
  await page.goto('https://workday.invalid/');
  const link = page.locator('[data-visit="c"] .visit-person');
  await link.focus();
  for (status of ['confirmed','completed']) {
    const previous = await link.elementHandle();
    await page.clock.fastForward(60000);
    await previous.waitForElementState('hidden', {timeout: 3000});
    assert.equal(await link.getAttribute('href'), '/admin/boekingen?status=' + status);
    assert.ok(await link.evaluate(el => el === document.activeElement), 'Focus op afspraak c bij ' + status);
  }
  console.log('PASS focus bij drie gelijke bestemmingen en bij een gewijzigde boekingsstatus');
} finally {
  await browser.close();
}
