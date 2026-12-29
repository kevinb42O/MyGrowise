// Run in a disposable copy against a local Astro server. All requests use synthetic data.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile, unlink} from 'node:fs/promises';
const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.AGENDA_TEST_ORIGIN || 'http://localhost:4321';
assert.ok(['localhost','127.0.0.1'].includes(new URL(origin).hostname));
const fixture = new URL('../src/pages/practice-admin-fixture.astro', import.meta.url);
await writeFile(fixture, `---
import AppointmentDetail from '../components/practice/AppointmentDetail.astro';
import BookingStatusAction from '../components/admin/BookingStatusAction.astro';
import AgendaClientPicker from '../components/admin/AgendaClientPicker';
import PrivacyRequestForm from '../components/admin/PrivacyRequestForm.astro';
import RecordBookings from '../components/records/RecordBookings.astro';
import {recordFixture} from '../../tests/fixtures/client-record-workspace';
import '../styles/admin.css';
import '../styles/practice-management.css';
import '../styles/practice-improvements.css';
if (!import.meta.env.DEV) return new Response(null,{status:404});
const view = Astro.url.searchParams.get('view');
const record = recordFixture(Astro.url);
const submitted = Astro.request.method === 'POST' ? Object.fromEntries(await Astro.request.formData()) : {};
const booking = {id:'test',client_name:'Test',starts_at:'2099-01-05T10:00:00Z',ends_at:'2099-01-05T11:00:00Z',status:'confirmed'};
const data = {submitted,booking,offers:[],mail:[],history:[],outcomeHistory:[],error:submitted.starts_at ? 'Dit tijdstip overlapt.' : '',initialStart:submitted.starts_at};
---
<html lang="nl"><head><meta name="viewport" content="width=device-width"/></head>
<body class="admin-body">
  {view === 'picker' && <form><AgendaClientPicker mode="admin" name="patient_id" client:only="react"/></form>}
  {view === 'appointment' && <AppointmentDetail data={data as any}/>}
  {view === 'actions' && [true,false].map(manager =>
    <BookingStatusAction booking={{id:'test',status:'confirmed',clientName:'Test',startsAt:booking.starts_at,endsAt:booking.ends_at}}
      canManagePractice={manager} selectedStatus="confirmed" page={2}/>)}
  {view === 'sessions' && <RecordBookings data={record}/>}
  {!view && <div id="privacy"><PrivacyRequestForm customerId="test" types={{access:'Inzage',correction:'Correctie'}}/></div>}
</body></html>
<style is:global>astro-dev-toolbar{display:none!important}</style>`,{flag:'wx'});
let browser;
try {
  browser = await chromium.launch({executablePath: process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.routeWebSocket(/.*/,socket=>socket.close());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const base = origin + '/practice-admin-fixture';
  let privacy = 'success';
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/sessiedata')) return route.fulfill({body:'test',headers:{'Content-Disposition':'attachment; filename="test.txt"'}});
    if (url.pathname === '/api/admin/privacy') return privacy === 'offline' ? route.abort() :
      route.fulfill({status:privacy === 'success' ? 200 : 503,json:{created:privacy === 'success'}});
    assert.equal(url.pathname, '/api/admin/agenda');
    const {page} = route.request().postDataJSON();
    const clients = Array.from({length:10}, (_,i) => {
      const id = String(10*page+i+1);
      return {id,name:'Anne Test '+id,email:'anne'+id+'@example.invalid'};
    });
    return route.fulfill({json:{clients,hasMore:!page}});
  });
  await page.goto(base+'?view=sessions');
  const from = page.locator('[name=van]'), to = page.locator('[name=tot]');
  const save = page.getByRole('button',{name:'Uitgevoerde sessiedata downloaden'});
  await page.locator('[name=status]').selectOption('confirmed');
  for (const [a,b] of [['',''],['2026-11-01',''],['','2026-11-30'],['2026-11-01','2026-11-30'],['2026-10-25','2026-10-25']]) {
    await from.fill(a);
    await to.fill(b);
    const [download] = await Promise.all([page.waitForEvent('download'),save.click()]);
    const query = new URL(download.url()).searchParams;
    assert.equal(query.get('van'),a);
    assert.equal(query.get('tot'),b);
  }
  await from.fill('2026-11-30');
  assert.equal(await to.evaluate(input=>input.checkValidity()),false);
  console.log('PASS export gebruikt de huidige datums en blokkeert een omgekeerde periode');

  await page.goto(base+'?view=appointment&opgeslagen=1&mail=sent');
  await page.getByText('Afspraak bijgewerkt.',{exact:false}).waitFor();
  await page.locator('[name=starts_at]').fill('2099-02-05T14:30');
  await page.getByRole('button',{name:'Verplaatsen',exact:true}).click();
  await page.getByRole('alert').waitFor();
  assert.doesNotMatch(await page.locator('body').innerText(),/Afspraak bijgewerkt|Aangeboden aan de maildienst/);
  assert.equal(await page.locator('[name=starts_at]').inputValue(),'2099-02-05T14:30');
  console.log('PASS mislukte verplaatsing bewaart het voorstel zonder vorige bevestiging');

  await page.goto(base+'?view=actions');
  assert.equal(await page.getByRole('link',{name:'Status beheren'}).getAttribute('href'),'/admin/afspraken/test');
  const nextStatus = page.getByRole('combobox');
  assert.equal(await nextStatus.inputValue(),'');
  assert.deepEqual(await nextStatus.locator('option').allTextContents(),['Kies een actie','Annuleren']);
  await nextStatus.selectOption('cancelled');
  const prompt = page.waitForEvent('dialog').then(dialog => dialog.dismiss());
  await Promise.all([prompt, page.getByRole('button',{name:'Opslaan'}).click()]);
  assert.equal(await nextStatus.inputValue(),'cancelled');
  console.log('PASS afspraakdetails voor de eigenaar en veilige statusacties voor support');

  for (privacy of ['success','failed','offline']) {
    await page.goto(base);
    await page.locator('[name=request_type]').selectOption('correction');
    await page.getByRole('button',{name:'Verzoek registreren'}).click();
    if (privacy === 'success') {
      await page.getByText('Verzoek geregistreerd.',{exact:false}).waitFor();
      assert.equal(new URL(page.url()).hash,'#privacy');
    } else {
      await page.getByRole('alert').waitFor();
      assert.equal(await page.locator('[name=request_type]').inputValue(),'correction');
      assert.equal(await page.locator('button[type=submit]').isDisabled(),true);
    }
  }
  console.log('PASS registratie privacyverzoek, weigering en onderbreking');

  for (const width of [1280,360]) {
    await page.setViewportSize({width,height:710});
    await page.goto(base+'?view=picker');
    const search = page.getByRole('combobox');
    await search.fill('Anne');
    const list = page.getByRole('listbox');
    await page.getByRole('option').first().waitFor();
    for (let i=0;i<8;i++) await search.press('ArrowDown');
    await search.press('ArrowUp');
    const active = page.locator('[role=option][aria-selected=true]');
    assert.match(await active.innerText(),/Anne Test 7/);
    assert.ok(await active.evaluate(row => {
      const box = row.getBoundingClientRect(), bounds = row.parentElement.getBoundingClientRect();
      return box.top >= bounds.top && box.bottom <= bounds.bottom;
    }));
    await list.evaluate(el=>el.scrollTop=0);
    await search.press('Enter');
    assert.equal(await page.locator('[name=patient_id]').inputValue(),'');
    await search.press('Enter');
    assert.equal(await page.locator('[name=patient_id]').inputValue(),'7');
    await page.getByRole('button',{name:'Wijzig'}).click();
    await page.getByRole('button',{name:'Volgende'}).click();
    await page.getByRole('option',{name:/Anne Test 11/}).waitFor();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('[name=patient_id]').inputValue(),'11');
    console.log('PASS zichtbare keuze bij navigatie en tweede pagina op',width);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await unlink(fixture);
}
