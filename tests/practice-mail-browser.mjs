// Run with PLAYWRIGHT_MODULE pointing at Playwright. Isolated dev server with no project .env,
// synthetic Supabase responses, real appointment and mail routes and local Nodemailer stream delivery.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile,cp,rm,symlink,mkdtemp} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn} from 'node:child_process';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const root = await mkdtemp(join(tmpdir(),'mygrowise-mail-'));
const output = resolve('output/practice-mail');
const owner = '11111111-1111-4111-8111-111111111111';
const patient = {id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',email:'anne.sophie@example.invalid',status:'active',full_name:'Anne-Sophie Test'};
const therapist = {id:'44444444-4444-4444-8444-444444444444',name:'Virginie',user_id:owner,active:true,slug:'virginie'};
const lou = {id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',full_name:'Lou Test',status:'active',email:'lou.new@example.invalid'};
const first = {id:'22222222-2222-4222-8222-222222222222',client_name:'Lou Test',client_email:'lou@example.invalid',
  starts_at:'2026-11-23T09:00:00+00:00',ends_at:'2026-11-23T10:00:00+00:00',updated_at:'2026-11-23T10:00:00+00:00',
  status:'confirmed',no_show_billing:'unreviewed',appointment_name:'Gesprek',practitioner_id:therapist.id,practitioners:therapist,
  patient_id:lou.id,patients:lou};
const second = {...first,id:'33333333-3333-4333-8333-333333333333'};
let booking=first;
const receipts = [], errors = [];
const stub = createServer(async (req,res)=>{
  const {pathname,searchParams:q}=new URL(req.url,'http://localhost');
  const chunks=[];for await (const chunk of req) chunks.push(chunk);
  const body=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null;
  const json=value=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(value))};
  switch(pathname) {
    case '/auth/v1/user': return json({id:owner,user_metadata:{full_name:'Virginie Test'},email:'staff@example.invalid',email_confirmed_at:'2026-01-01'});
    case '/rest/v1/user_roles': return json([{role:'super_admin'}]);
    case '/rest/v1/practitioners': return json(q.get('id')==='eq.'+therapist.id?[therapist]:[]);
    case '/rest/v1/patients': return json([patient,lou].filter(r=>q.get('id')==='eq.'+r.id));
    case '/rest/v1/bookings': return json([first,second].filter(r=>q.get('id')==='eq.'+r.id));
    case '/rest/v1/booking_schedule_events':
    case '/rest/v1/booking_mail_jobs':
    case '/rest/v1/security_audit_log': return json(req.method==='GET'?[]:{});
    case '/rest/v1/rpc/agenda_staff_booking_change':
    case '/rest/v1/rpc/register_booking_outcome': {
      const completed=pathname.endsWith('agenda_staff_booking_change');
      if(req.method!=='POST' || body.p_actor!==owner || body.p_booking!==booking.id || body.p_revision!==booking.updated_at ||
        (completed ? body.p_practitioner!==therapist.id || body.p_status!=='completed' : !['cancelled','no_show'].includes(body.p_status))){
        errors.push('Incorrect booking change '+pathname);res.statusCode=400;return json({});
      }
      Object.assign(booking,{status:body.p_status,no_show_billing:body.p_billing??'unreviewed',
        cancellation_category:body.p_category??'unknown',updated_at:new Date().toISOString()});
      return json({});
    }
    case '/rest/v1/practice_mail_receipts': {
      if(req.method==='PATCH') {
        const row=receipts.find(r=>'eq.'+r.id===q.get('id'));
        if(!row){res.statusCode=404;return json({})}
        Object.assign(row,body);return json({id:row.id});
      }
      return json(receipts.filter(r=>'eq.'+r.kind===q.get('kind') && 'eq.'+r.target===q.get('target_id')
        && (!q.has('request_key') || ('eq.'+r.key===q.get('request_key') && 'eq.'+owner===q.get('actor_id')))).slice(-1));
    }
    case '/rest/v1/rpc/claim_practice_mail': {
      const row=receipts.find(r=>r.key===body.p_request || (r.kind==='payment' && r.target===body.p_target && r.status!=='failed'));
      if(row)return json({...row,claimed:false});
      const claim={id:randomUUID(),target:body.p_target,kind:body.p_kind,key:body.p_request,status:'sending',changed_at:new Date().toISOString()};
      receipts.push(claim);
      return json({...claim,claimed:true});
    }
    default: errors.push('Unexpected request '+pathname);res.statusCode=404;return json({});
  }
});
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port};
let browser,dev,log='',page;
try {
  const mockPort=await listen(stub);
  const tmp=createServer();const port=await listen(tmp);tmp.close();
  const origin='http://127.0.0.1:'+port;
  const bookingPath=()=>'/api/admin/practice/betalingsverzoek/'+booking.id;
  const mailPath='/api/admin/clienten/'+patient.id+'/mail';
  await mkdir(output,{recursive:true});
  await symlink(resolve('node_modules'),join(root,'node_modules'),'dir');
  for(const item of ['src','data','tests/fixtures','package.json','tsconfig.json','astro.config.mjs'])
    await cp(resolve(item),join(root,item),{recursive:true});
  await mkdir(join(root,'output'));
  await writeFile(join(root,'src/pages/mail-qa.astro'),`---
import ClientRecord from '../components/records/ClientRecord.astro';
import {recordFixture} from '../../tests/fixtures/client-record-workspace';
import {captureMail} from '../lib/commerce/websiteMail';
if (!captureMail() || !import.meta.env.PUBLIC_SUPABASE_URL.startsWith('http://127.0.0.1:')) throw Error('refuse nonlocal configuration');
const data=recordFixture(Astro.url);
data.user.name='Virginie Test';
Astro.locals.currentUser=Astro.locals.adminUser=data.user;
---
<ClientRecord data={data}/>
<style is:global>astro-dev-toolbar{display:none!important}</style>`);
  dev=spawn(process.execPath,[resolve('node_modules/astro/bin/astro.mjs'),'dev','--host','127.0.0.1','--port',String(port)],{
    cwd:root,env:{PATH:process.env.PATH,HOME:root,NODE_ENV:'development',ASTRO_TELEMETRY_DISABLED:'1',
      PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+mockPort,SUPABASE_SECRET_KEY:'synthetic',PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic',
      WEBSITE_MAIL_MODE:'capture',SUPPORT_FROM_EMAIL:'praktijk@example.invalid',WISE_ACCOUNT_NAME:'Test BV',WISE_IBAN:'BE68539007547034'},
    stdio:['ignore','pipe','pipe']});
  dev.stdout.on('data',s=>log+=s);dev.stderr.on('data',s=>log+=s);
  for(let i=0;i<100;i++){
    try {const test=await fetch(origin+'/mail-qa');if(!test.ok)throw Error('fixture returned '+test.status);break}
    catch(e){if(i===99 || dev.exitCode!==null || !e.cause)throw e;await new Promise(r=>setTimeout(r,200))}
  }
  browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({locale:'nl-BE',timezoneId:'Europe/Brussels'});
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.origin!==origin)return r.abort();
    if(u.pathname.startsWith('/api/') && ![mailPath,bookingPath()].includes(u.pathname))return r.fulfill({json:{notifications:[],results:[],items:[],unreadCount:0}});
    return r.continue();
  });
  assert.equal((await context.request.post(origin+mailPath,{data:{}})).status(),401);
  const token='test.'+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+600})).toString('base64url')+'.test';
  await context.addCookies([{name:'mg_session',value:token,url:origin}]);
  assert.equal((await context.request.post(origin+bookingPath(),{headers:{origin:'https://example.invalid'},data:{}})).status(),403);
  page=await context.newPage();page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  const el=sel=>page.locator(sel);
  const go=async(query='')=>{await page.goto(origin+'/mail-qa'+query);await el('.admin-body').waitFor()};
  const shot=async(name)=>page.screenshot({path:join(output,name+'.png')});
  const fits=async(sel)=>assert.ok(await el(sel).evaluate(e=>e.scrollWidth<=e.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1),'Overflow '+sel);
  const messages=async()=>JSON.parse('['+(await readFile(join(root,'output/mail-test/messages.jsonl'),'utf8')).trim().split('\n').join(',')+']');
  await go('?archived');assert.equal(await el('[data-open-mail]').count(),0);
  await go('?readonly');assert.equal(await el('[data-open-mail]').count(),0);
  // An open note and a closed mail draft must both survive cancellation and a rejected save.
  await go('?verslag=nieuw');
  await el('[data-note-form] input[name=title]').fill('Testverslag');
  const editor=el('[data-note-form] [contenteditable=true]');
  await editor.fill('Mijn conceptverslag');
  await el('[data-open-mail]').click();
  await el('dialog [name=subject]').fill('Mijn mailconcept');
  await page.keyboard.press('Escape');
  let notePosts=0;
  await page.route('**/record-workspace-fixture/**',r=>++notePosts===1
    ?r.fulfill({status:422,json:{error:'Opslaan mislukt.'}})
    :r.fulfill({json:{location:'/mail-qa?melding=concept'}}));
  const prompts=[];
  const confirmSave=dialog=>{
    prompts.push([dialog.type(),dialog.message()]);
    return prompts.length===1?dialog.dismiss():dialog.accept();
  };
  page.on('dialog',confirmSave);
  const draft=el('[data-note-form] button[value=draft]');
  await draft.click();
  assert.equal(notePosts,0);assert.match(prompts[0][1],/mail/);
  await draft.click();await el('[data-note-status][role=alert]').waitFor();
  assert.equal(await draft.isEnabled(),true);
  assert.equal(await editor.innerText(),'Mijn conceptverslag');
  await el('[data-open-mail]').click();
  assert.equal(await el('dialog [name=subject]').inputValue(),'Mijn mailconcept');
  await page.keyboard.press('Escape');
  await draft.click();await page.waitForURL(origin+'/mail-qa?melding=concept');
  page.off('dialog',confirmSave);
  assert.equal(notePosts,2);
  assert.deepEqual(prompts.map(([type])=>type),['confirm','confirm','confirm']);
  assert.equal(receipts.length,0);
  const saveBooking=async(name,status)=>{
    const count=(await messages()).length;
    const [post]=await Promise.all([
      page.waitForResponse(r=>new URL(r.url()).pathname==='/admin/afspraken/'+booking.id && r.request().method()==='POST'),
      page.getByRole('button',{name,exact:true}).click()
    ]);
    assert.equal(post.status(),303);
    await el('.practice-alert[role=status]').filter({hasText:'Afspraak bijgewerkt.'}).waitFor();
    assert.equal(new URL(page.url()).searchParams.has('mail'),false);
    assert.equal(booking.status,status);
    assert.equal((await messages()).length,count,'Recording an outcome must not send mail');
  };
  for(const width of [1366,390,320]){
    const mobile=width<500;
    await page.setViewportSize({width,height:mobile?800:900});
    await go();
    await el('[data-open-mail]').click();
    const modal=el('dialog.record-mail__dialog');
    await modal.waitFor();await fits('dialog.record-mail__dialog');
    await el('dialog [name=subject]').fill('Praktische informatie');
    await el('dialog [name=body]').fill('Dag Anne-Sophie,\n\nHierbij de routebeschrijving. Tot binnenkort!');
    await page.keyboard.press('Escape');
    await el('[data-open-mail]').click();
    assert.match(await el('dialog [name=body]').inputValue(),/routebeschrijving/);
    const file=el('dialog input[type=file]');
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const attach={name:'Afbeelding.png',mimeType:'image/png',buffer:png};
    await file.setInputFiles({...attach,buffer:Buffer.alloc(3000001)});
    assert.match(await el('[data-mail-error]').textContent(),/3 MB/);
    await file.setInputFiles([attach,attach,attach,attach]);assert.match(await el('[data-mail-error]').textContent(),/maximaal drie/);
    await file.setInputFiles(attach);await fits('dialog.record-mail__dialog');
    await shot('dossier-'+width);
    await el('[data-review]').click();await el('[data-mail-preview]').waitFor();await fits('dialog.record-mail__dialog');
    await el('[data-edit]').click();await el('[data-review]').click();
    await shot('controle-'+width);
    if(!mobile){
      const initial=patient.email;patient.email='changed@example.invalid';
      await el('[data-send]').click();await el('[data-mail-error]').filter({hasText:'gewijzigd'}).waitFor();
      assert.equal(receipts.length,0);patient.email=initial;
    }
    const before=receipts.length;
    let interrupted;
    const checkRecord=page.getByRole('button',{name:'Status controleren'});
    if(width===390) {
      // The upload never reached the server. An earlier receipt from this dossier must not count.
      await page.route(origin+mailPath,r=>{interrupted=r.request().postDataBuffer();return r.abort()}, {times:1});
      await el('[data-send]').click();
      await checkRecord.click();
      await el('[data-mail-error]').filter({hasText:'nog geen verzending'}).waitFor();
      await el('[data-edit]').click();
      assert.match(await el('dialog [name=body]').inputValue(),/routebeschrijving/);
      assert.match(await el('dialog ul').innerText(),/Afbeelding.png/);
      await el('[data-review]').click();
      assert.equal(receipts.length,before);
    }
    if(width===320) {
      // Delivery succeeded but the browser lost the response. A status check must only read.
      await page.route(origin+mailPath,async r=>{await r.fetch();return r.abort()}, {times:1});
    }
    await el('[data-send]').evaluate(btn=>{btn.click();btn.click()});
    if(width===320){
      await checkRecord.waitFor();
      const current=receipts.at(-1);
      assert.equal(current.status,'sent');
      current.status='unknown';
      const request=page.waitForRequest(r=>r.url()===origin+mailPath);
      await checkRecord.click();
      const payload=(await request).postData();
      assert.match(payload,/name="operation"\s+status/);
      assert.doesNotMatch(payload,/name="(?:body|subject|attachments|expectedEmail)"/);
      await el('[data-mail-error]').filter({hasText:'Vraag de ontvanger'}).waitFor();
      assert.equal(await el('[data-edit]').isVisible(),false);
      assert.equal(receipts.length,before+1);
      await fits('dialog.record-mail__dialog');
      current.status='sent';
      await checkRecord.click();
    }
    await modal.waitFor({state:"hidden"});
    await el('[data-mail-receipt][data-status=sent]').waitFor();
    assert.equal(receipts.length,before+1);
    if(interrupted)assert.ok(interrupted.includes(receipts.at(-1).key),'Keep the same request key after network interruption');
    const last=(await messages()).at(-1);
    assert.equal(last.to,patient.email);assert.equal(last.replyTo,'praktijk@example.invalid');
    assert.match(last.mime,/filename=Afbeelding.png/);assert.ok(last.mime.replace(/\s/g,'').includes(png.toString('base64')));
    await page.reload();await el('[data-mail-receipt][data-status=sent]').waitFor();
    if(width===320)continue;
    booking=mobile?second:first;
    const count=(await messages()).length;
    const detail=await page.goto(origin+'/admin/afspraken/'+booking.id);
    assert.equal(detail.status(),200);
    assert.match(await el('.practice-kv').innerText(),/Bevestigd/);
    const link=name=>page.getByRole('link',{name,exact:true}).getAttribute('href');
    assert.equal(await link('Cliëntendossier openen'),'/admin/clienten/'+lou.id);
    assert.equal(await link('Verslag schrijven'),'/admin/clienten/'+lou.id+'?boeking='+booking.id+'#nieuw-verslag');
    assert.equal(await link('Vervolgafspraak plannen'),'/admin/agenda#vervolg=afspraak/'+booking.id);
    const pay=el('[data-payment-request]');
    assert.equal(await pay.count(),0);
    const outcome=el('[data-outcome-form] select[name=status]');
    if(mobile){
      await outcome.selectOption({label:'Niet verschenen'});
      const billing=el('[data-outcome-form] select[name=billing]');
      await billing.selectOption('not_invoiced');
      await saveBooking('Afwezigheid opslaan zonder e-mail','no_show');
      assert.match(await el('.practice-kv').innerText(),/niet gefactureerd/);
      assert.equal(await pay.locator('form').count(),0);
      await billing.selectOption('unreviewed');
      await saveBooking('Afwezigheid opslaan zonder e-mail','no_show');
      assert.match(await el('.practice-kv').innerText(),/facturatie te beoordelen/);
    }else{
      await saveBooking('Als uitgevoerd registreren','completed');
      assert.match(await el('.practice-kv').innerText(),/Afgerond/);
    }
    await pay.locator('summary').click();
    assert.match(await pay.innerText(),/huidige e-mailadres uit het dossier/);
    assert.match(await pay.innerText(),/lou.new@example.invalid/);
    const amount=pay.locator('[name=amount]'), reference=pay.locator('[name=reference]'), approval=pay.locator('[name=confirmed]');
    const send=pay.locator('button[type=submit]'), key=pay.locator('[name=requestKey]');
    const check=pay.locator('[data-payment-check]'), paymentError=pay.locator('[data-payment-error]');
    const confirm=async()=>{
      await amount.fill('60,00');await reference.fill('MG-2026-0003');await approval.check();
    };
    const checkStatus=async()=>{
      const returnPath=new URL(page.url()).searchParams.get('return');
      const [read]=await Promise.all([
        page.waitForResponse(r=>r.request().isNavigationRequest() && new URL(r.url()).pathname==='/admin/afspraken/'+booking.id),
        check.click(),
      ]);
      assert.equal(read.request().method(),'GET');
      assert.equal(new URL(page.url()).hash,'#betalingsverzoek');
      assert.equal(new URL(page.url()).searchParams.get('return'),returnPath);
    };
    const endpoint=origin+bookingPath();
    if(!mobile){
      await page.clock.install();
      const at=new Date().toISOString();
      const cases=[
        {status:400,json:{error:'Controleer het bedrag.'},message:/bedrag/,retry:true},
        {json:{status:'failed',at},message:/mislukt/,retry:true},
        {status:401,json:{error:'Niet aangemeld.'},message:/niet meer aangemeld/,action:'Opnieuw aanmelden'},
        {status:403,json:{error:'Geen toegang.'},message:/geen toegang/,action:'Afspraak opnieuw openen'},
        {status:409,json:{error:'Gewijzigd.'},message:/gewijzigd/,action:'Afspraak opnieuw openen'},
        {status:503,json:{error:'De verzending kon niet worden bevestigd.'},message:/niet worden bevestigd/},
        {status:503,body:'Tijdelijk niet bereikbaar',message:/kan al verstuurd zijn/},
        {json:{status:'failed',at:null},message:/kan al verstuurd zijn/},
        {json:{status:'sending',at},message:/gestart/},
        {json:{status:'unknown',at},message:/geblokkeerd/},
        {timeout:true,message:/45 seconden/},
      ];
      for (const {message,retry,action,timeout,...response} of cases) {
        await confirm();
        const requestKey=await key.inputValue();
        let attempts=0, stalled;
        await page.route(endpoint,route=>{
          attempts++;
          if(timeout){stalled=route;return;}
          return route.fulfill(response);
        });
        const request=page.waitForRequest(endpoint);
        await send.evaluate(button=>{button.click();button.click()});
        assert.equal((await request).postDataJSON().requestKey,requestKey);
        if(timeout){
          assert.equal(await send.isDisabled(),true);
          await page.clock.fastForward(45_001);
        }
        const notice=response.json?.status&&response.json.at ? pay.locator('[data-payment-status]') : paymentError;
        await notice.filter({hasText:message}).waitFor();
        if(stalled)await stalled.abort().catch(()=>{});
        assert.equal(await pay.locator('form').getAttribute('aria-busy'),null);
        assert.equal(await approval.isChecked(),false);
        assert.equal(await send.isEnabled(),!!retry);
        assert.equal(await key.inputValue()!==requestKey,response.json?.status==='failed' && !!response.json.at);
        assert.equal(await check.isVisible(),!retry);
        if(retry){
          assert.equal(await amount.inputValue(),'60,00');
        }else{
          assert.equal(await check.innerText(),action||'Verzendstatus controleren');
          await pay.locator('form').evaluate(form=>form.requestSubmit());
          if(['sending','unknown'].includes(response.json?.status)){
            const row={target:booking.id,kind:'payment',key:requestKey,status:response.json.status,changed_at:at};
            receipts.push(row);
            await checkStatus();
            await pay.locator('[data-payment-status]').filter({hasText:message}).waitFor();
            assert.equal(await pay.locator('form').count(),0);
            assert.equal(receipts.pop(),row);
          }
          await checkStatus();
          await pay.locator('summary').click();
        }
        await page.unroute(endpoint);
        assert.equal(attempts,1,'A status check must never replay a payment POST');
      }
      console.log('Payment validation, confirmed failure, expired session, conflicts, outages, uncertain receipts and timeout OK');
    }
    await amount.fill('0');assert.equal(await amount.evaluate(e=>e.validity.valid),false);
    await amount.fill('70,50');await reference.fill('MG-2026-0003');await approval.check();
    await amount.fill('60,00');assert.equal(await approval.isChecked(),false);await approval.check();
    await fits('[data-payment-request]');await pay.scrollIntoViewIfNeeded();
    const viewport=page.viewportSize();
    await page.setViewportSize({width,height:mobile?1580:1200});
    await pay.evaluate(e=>e.scrollIntoView({block:'center'}));
    await pay.screenshot({path:join(output,'betaal-'+width+'.png')});
    await page.setViewportSize(viewport);
    assert.equal((await messages()).length,count,'No mail before submitting payment');
    assert.equal(receipts.some(r=>r.target===booking.id),false);
    // Drop the reply *after* local delivery. Reading the receipt must not submit another request.
    let mobilePosts=0;
    if(mobile)await page.route(endpoint,async route=>{
      mobilePosts++;
      await route.fetch();
      await route.abort('connectionreset');
    });
    const post=page.waitForRequest(r=>r.url().endsWith(bookingPath())&&r.method()==='POST');
    await send.click();
    const captured=await post;
    if(mobile){
      await paymentError.filter({hasText:'kan al verstuurd zijn'}).waitFor();
      assert.equal(await send.isDisabled(),true);
      assert.equal(await key.inputValue(),captured.postDataJSON().requestKey);
      await fits('[data-payment-request]');
      await checkStatus();
      assert.equal(mobilePosts,1);
      await page.unroute(endpoint);
    }
    await el('[data-payment-status]').filter({hasText:'aanvaard'}).waitFor();
    assert.equal(await check.isVisible(),false);
    assert.equal((await messages()).length,count+1);
    assert.equal((await messages()).at(-1).to,booking.patients.email);
    const message = (await messages()).at(-1).mime.replace(/=\r?\n/g,'');
    assert.match(message,/60,00/);
    assert.match(message,mobile?/gemiste afspraak/:/ons gesprek/);
    const duplicate=await context.request.post(origin+bookingPath(),{data:{...captured.postDataJSON(),requestKey:randomUUID()}});
    assert.equal((await duplicate.json()).status,'sent');assert.equal((await messages()).length,count+1);
    await page.reload();await el('[data-payment-status]').filter({hasText:'aanvaard'}).waitFor();
    assert.equal(await pay.locator('form').count(),0);
    if(!mobile) {
      await outcome.selectOption({label:'Geannuleerd'});
      await saveBooking('Annulering opslaan zonder e-mail','cancelled');
      assert.match(await el('.practice-kv').innerText(),/Geannuleerd/);
      await el('[data-payment-status]').filter({hasText:'aanvaard'}).waitFor();
      assert.equal(await pay.locator('form').count(),0);
    }
    console.log(width,'px',mobile?'no_show':'completed','silent save, review, send, receipt and replay OK');
  }
  assert.equal((await messages()).length,5);
  assert.deepEqual(errors,[]);
  console.log('PASS three dossier messages + two payment requests actually captured. No external SMTP.');
} catch(e) {
  console.error(log.slice(-2600),errors);
  if(page){await page.screenshot({path:join(output,'failure.png')}).catch(()=>{});console.error((await page.locator('body').innerText()).slice(-800))}
  throw e;
} finally {
  await browser?.close();
  if(dev && dev.exitCode===null){dev.kill();await once(dev,'exit')}
  stub.close();await rm(root,{recursive:true,force:true});
}
