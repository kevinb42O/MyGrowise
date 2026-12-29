// Local Astro middleware, dashboard, draft, delivery and status routes. Stream capture only, no SMTP.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve('output/transfer-mail');
const owner = '11111111-1111-4111-8111-111111111111';
const migration = await readFile('supabase/migrations/20261229160100_transfer_mail_draft.sql','utf8');
const [,subject,body] = migration.match(/transfer_mail_draft\(subject,body\) values\s*\(\s*'([^']+)',\s*\$copy\$([\s\S]+?)\$copy\$/);
let draft = {subject,body,revision:1,selection:[],reviewed_at:null};
const people = [
  ['Amélie Verbruggen','amelie.verbruggen@example.be'],
  ['Bram De Vos','bram.devos@example.be'],
  ['Céline Maes','familie.maes@example.be'],
  ['Daan Maes','Familie.Maes@Example.be'],
  ['Elise Goossens',null],
  ['Floris Peeters','floris@'],
  ['Lies Van den Broeck','lies@example.invalid'],
  ['Noor Jacobs','noor.jacobs@example.be'],
  ['Ruben Van den Steen','ruben.vandensteen@example.be'],
  ['Sofie Hermans','sofie.hermans@example.be'],
  ['Thomas Verheyden','thomas@example.be'],
].map(([full_name,email],i)=>({
  id:'aaaaaaaa-aaaa-4aaa-8aaa-'+String(i+1).padStart(12,'0'),
  full_name,email,updated_at:'2026-12-29T13:02:55.123456+00:00',status:i===10?'archived':'active',
}));
const pick = i=>({id:people[i].id,version:people[i].updated_at});
const replyTo='praktijk@example.invalid';
let role='super_admin', reads=0, writes=0, failRead=false, failWrite=false;
let delivery=null, failStatus=false, starts=0, attempts=0, retries=0;
const claims=new Map();
const now=()=>new Date().toISOString();
const current=s=>people.find(p=>p.status==='active'&&p.id===s.id&&p.updated_at===s.version);
const errors=[];
const stub=createServer(async(req,res)=>{
  const {pathname,searchParams:q}=new URL(req.url,'http://127.0.0.1');
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const input=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null;
  const json=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value))};
  switch(pathname){
    case '/auth/v1/user': return json({id:owner,email:'beheer@example.be',user_metadata:{full_name:'Virginie Test'},email_confirmed_at:'2026-01-01'});
    case '/rest/v1/user_roles': return json([{role}]);
    case '/rest/v1/practitioners': return json([]);
    case '/rest/v1/practice_managers': return json(role==='practitioner'?[{user_id:owner}]:[]);
    case '/rest/v1/transfer_mail_draft':
      reads++;
      if(req.method!=='GET'||q.get('singleton')!=='eq.true')break;
      return failRead?json({message:'missing_draft'},404):json(draft);
    case '/rest/v1/patients':
      reads++;
      if(req.method!=='GET'||q.get('status')!=='eq.active')break;
      return json(people.filter(p=>p.status==='active'));
    case '/rest/v1/rpc/save_transfer_mail_draft': {
      if(req.method!=='POST'||input.p_actor!==owner||role!=='super_admin')break;
      if(failWrite)return json({message:'save_failed'},400);
      if(input.p_revision!==draft.revision)return json({message:'stale_draft'},400);
      const selection=input.p_selection;
      if(delivery)return json({message:'transfer_started'},400);
      if(!selection.every(current))return json({message:'stale_selection'},400);
      writes++;
      draft={subject:input.p_subject,body:input.p_body,revision:draft.revision+1,selection,
        reviewed_at:input.p_review?'2026-12-29T14:01:02.987654+00:00':null};
      return json(draft.revision);
    }
    case '/rest/v1/rpc/transfer_mail_status':
      reads++;
      if(req.method!=='POST'||role!=='super_admin')break;
      if(failStatus)return json({message:'status_unavailable'},400);
      return json(delivery);
    case '/rest/v1/rpc/start_transfer_mail': {
      if(req.method!=='POST'||input.p_actor!==owner||role!=='super_admin')break;
      if(delivery||input.p_revision!==draft.revision)return json({message:'stale_draft'},400);
      const selection=input.p_selection;
      const addresses=new Set(selection.map(s=>current(s)?.email?.toLowerCase()));
      if(!selection.length||addresses.has(undefined)||addresses.size!==selection.length)
        return json({message:'stale_selection'},400);
      starts++;
      draft={subject:input.p_subject,body:input.p_body,revision:draft.revision+1,selection,reviewed_at:now()};
      delivery={revision:draft.revision,started_at:now(),recipients:selection.map(s=>({
        patient_id:s.id,status:'pending',changed_at:now(),address_changed:false,
      }))};
      return json(draft.revision);
    }
    case '/rest/v1/rpc/claim_transfer_mail': {
      if(req.method!=='POST'||!delivery)break;
      const row=delivery.recipients.find(r=>r.status==='pending');
      if(!row)return json(null);
      const person=current(draft.selection.find(s=>s.id===row.patient_id));
      if(!person){row.status='skipped';return json(null)}
      const claim_id=randomUUID();
      attempts++;
      claims.set(claim_id,row);
      Object.assign(row,{status:'sending',changed_at:now()});
      return json({patient_id:row.patient_id,recipient:person.email,subject:draft.subject,body:draft.body,claim_id});
    }
    case '/rest/v1/rpc/finish_transfer_mail': {
      const row=claims.get(input.p_claim);
      if(req.method!=='POST'||!['sent','failed','unknown'].includes(input.p_status))break;
      if(!row||row.status!=='sending')return json(false);
      Object.assign(row,{status:input.p_status,changed_at:now()});
      return json(true);
    }
    case '/rest/v1/rpc/retry_transfer_mail': {
      if(req.method!=='POST'||input.p_actor!==owner||role!=='super_admin')break;
      if(!delivery||input.p_revision!==delivery.revision)return json({message:'stale_draft'},400);
      const failed=delivery.recipients.filter(r=>r.status==='failed'&&!r.address_changed);
      if(!failed.length)return json(0);
      retries++;
      for(const row of failed)row.status='pending';
      delivery.revision=++draft.revision;
      return json(failed.length);
    }
  }
  errors.push('Unexpected request '+req.method+' '+pathname);
  return json({message:'unexpected_request'},404);
});
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port};
const root=await mkdtemp(join(tmpdir(),'mygrowise-transfer-'));
let dev,browser,page,log='';
try{
  const mockPort=await listen(stub);
  const temp=createServer(),port=await listen(temp);temp.close();
  const origin='http://127.0.0.1:'+port, url=origin+'/admin/mail/informatiemail',api=origin+'/api/admin/informatiemail';
  const deliveryApi=api+'/verzenden';
  const capture=join(root,'output/mail-test/messages.jsonl');
  const messages=async()=>existsSync(capture)?(await readFile(capture,'utf8')).trim().split('\n').map(line=>JSON.parse(line)):[];
  await mkdir(output,{recursive:true});
  await symlink(resolve('node_modules'),join(root,'node_modules'),'dir');
  for(const name of ['src','package.json','tsconfig.json'])
    await cp(resolve(name),join(root,name),{recursive:true});
  // Only dependencies are linked into the isolated project. Allow Vite to serve those local modules.
  const config=await readFile('astro.config.mjs','utf8');
  const allowed=await Promise.all([realpath(root),realpath('node_modules')]);
  await writeFile(join(root,'astro.config.mjs'),config.replace('vite: {','vite: {server:{fs:{allow:'+JSON.stringify(allowed)+'}},'));
  await mkdir(join(root,'output'));
  dev=spawn(process.execPath,[resolve('node_modules/astro/bin/astro.mjs'),'dev','--host','127.0.0.1','--port',String(port)],{
    cwd:root,env:{PATH:process.env.PATH,HOME:root,NODE_ENV:'development',ASTRO_TELEMETRY_DISABLED:'1',
      PUBLIC_SUPABASE_URL:'http://127.0.0.1:'+mockPort,SUPABASE_SECRET_KEY:'synthetic',PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic',
      WEBSITE_MAIL_MODE:'capture',SUPPORT_FROM_EMAIL:replyTo,PRACTICE_REPLY_TO:replyTo},stdio:['ignore','pipe','pipe']});
  dev.stdout.on('data',s=>log+=s);dev.stderr.on('data',s=>log+=s);
  for(let i=0;i<100;i++){
    try {const response=await fetch(url,{redirect:'manual'});assert.equal(response.status,303);break}
    catch(e){if(i===99||dev.exitCode!==null||!e.cause)throw e;await new Promise(r=>setTimeout(r,200))}
  }
  browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({locale:'nl-BE',timezoneId:'Europe/Brussels',reducedMotion:'reduce'});
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.href==='https://www.mygrowise.be/images/logo-lelie.png')return r.fulfill({path:resolve('public/images/logo-lelie.png')});
    if(u.origin!==origin)return r.abort();
    // Use the local brand mark instead of loading a staff profile picture.
    if(u.pathname==='/images/logo-lelie.webp'||u.pathname.startsWith('/images/practitioners/'))
      return r.fulfill({path:resolve('public/images/logo-lelie.webp')});
    if(u.pathname.startsWith('/api/')&&u.href!==api&&u.href!==deliveryApi){
      if(r.request().method()!=='GET')errors.push('Unexpected side effect '+u.pathname);
      return r.fulfill({json:{notifications:[],results:[],items:[],unreadCount:0}});
    }
    return r.continue();
  });
  const post=data=>context.request.post(api,{data,headers:{origin}});
  const packet={revision:1,subject,body,selection:[pick(0)],review:true};
  const sendPacket={...packet,review:false,action:'send',confirmed:true};
  const requestSend=data=>context.request.post(deliveryApi,{data,headers:{origin},maxRedirects:0});
  assert.equal((await post(packet)).status(),401);
  assert.equal((await requestSend(sendPacket)).status(),401);
  assert.equal((await context.request.get(deliveryApi)).status(),401);
  const token='test.'+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+600})).toString('base64url')+'.test';
  await context.addCookies([{name:'mg_session',value:token,url:origin}]);
  for(role of ['support','employee','practitioner','customer']){
    const denied=await context.request.get(url,{maxRedirects:0});
    assert.ok([303,403].includes(denied.status()),role);
    assert.ok(!(await denied.text()).includes(people[0].email));
    assert.equal((await post(packet)).status(),403,role);
    assert.equal((await requestSend(sendPacket)).status(),403,role);
    assert.equal((await context.request.get(deliveryApi)).status(),403,role);
  }
  assert.equal(reads,0);assert.equal(writes,0);
  role='super_admin';
  assert.equal((await context.request.post(api,{data:packet,headers:{origin:'https://example.invalid'}})).status(),403);
  assert.equal((await context.request.post(deliveryApi,{data:sendPacket,headers:{origin:'https://example.invalid'}})).status(),403);
  assert.equal((await requestSend({...sendPacket,confirmed:false})).status(),400);
  assert.equal((await requestSend({...sendPacket,selection:[]})).status(),400);
  assert.equal((await post(packet)).status(),409,'A legacy approval cannot start delivery');
  for(const [ids,status] of [[[],400],[[0,0],400],[[2,3],409],[[4],409],[[5],409],[[6],409],[[10],409]]){
    if(ids.length)assert.equal((await post({...packet,review:false,selection:ids.map(pick)})).status(),status,JSON.stringify(ids));
    assert.equal((await requestSend({...sendPacket,selection:ids.map(pick)})).status(),status,JSON.stringify(ids));
  }
  assert.equal(writes,0);
  console.log('Protected page and API, invalid and duplicate selections OK');
  page=await context.newPage();page.setDefaultTimeout(7500);
  page.on('pageerror',e=>errors.push(e.message));
  const el=sel=>page.locator(sel);
  const person=i=>el('[name=contact][value="'+people[i].id+'"]');
  const count=el('[data-count]'),state=el('[data-state]'),send=el('[data-send]'),confirm=el('[data-confirm]');
  const frame=page.frameLocator('.transfer iframe');
  const reopen=async()=>{
    const result=await page.goto(url);
    assert.equal(result.status(),200);
    assert.match(result.headers()['cache-control'],/no-store/);
    assert.equal(result.headers()['referrer-policy'],'no-referrer');
    await el('[data-transfer] fieldset:enabled').waitFor();
  };
  const submit=async(selector,status=200)=>{
    const [response]=await Promise.all([page.waitForResponse(r=>r.url()===api&&r.request().method()==='POST'),el(selector).click()]);
    assert.equal(response.status(),status);
    await el('[data-transfer] fieldset:enabled').waitFor();
    if(status!==200)await el('[data-problem]').waitFor();
    return response.request().postDataJSON();
  };
  const sizes=async(review=false,prefix=review?'preview-':'')=>{
    for(const [width,height,file] of [[1366,920,'desktop'],[390,844,'mobile'],[320,700,'narrow'],[1024,840,'tablet']]){
      await page.setViewportSize({width,height});
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const fits=()=>document.documentElement.scrollWidth<=innerWidth+1;
      assert.ok(await page.evaluate(fits),'Horizontal overflow '+width);
      if(review)assert.ok(await frame.locator('body').evaluate(fits),'Mail preview overflow '+width);
      await page.screenshot({path:join(output,prefix+file+'.png'),fullPage:true,animations:'disabled',style:'astro-dev-toolbar{display:none!important}'});
    }
  };
  await reopen();
  assert.equal(await el('input[name=subject]').inputValue(),subject);
  assert.equal(await el('textarea[name=body]').inputValue(),body);
  assert.equal(await el('[data-person]').count(),10);
  assert.equal(await person(10).count(),0);
  for(const i of [4,5,6])assert.ok(await person(i).isDisabled());
  assert.equal(await el('[data-person]').filter({hasText:'Gedeeld adres'}).count(),2);
  assert.equal(await count.textContent(),'0 adressen');
  await el('[data-preview]').click();
  await frame.getByRole('heading',{name:subject}).waitFor();
  assert.ok(await confirm.isDisabled()&&await send.isDisabled());
  assert.match(await el('[data-preview-count]').textContent(),/niemand/);
  await el('[data-back]').click();
  await el('[name=subject]').fill('Je afspraken bij MyGrowise vanaf januari');
  const empty=await submit('[data-save]');
  assert.deepEqual(empty.selection,[]);assert.equal(empty.review,false);
  await reopen();
  assert.equal(await state.innerText(),'Concept');
  assert.equal(await el('[name=subject]').inputValue(),empty.subject);
  const search=el('[data-search]');
  await search.fill('amelie');assert.equal(await el('[data-person]:visible').count(),1);
  await search.fill('geen_match');await el('[data-empty]').waitFor();
  await search.fill('');assert.equal(await state.innerText(),'Concept');
  await person(0).check();await person(2).check();await person(3).click();
  assert.ok(!(await person(3).isChecked()));assert.match(await el('[data-feedback]').innerText(),/al gekozen/);
  await el('[data-picked]').check();
  assert.equal(await el('[data-person]:visible').count(),2);assert.equal(await count.innerText(),'2 adressen');
  await el('[data-picked]').uncheck();
  const saved=await submit('[data-save]');
  assert.deepEqual(saved.selection,[pick(0),pick(2)]);
  assert.deepEqual(draft.selection,saved.selection);
  await reopen();assert.ok(await person(0).isChecked()&&await person(2).isChecked());
  await sizes();
  await el('[data-preview]').click();
  assert.equal(await el('.transfer iframe').getAttribute('sandbox'),'');
  await frame.getByRole('heading',{name:saved.subject}).waitFor();
  const preview=await frame.locator('body').innerText();
  assert.match(preview,/Virginie van MyGrowise/);
  assert.ok(preview.includes(body.split('\n')[0]));
  assert.ok(!preview.includes(people[0].email));
  assert.equal(await frame.getByRole('link',{name:'Bekijk mijn afspraken'}).getAttribute('href'),'https://www.mygrowise.be/account/begeleiding');
  assert.equal(await el('[data-preview-list] li').count(),2);
  assert.match(await el('[data-preview-list]').innerText(),/amelie.verbruggen@example.be/);
  assert.equal(await send.innerText(),'Verstuur naar 2 adressen');
  assert.ok((await el('[data-reply-to]').innerText()).includes(replyTo));
  assert.ok(await send.isDisabled());
  await sizes(true);
  await confirm.check();assert.ok(await send.isEnabled());
  await el('[data-back]').click();await el('[data-preview]').click();
  assert.ok(await send.isDisabled()&&!(await confirm.isChecked()));
  assert.equal(existsSync(capture),false);
  console.log('Empty save, filtering, preview and confirmation guards OK at 320, 390, 1024 and 1366px');

  // A change smaller than one millisecond invalidates the displayed selection before sending or saving.
  const revision=draft.revision;
  people[0].updated_at='2026-12-29T13:02:55.123457+00:00';
  await confirm.check();
  const [stale]=await Promise.all([page.waitForResponse(r=>r.url()===deliveryApi&&r.request().method()==='POST'),send.click()]);
  assert.equal(stale.status(),409);
  await el('[data-problem]').waitFor();
  assert.ok(await send.isDisabled()&&!(await confirm.isChecked()));
  assert.equal(existsSync(capture),false);
  await el('[data-back]').click();
  await el('[name=subject]').fill('Bijgewerkte informatie over je afspraken');
  assert.ok(await el('[data-save]').isEnabled());
  await submit('[data-save]',409);
  assert.equal(draft.revision,revision);
  page.once('dialog',d=>d.accept());await reopen();
  assert.equal(await state.innerText(),'Concept');assert.ok(!(await person(0).isChecked()));
  assert.ok(await person(2).isChecked());
  assert.match(await el('.transfer-alert:visible').innerText(),/veranderd/);
  // A second tab saves first. The losing editor must retain its text without overwriting the winner.
  const other=await post({...packet,revision,subject:'Ander tabblad',selection:[pick(2)],review:false});
  assert.equal(other.status(),200);
  await el('textarea').fill('Mijn aangepaste tekst.');
  await submit('[data-save]',409);
  assert.equal(await el('textarea').inputValue(),'Mijn aangepaste tekst.');
  assert.equal(draft.subject,'Ander tabblad');
  page.once('dialog',d=>d.accept());await reopen();
  assert.equal(await el('[name=subject]').inputValue(),'Ander tabblad');
  failWrite=true;await submit('[data-save]',503);failWrite=false;
  assert.ok(await el('[data-save]').isEnabled());
  await submit('[data-save]');assert.equal(writes,4);
  failRead=true;
  const unavailable=await page.goto(url);
  assert.equal(unavailable.status(),503);assert.equal(await el('[data-transfer]').count(),0);
  assert.equal(await el('.transfer [role=alert] a').getAttribute('href'),'/admin/mail/informatiemail');
  failRead=false;
  assert.equal(starts,0);
  assert.equal(existsSync(capture),false);
  console.log('Stale draft, exact timestamp, unavailable data and safe draft recovery OK');

  await reopen();
  await el('[data-preview]').click();
  assert.equal(await send.innerText(),'Verstuur naar 1 adres');
  await el('[data-back]').click();
  await person(0).check();
  await el('[name=subject]').fill(saved.subject);
  await submit('[data-save]');
  assert.deepEqual(draft.selection,[pick(0),pick(2)]);
  assert.deepEqual(await (await context.request.get(deliveryApi)).json(),{delivery:null});
  await el('[data-preview]').click();
  await confirm.check();
  const check=el('[data-check]'),retry=el('[data-retry]');
  const postDelivery=()=>page.waitForResponse(r=>r.url()===deliveryApi&&r.request().method()==='POST');
  // An ambiguous response must offer a status read, never an automatic second POST.
  await page.route(deliveryApi,r=>r.fulfill({status:503,json:{error:'Niet bevestigd.'}}),{times:1});
  const [unconfirmed]=await Promise.all([postDelivery(),send.click()]);
  assert.equal(unconfirmed.status(),503);
  await el('[data-problem]').waitFor();
  assert.ok(await send.isDisabled());
  await check.click();
  await el('[data-compose]:visible').waitFor();
  assert.equal(starts,0);
  assert.equal(existsSync(capture),false);

  // Send from the actual form through the local server and Nodemailer's in-memory stream.
  await el('[data-preview]').click();
  assert.ok(await send.isDisabled()&&!(await confirm.isChecked()));
  await confirm.check();
  const revisionBeforeSend=draft.revision;
  let sendPosts=0;
  page.on('request',r=>{if(r.url()===deliveryApi&&r.method()==='POST')sendPosts++});
  const [sent]=await Promise.all([postDelivery(),send.evaluate(button=>{button.click();button.click()})]);
  assert.ok(sent.ok(),'Delivery returned '+sent.status());
  const submitted=sent.request().postDataJSON();
  assert.equal(submitted.action,'send');
  assert.equal(submitted.confirmed,true);
  assert.equal(submitted.revision,revisionBeforeSend);
  assert.deepEqual(submitted.selection,[pick(0),pick(2)]);
  assert.equal(JSON.stringify(submitted).includes('@example.be'),false);
  await el('[data-delivery]').waitFor();
  const verified=async()=>{
    await el('[data-total=sent]').filter({hasText:'2'}).waitFor();
    assert.equal(await el('[data-recipient][data-status=sent]').count(),2);
    assert.equal(await el('[data-transfer]').count(),0);
    assert.ok(!(await retry.isVisible()));
    assert.equal(starts,1);assert.equal(attempts,2);assert.equal(sendPosts,1);
    const captured=await messages();
    const recipients=[people[0].email,people[2].email];
    assert.deepEqual(captured.map(m=>m.to).sort(),recipients);
    const ids=new Set();
    for (const mail of captured) {
      assert.equal(mail.subject,saved.subject);
      assert.equal(mail.replyTo,replyTo);
      const mime=mail.mime.replace(/=\r?\n/g,'');
      assert.equal(mime.match(/^To: (.+)$/mi)?.[1],mail.to);
      assert.doesNotMatch(mime,/^(Cc|Bcc):/mi);
      assert.ok(!mime.toLowerCase().includes(recipients.find(address=>address!==mail.to)));
      assert.match(mime,/Content-Type: text\/plain/i);
      assert.match(mime,/Content-Type: text\/html/i);
      assert.ok(mime.includes('https://www.mygrowise.be/account/begeleiding'));
      assert.match(mime,/Je kent me via I-Transform/);
      assert.match(mime,/Virginie van MyGrowise/);
      // Nodemailer folds a long Message-ID across two header lines.
      const id=mime.match(/^Message-ID:\s*<informatiemail-([a-f0-9-]+)@mygrowise\.be>/mi)?.[1];
      assert.equal(claims.get(id)?.status,'sent');ids.add(id);
    }
    assert.equal(ids.size,2);
  };
  await verified();
  await sizes(false,'delivery-');
  await page.reload();await verified();
  const status=await context.request.get(deliveryApi);
  assert.equal(status.status(),200);
  assert.match(status.headers()['cache-control'],/no-store/);
  const report=await status.json();
  assert.equal(report.delivery.recipients.length,2);
  assert.doesNotMatch(JSON.stringify(report),/@example.be|full_name|subject|claim_id/);
  assert.equal((await requestSend(submitted)).status(),409,'A second tab cannot start the mailing again');
  const retryPacket={action:'retry',confirmed:true,revision:delivery.revision};
  assert.equal((await requestSend({...retryPacket,selection:[pick(1)]})).status(),400);
  assert.equal((await requestSend(retryPacket)).status(),409,'No failed recipients to retry');
  await verified();
  console.log('Two individual MIME messages, single click submission and read-only reload OK');

  // Read alternate stored outcomes without queuing an additional message.
  failStatus=true;
  assert.equal((await context.request.get(deliveryApi)).status(),503);
  assert.equal((await page.reload()).status(),503);
  assert.equal(await el('[data-send]').count(),0);
  failStatus=false;
  const [uncertain,failed]=delivery.recipients;
  uncertain.status='unknown';
  Object.assign(failed,{status:'failed',address_changed:true});
  await page.reload();
  await el('[data-unknown]').waitFor();
  assert.equal(await el('[data-total=unknown]').innerText(),'1');
  assert.equal(await el('[data-total=failed]').innerText(),'1');
  assert.ok(!(await retry.isVisible()));
  assert.ok(!(await el('[data-recipient][data-changed=true]').innerText()).includes(people[2].email));
  assert.equal((await requestSend(retryPacket)).status(),409,'Never retry uncertain or changed addresses');
  // An eligible failure is actionable only after the remaining recipients have finished.
  await page.clock.install();
  uncertain.status='sending';
  failed.address_changed=false;
  await check.click();
  await el('[data-total=sending]').filter({hasText:'1'}).waitFor();
  assert.ok(!(await retry.isVisible()));
  uncertain.status='unknown';
  await Promise.all([
    page.waitForResponse(r=>r.url()===deliveryApi&&r.request().method()==='GET'),
    page.clock.fastForward(5050),
  ]);
  await el('[data-unknown]').waitFor();
  await retry.waitFor();
  const dismissed=page.waitForEvent('dialog').then(d=>d.dismiss());
  await Promise.all([dismissed,retry.click()]);
  assert.equal(sendPosts,1);assert.equal(retries,0);
  // A last-minute address change must still block a confirmed retry on the server.
  failed.address_changed=true;
  const accepted=page.waitForEvent('dialog').then(d=>d.accept());
  const [blocked]=await Promise.all([postDelivery(),accepted,retry.click()]);
  assert.deepEqual(blocked.request().postDataJSON(),retryPacket);
  assert.equal(blocked.status(),409);
  await el('[data-problem]').waitFor();
  assert.equal(retries,0);assert.equal(attempts,2);
  assert.equal((await messages()).length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS unavailable, unknown and changed recipients, cancelled retry, zero external mail');
}catch(e){
  console.error(log.slice(-2200),errors);
  if(page)console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-750));
  throw e;
}finally{
  await browser?.close();
  if(dev&&dev.exitCode===null){dev.kill();await once(dev,'exit')}
  stub.close();await rm(root,{recursive:true});
}
