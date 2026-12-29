// Run against a local Astro dev server. Intercept every agenda read and write.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { writeFile, unlink } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.AGENDA_TEST_ORIGIN || 'http://localhost:4321';
const fixture = new URL('../src/pages/agenda-integrity-fixture.astro', import.meta.url);
const year = new Date().getFullYear() + 1;
const monday = new Date(Date.UTC(year, 0, 4));
monday.setUTCDate(4 - ((monday.getUTCDay()+6)%7));
const instant = (hours) => new Date(+monday + hours * 3600000).toISOString();
const slot = { id:'slot', source:'availability', title:'Intake', kind:'availability', color:'#176457',
  startsAt:instant(12), endsAt:instant(13), offerIds:['intake'] };
const saturday = {id:'weekend', title:'Zaterdag Test', source:'mygrowise', kind:'appointment',
  startsAt:instant(130), endsAt:instant(130.5), status:'confirmed', color:'#176457'};
const person = {id:'one',name:'Lina Test',email:'one@example.invalid'};
let browser;
await writeFile(fixture,`---
import UnifiedAgenda from '../components/admin/UnifiedAgenda';
import AgendaClientPicker from '../components/admin/AgendaClientPicker';
import '../styles/admin.css';
import '../styles/practice-management.css';
import '../styles/practice-improvements.css';
import '../styles/agenda-workspace.css';
if (!import.meta.env.DEV) return new Response(null,{status:404});
---
<html lang="nl"><head><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
<body class="admin-body agenda-workspace"><div class="agenda-page">
{Astro.url.searchParams.has('picker') ? <form><AgendaClientPicker mode="admin" name="patient_id" initial={${JSON.stringify(person)}} client:only="react"/></form> :
<UnifiedAgenda mode="practice" preferenceKey="fixture" client:only="react"/>}
</div></body></html>`,{flag:'wx'});
try {
  browser = await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const page = await browser.newPage({ viewport:{ width:1280, height:720 } });
  page.setDefaultTimeout(15000);
  const writes = [], errors = [];
  let overlaps = 0;
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/api/**', route => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    if (req.method() === 'POST') {
      const body = req.postDataJSON();
      if (body.action === 'clients') return route.fulfill({json:{clients:body.q === 'unknown' ? [] : [person],hasMore:false}});
      writes.push(body);
      return route.fulfill({json:{}});
    }
    if (params.has('offers')) return route.fulfill({json:{offers:[
      {id:'intake',practitionerId:'p',practitionerName:'Virginie',duration:60,name:'Intake',location:'Praktijk'},
      {id:'coaching',practitionerId:'p',practitionerName:'Virginie',duration:90,name:'Coaching',location:'Praktijk'},
    ]}});
    const events = overlaps ? Array.from({length:overlaps}, (_,index)=>({
      ...saturday, id:'conflict-'+index, title:'Lina Test '+index, startsAt:instant(9), endsAt:instant(10), conflict:true,
    })) : [slot,saturday].filter(x => Date.parse(x.startsAt) < Date.parse(params.get('to')));
    return route.fulfill({json:{events}});
  });
  const base = origin + '/agenda-integrity-fixture';
  await page.goto(base+'?date='+instant(0).slice(0,10)+'&view=timeGridWeek');
  await page.getByText('Toon weekend',{exact:true}).click();
  await page.getByText(saturday.title,{exact:true}).waitFor();
  await page.locator('.agenda-toolbar__create summary').click();
  await page.getByText(/Eerst vrij/).click();
  await page.getByRole('button',{name:'Cliëntafspraak plannen'}).click();
  await page.getByText(/De cliënt kan deze afspraak ook online boeken/).waitFor();
  assert.equal(await page.locator('select:has(option[value=intake])').inputValue(),'intake');
  const search = page.getByLabel('Zoek cliënt',{exact:true});
  await search.fill('Lina');
  await page.getByRole('option',{name:/Lina/}).click();
  await page.getByRole('button',{name:'Bestaande cliënt',exact:true}).click();
  await page.getByRole('button',{name:'Wijzig',exact:true}).click();
  await search.fill('unknown');
  await page.getByText('Geen cliënten gevonden.').waitFor();
  await page.getByRole('button',{name:'Inplannen'}).click();
  assert.equal(writes.length,0);
  await search.fill('Lina');
  await page.getByRole('option',{name:/Lina/}).waitFor();
  await search.press('ArrowDown');
  await search.press('Enter');
  await page.getByRole('button',{name:'Inplannen'}).click();
  await page.locator('[role=dialog]').waitFor({state:'hidden'});
  assert.equal(writes.length,1);
  assert.equal(writes[0].patientId,person.id);
  assert.equal(writes[0].offerId,'intake');
  assert.equal(writes[0].startsAt,slot.startsAt);
  await page.getByRole('button',{name:'Maand',exact:true}).click();
  await page.locator('.fc-dayGridMonth-view').waitFor();
  assert.doesNotMatch((await page.locator('.fc-col-header-cell').allTextContents()).join(''),/\d/);
  await page.goto(base+'?picker=1');
  const hidden = page.locator('input[name=patient_id]');
  assert.equal(await hidden.inputValue(),person.id);
  await page.getByRole('button',{name:'Bestaande cliënt',exact:true}).click();
  await page.getByRole('button',{name:'Wijzig',exact:true}).click();
  await search.fill('unknown');
  assert.equal(await hidden.inputValue(),'');
  assert.equal(await page.locator('form').evaluate(form=>form.checkValidity()),false);
  for (overlaps of [2,3]) {
    await page.setViewportSize({width:1024,height:820});
    await page.goto(base+'?date='+instant(0).slice(0,10)+'&view=timeGridWeek');
    const cards = page.locator('.fc-timegrid-event.agenda-event-conflict');
    await cards.first().waitFor();
    assert.equal(await cards.count(),2);
    if (overlaps===3) {
      const more = await page.locator('.fc-timegrid-more-link').first().boundingBox();
      const rightEdge = await cards.evaluateAll(rows=>Math.max(...rows.map(row=>row.getBoundingClientRect().right)));
      assert.ok(more && rightEdge <= more.x, 'de +1-knop bedekt de tweede afspraak');
    }
    assert.equal(await cards.locator('em:visible').count(),0);
    assert.match(await cards.first().innerText(),/Lina Test/);
    assert.match(await cards.first().innerText(),/10:00/);
    assert.match(await cards.first().getAttribute('aria-label'), /Overlap/);
    await cards.first().click();
    await page.getByText('Dit moment is al deels bezet.').waitFor();
  }
  console.log('PASS: narrow rows keep the name and time with two and three overlapping appointments');
  assert.deepEqual(errors,[]);
  console.log('PASS: logical week, month headers, suggested offer, stale selection, keyboard reselection and native client ID');
} finally {
  await browser?.close();
  await unlink(fixture);
}
