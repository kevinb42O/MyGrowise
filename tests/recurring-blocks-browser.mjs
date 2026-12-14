// Run only against the chosen MyGrowise environment. Disposable, unpublished
// practitioner with two linked online types, no bookings, external calendar, invitations or mail.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
const {chromium,webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.BLOCK_TEST_ORIGIN||'http://127.0.0.1:4386';
assert.ok(['http://127.0.0.1:4386','https://www.mygrowise.be'].includes(origin));
const db=new pg.Client({connectionString:process.env.SUPABASE_DB_URL,connectionTimeoutMillis:10000});
const admin=createClient(process.env.PUBLIC_SUPABASE_URL,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const q=(sql,args)=>db.query(sql,args);
const start=new Date(Date.now()+14*86400000);
start.setUTCDate(start.getUTCDate()+(8-start.getUTCDay())%7);
const date=i=>new Date(+start+86400000*i).toISOString().slice(0,10);
async function run(engine) {
 const mobile=engine===webkit;
 const browser=await engine.launch({headless:true,executablePath:mobile?process.env.WEBKIT_PATH:process.env.CHROME_PATH});
 const pid=randomUUID(),slug='qa-series-'+pid.slice(0,12),email=slug+'@example.invalid',password='QAtest-1!'+randomUUID();
 let user,phase='setup';
 const context=await browser.newContext({viewport:mobile?{width:393,height:860}:{width:1400,height:940},isMobile:mobile});
 context.setDefaultTimeout(30000);
 const page=await context.newPage();
 page.on('dialog',d=>d.accept());
 const errors=[];
 page.on('pageerror',e=>errors.push(e.name+' '+e.message.slice(0,95)));
 page.on('requestfailed',r=>{if(r.url().includes('/api/praktijk/blokkades')) console.log('Block request',phase,r.method(),r.failure()?.errorText)});
 const goto=async path=>{const r=await page.goto(origin+path,{waitUntil:'load'});assert.equal(r.status(),200);};
 const log=msg=>console.log(engine.name(),msg);
 const screenshot=async name=>{if(process.env.BLOCK_TEST_DIR)await page.screenshot({path:process.env.BLOCK_TEST_DIR+'/'+engine.name()+'-'+name+'.png',timeout:4500}).catch(()=>{});};
 const days=async()=> (await q("select original_day::text as day,to_char(starts_at at time zone 'Europe/Brussels','HH24:MI') as hour from availability_exceptions where practitioner_id=$1 and kind='unavailable' order by starts_at",[pid])).rows;
 const dialog=page.locator('dialog[open]');
 const form=dialog.locator('.block-editor');
 const submit=form.locator('button[type=submit]');
 const preview=async()=>{await submit.click();await form.locator('.block-preview').waitFor()};
 const save=async()=>{
   const refreshed=page.url().includes('/praktijk/beschikbaarheid')
     ? page.waitForResponse(r=>r.url().includes('/api/praktijk/blokkades?page=') && r.ok())
     : null;
   await submit.click();
   await dialog.waitFor({state:'hidden'});
   if(refreshed){
     const response=await refreshed;
     await response.finished();
     await list.getByText('Blokkades laden…').waitFor({state:'hidden'});
   }
 };
 const list=page.locator('[data-kind=block] .block-list');
 const roster=page.locator('[data-kind=roster] .block-list');
 const button=(container,name)=>container.getByRole('button',{name,exact:true});
 try {
  await goto('/praktijk/login?next=/praktijk/beschikbaarheid');
  const account=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:'Test herhaling'}});
  if(account.error)throw account.error;
  user=account.data.user.id;
  await q('begin');
  await q("delete from user_roles where user_id=$1 and role='customer'",[user]);
  await q("insert into user_roles(user_id,role) values($1,'practitioner')",[user]);
  await q("insert into practitioners(id,user_id,name,slug,active) values($1,$2,'Test herhaling',$3,false)",[pid,user,slug]);
  await q('insert into practitioner_settings(practitioner_id,requests_enabled) values($1,false)',[pid]);
  await q("insert into practitioner_appointment_types(practitioner_id,appointment_type_id,duration_minutes) select $1,id,45 from appointment_types where active and channel='online' order by id limit 2",[pid]);
  await q('commit');
  phase='login';
  await page.fill('input[name=email]',email);await page.fill('input[name=password]',password);
  await page.locator('.admin-login__form button[type=submit]').click();
  await page.waitForURL('**/praktijk/beschikbaarheid');
  await list.getByText('Geen geplande blokkades.').waitFor();
  phase='roster';
  const rosterRows=async()=> (await q("select roster,original_day::text as day from availability_exceptions where practitioner_id=$1 and roster is not null order by starts_at",[pid])).rows;
  await button(page,'Roosterblok toevoegen').click();
  await button(dialog,'Herhalend patroon').waitFor();
  await screenshot('choice');
  await button(dialog,'Herhalend patroon').click();
  await button(form,'Afspraaktypes selecteren').click();
  await form.locator('.roster-types input').nth(1).uncheck();
  await button(form,'Lijst sluiten').click();
  await form.getByLabel('Begindatum').fill(date(0));
  await form.getByRole('combobox',{name:'Elke',exact:true}).selectOption('2');
  await button(form,'woensdag').click();
  await form.getByLabel('Eindigt').selectOption('count');
  await form.getByLabel('Aantal keer',{exact:true}).fill('4');
  await form.getByLabel('Beschikbaar van').fill('09:00');
  await form.getByLabel('Tot',{exact:true}).fill('09:30');
  assert.ok(await submit.isDisabled());
  await form.getByLabel('Tot',{exact:true}).fill('17:00');
  await screenshot('roster');
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await preview();await save();
  const windows=await rosterRows();
  assert.deepEqual(windows.map(r=>r.day),[0,2,14,16].map(date));
  assert.ok(windows.every(r=>r.roster.location==='online'&&r.roster.offers.length===1));
  await button(roster,'Bekijk datums').click();
  await button(roster,'Wijzigen').first().click();
  await form.getByLabel('Beschikbaar van').fill('10:00');
  await preview();await save();
  assert.equal((await rosterRows()).length,4);
  await button(roster,'Bekijk datums').click();
  await button(roster,'Opheffen').first().click();
  await form.locator('select').first().selectOption('all');await preview();await save();
  assert.equal((await rosterRows()).length,0);
  log('PASS recurring roster with one offer, duration check, two weekdays, edit and removal');
  phase='one-time roster';
  await button(page,'Roosterblok toevoegen').click();
  await button(dialog,'Eenmalig roosterblok').click();
  await form.getByLabel('Datum',{exact:true}).fill(date(1));
  await preview();await save();
  assert.equal((await rosterRows())[0].roster.offers,null);
  await button(roster,'Opheffen').click();await preview();await save();
  assert.equal((await rosterRows()).length,0);
  log('PASS one-time roster with all offers');
  phase='create';
  await button(page,'Tijd blokkeren').click();
  await button(dialog,'Herhalend patroon').click();
  await form.locator('input[type=date]').first().fill(date(0));
  await form.locator('input[type=time]').first().fill('12:30');
  await form.locator('input[type=time]').last().fill('14:00');
  await form.getByLabel('Privénotitie',{exact:false}).fill('Test intern');
  await form.getByRole('combobox',{name:'Elke',exact:true}).selectOption('2');
  await form.getByLabel('Eindigt').selectOption('count');
  await form.getByLabel('Aantal keer',{exact:true}).fill('5');
  await preview();
  await screenshot('preview');
  assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
  await button(form,'Alle 5 datums tonen').click();
  await form.getByLabel('Overslaan').nth(2).check();
  await button(form,'4 momenten blokkeren').waitFor();
  await form.getByLabel('Privénotitie',{exact:false}).fill('Test intern gewijzigd');
  await preview();await button(form,'4 momenten blokkeren').waitFor();
  if (!mobile && origin.startsWith('http:')) {
    // Drop only the confirmation, after the server has saved it.
    await page.route('**/api/praktijk/blokkades',async route=>{
      const response=await route.fetch();
      if(response.status()!==200) return route.fulfill({response});
      await route.abort('failed');
    },{times:1});
    await form.evaluate(el=>{el.requestSubmit();el.requestSubmit()});
    await form.getByText('Geen bevestiging ontvangen.',{exact:false}).waitFor();
    assert.equal((await days()).length,4);
    log('PASS duplicate submit and lost confirmation');
  }
  await save();
  assert.deepEqual((await days()).map(x=>x.day),[0,14,42,56].map(date));
  log('PASS biweekly five dates, skip one, four stored');
  phase='edit in calendar';
  await goto('/praktijk/agenda?date='+date(0)+'&view=timeGridDay');
  const tile=page.locator('.fc-event.agenda-block').filter({hasText:'Niet beschikbaar'}).first();
  await tile.waitFor();
  await tile.click();await dialog.getByText('Elke 2 weken op maandag',{exact:false}).waitFor();await button(dialog,'Wijzigen').click();
  await form.locator('input[type=time]').first().fill('12:45');await preview();await save();
  assert.deepEqual((await days()).map(x=>x.hour),['12:45','12:30','12:30','12:30']);
  log('PASS calendar tile and isolated time change');
  phase='extend';
  await goto('/praktijk/beschikbaarheid');
  await button(list,'Verlengen').click();
  await form.getByLabel('Verlengen').selectOption('count');
  await form.getByLabel('Extra momenten').fill('2');await preview();
  assert.equal(await form.locator('li').count(),2);await save();
  assert.deepEqual((await days()).map(x=>x.day),[0,14,42,56,70,84].map(date));
  log('PASS extension without restoring skipped date');
  phase='second tab preview';
  const second=await context.newPage();
  await second.goto(origin+'/praktijk/beschikbaarheid');
  await button(second.locator('[data-kind=block]'),'Bekijk datums').click();
  await button(second,'Opheffen').first().click();
  const confirmSecond=second.locator('.block-editor button[type=submit]');
  await confirmSecond.click();await second.locator('.block-preview').waitFor();
  phase='scope following';
  await button(list,'Bekijk datums').click();
  await button(list,'Wijzigen').nth(1).click();
  await form.locator('select').first().selectOption('from');
  await form.locator('input[type=time]').first().fill('12:50');await preview();await save();
  assert.deepEqual((await days()).map(x=>x.hour),['12:45',...Array(5).fill('12:50')]);
  await list.locator('article').nth(1).waitFor();
  await screenshot('series');
  log('PASS split into two groups, previous exception preserved');
  phase='stale preview';
  await confirmSecond.click();
  await second.getByText('Deze reeks is intussen gewijzigd.',{exact:false}).waitFor();
  await second.close();
  assert.equal((await days()).length,6);
  log('PASS stale confirmation in another tab rejected');
  phase='remove';
  await button(list,'Bekijk datums').nth(1).click();
  await button(list,'Opheffen').first().click();await preview();await save();
  assert.equal((await days()).length,5);
  await button(list,'Bekijk datums').nth(1).click();
  await button(list,'Opheffen').first().click();
  await form.locator('select').first().selectOption('all');await preview();await save();
  assert.equal((await days()).length,1);
  log('PASS single removal and all future dates of the new series');
  phase='calendar roster';
  await goto('/praktijk/agenda?date='+date(7)+'&view=timeGridDay');
  await page.locator('.agenda-toolbar__create summary').click();
  await button(page.locator('.agenda-toolbar__create'),'Roosterblok toevoegen').click();
  await button(dialog,'Eenmalig roosterblok').click();
  assert.equal(await form.getByLabel('Datum',{exact:true}).inputValue(),date(7));
  await form.getByLabel('Beschikbaar van').fill('09:00');
  await form.getByLabel('Tot',{exact:true}).fill('11:00');
  await preview();await save();
  assert.equal((await rosterRows()).length,1);
  log('PASS adding a roster from the selected calendar day');
  phase='calendar create and conflict';
  await goto('/praktijk/agenda?date='+date(0)+'&view=timeGridDay');
  await tile.waitFor();
  await page.locator('.agenda-toolbar__create summary').click();
  await button(page.locator('.agenda-toolbar__create'),'Tijd blokkeren').click();
  await button(dialog,'Herhalend patroon').click();
  await form.getByLabel('Hele dag').check();
  await button(form,'Uitgebreid herhalen').click();
  await form.getByRole('combobox',{name:'Herhalen',exact:true}).selectOption('day');
  await form.getByLabel('Eindigt').selectOption('count');await form.getByLabel('Aantal keer',{exact:true}).fill('3');
  await preview();await form.getByText('Bestaande blokkade',{exact:true}).waitFor();
  assert.ok(await submit.isDisabled());
  await form.getByLabel('Overslaan').first().check();await button(form,'2 momenten blokkeren').waitFor();
  await save();assert.equal((await days()).length,3);

  log('PASS full day series, blocking conflict, explicit skip and save from agenda');
  phase='monthly';
  await goto('/praktijk/beschikbaarheid');
  await button(page,'Tijd blokkeren').click();
  await button(dialog,'Herhalend patroon').click();
  await form.locator('input[type=date]').first().fill(date(28));
  await form.getByLabel('Hele dag').check();
  await button(form,'Uitgebreid herhalen').click();
  await form.getByRole('combobox',{name:'Herhalen',exact:true}).selectOption('month');
  await form.getByLabel('Per maand').selectOption('last');
  await form.getByLabel('Eindigt').selectOption('count');
  await form.getByLabel('Aantal keer',{exact:true}).fill('3');
  await preview();await save();
  const added=(await days()).slice(-3);
  assert.ok(added.every(x=>new Date(x.day+'T12:00Z').getUTCDay()===1 && x.hour==='00:00' && new Date(Date.parse(x.day)+7*86400000).getUTCMonth()!==new Date(x.day).getUTCMonth()));
  log('PASS monthly last Monday');
  phase='one-time multi-day';
  await button(page,'Tijd blokkeren').click();
  await button(dialog,'Herhalend patroon').click();
  await button(dialog,'‹ Terug').click();
  await button(dialog,'Eenmalige blokkade').click();
  await form.locator('input[type=date]').first().fill(date(200));
  await form.getByLabel('Hele dag').check();
  await form.getByLabel('Meerdere dagen').check();
  await form.getByLabel('Laatste dag').fill(date(201));
  await preview();await save();
  assert.equal((await days()).length,7);
  const solo=await q("select starts_at at time zone 'Europe/Brussels' as start,ends_at at time zone 'Europe/Brussels' as finish from availability_exceptions where practitioner_id=$1 and series_id is null and roster is null",[pid]);
  assert.equal(solo.rowCount,1);
  assert.equal((solo.rows[0].finish-solo.rows[0].start)/3600000,48);
  const local=origin.startsWith('http:');
  if (local) {
    await page.route('**/api/praktijk/blokkades?id=*',route=>route.abort('failed'),{times:mobile?1:2});
  }
  await button(list,'Opheffen').click();
  if (local && !mobile) await button(dialog,'Opnieuw laden').click();
  await preview();await save();
  if (local) log(mobile?'PASS automatic read retry':'PASS manual retry after two failed reads');
  assert.equal((await days()).length,6);
  log('PASS standalone two-day block and removal');
  assert.ok(await page.locator('img[src="/images/logo-lelie.webp"]').first().evaluate(img=>img.complete && img.naturalWidth>0));
  assert.deepEqual(errors,[]);
 } catch(e) {
   await screenshot('failure');
   console.error('Failed at',phase,new URL(page.url()).pathname,e.name,e.code||'',String(e.message).replaceAll(email,'[test]').replaceAll(password,'[test]').slice(0,230),errors.slice(0,2));
   process.exitCode=1;
 } finally {
   await browser.close().catch(()=>{});
   await q('rollback');
   if(user){
    try {
      await q('delete from practitioner_appointment_types where practitioner_id=$1',[pid]);
      await q('delete from practitioners where id=$1 and user_id=$2 and slug=$3 and active=false',[pid,user,slug]);}
    finally {const result=await admin.auth.admin.deleteUser(user);if(result.error)throw result.error;}
    const left=await q(`select (select count(*) from practitioners where id=$1)+(select count(*) from availability_exceptions where practitioner_id=$1)+(select count(*) from practice_block_series where practitioner_id=$1)+(select count(*) from practice_block_receipts where practitioner_id=$1)+(select count(*) from profiles where id=$2) n`,[pid,user]);
    assert.equal(Number(left.rows[0].n),0);log('PASS test data removed');
   }
 }
}
await db.connect();
try {for(const engine of [chromium,webkit].filter(e=>!process.env.BLOCK_ENGINE || e.name()===process.env.BLOCK_ENGINE)){await run(engine); if(process.exitCode) break;}}
finally {await db.end()}
