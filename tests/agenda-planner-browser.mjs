// Local dev fixture only. Every API read and write is intercepted.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile, unlink } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.AGENDA_TEST_ORIGIN || 'http://localhost:4321';
const fixture = new URL('../src/pages/agenda-planner-fixture.astro', import.meta.url);
const client = { id: '11111111-1111-4111-8111-111111111111', name: 'Lina Test', email: 'lina@example.invalid' };
const practitionerId = '22222222-2222-4222-8222-222222222222';
const stamp = (day, hour) => new Date(Date.UTC(2027,0,day,hour)).toISOString();
const slot = (day, hour) => ({ startsAt:stamp(day,hour), endsAt:stamp(day,hour+1) });
const offer = { id:'session', name:'Opvolging', duration:60, practitionerId, practitionerName:'Roos', location:'Gent' };
const original = { id:'original', ...slot(4,8), title:client.name, patientId:client.id, practitionerId, offerId:offer.id,
  revision:stamp(2,8), source:'mygrowise', kind:'appointment', status:'confirmed', editable:false, color:'#326b9e', location:'Gent' };
let browser;
await writeFile(fixture,`---
export const prerender=false;
import UnifiedAgenda from '../components/admin/UnifiedAgenda';
import '../styles/admin.css';
import '../styles/practice-management.css';
import '../styles/practice-improvements.css';
import '../styles/agenda-workspace.css';
if(!import.meta.env.DEV)return new Response(null,{status:404});
---
<html lang="nl"><head><meta name="viewport" content="width=device-width, initial-scale=1"/>
<style is:global>astro-dev-toolbar{display:none!important}</style></head>
<body class="admin-body agenda-workspace"><div class="agenda-page"><UnifiedAgenda mode={Astro.url.searchParams.has('admin') ? 'admin' : 'practice'} client:only="react"/></div></body></html>`,{flag:'wx'});
try {
  browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  for (const admin of [false,true]) {
    const page = await browser.newPage({viewport:admin ? {width:1366,height:768} : {width:390,height:844}, hasTouch:!admin, timezoneId:'Europe/Brussels'});
    await page.clock.setFixedTime(new Date(stamp(4,7)));
    page.setDefaultTimeout(7500);
    const errors = [], writes = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    await page.route('**/api/**', route => {
      const request = route.request(), url = new URL(request.url());
      const send = (json,status=200) => route.fulfill({ json,status });
      if (request.method()==='POST') {
        const body = request.postDataJSON();
        if (body.action==='followup') {
          assert.equal(body.bookingId || body.patientId, admin ? 'original' : client.id);
          return send({client, practitionerId, offerId:offer.id, after:original.endsAt});
        }
        writes.push({body, path:url.pathname});
        if(writes.length===1)return send({error:'Moment intussen bezet.'},409);
        return send({ok:true,id:'new',mail:'pending'});
      }
      if(url.searchParams.has('offers'))return send({offers:[offer]});
      if(url.searchParams.has('offer'))return send({slots:[...(!writes.length ? [slot(4,12)] : []), slot(5,10),slot(6,16),slot(11,12)]});
      return send({events:[original],practitioners:[{id:practitionerId,name:'Roos',active:true}]});
    });
    const button = name => page.getByRole('button',{name,exact:true});
    const url = origin + '/agenda-planner-fixture?date=2027-01-04&view=' + (admin?'timeGridWeek&admin':'timeGridDay#vervolg=client/'+client.id);
    await page.goto(url);
    if(admin){
      await page.locator('.fc-timegrid-event').first().click();
      await button('Vervolgafspraak plannen').click();
    }
    const panel = page.locator('.agenda-panel');
    await panel.getByText(client.name,{exact:true}).waitFor();
    assert.equal(new URL(page.url()).hash,'');
    await page.locator('.agenda-option').first().waitFor();
    assert.equal(await page.locator('.agenda-option').count(),3);
    await panel.getByText('Zoekvoorkeuren').click();
    await button('+1 week').click();
    assert.equal(await panel.getByLabel('Vanaf',{exact:true}).inputValue(),'2027-01-11');
    assert.equal(await page.locator('.agenda-option').count(),1);
    await button('Voorkeuren wissen').click();
    await panel.getByLabel('Dagdeel').selectOption('evening');
    assert.equal(await page.locator('.agenda-option').count(),1);
    await button('Voorkeuren wissen').click();
    await panel.getByText('Zoekvoorkeuren').click();
    if(admin) await page.locator('.fc-timegrid-event.agenda-suggestion').first().click();
    else {
      await button('Agenda').tap();
      await page.locator('.fc-timegrid-event.agenda-suggestion').first().tap();
    }
    await button('Inplannen').click();
    await panel.getByText('Moment intussen bezet.').waitFor();
    assert.equal(writes[0].body.patientId,client.id);
    assert.equal(writes[0].body.startsAt,stamp(4,12));
    await panel.getByText('11:00 – 12:00',{exact:true}).click();
    await button('Inplannen').click();
    await page.getByText(/Afspraak ingepland/).waitFor();
    assert.equal(writes.length,2);
    assert.equal(writes[1].path,admin ? '/api/admin/practice/agenda' : '/api/praktijk/agenda');
    assert.equal(writes[1].body.offerId,offer.id);
    assert.equal(writes[1].body.patientId,client.id);
    assert.equal(writes[1].body.startsAt,stamp(5,10));
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log('PASS: follow-up entry, booking context, filtered choices, calendar selection, mobile sheet, conflict recovery and scoped submissions.');
} finally {
  await browser?.close();
  await unlink(fixture);
}
