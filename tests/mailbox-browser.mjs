// Local Astro middleware, dashboard, inbox, editor and practice links. Stream capture only, no SMTP.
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

const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const useWebkit = process.env.BROWSER === 'webkit';
const output = resolve(useWebkit ? 'output/mailbox-webkit' : 'output/mailbox');
const owner = '11111111-1111-4111-8111-111111111111';
import {fixture} from './mailbox-imap-server.mjs';
import {simpleParser} from 'mailparser';
const replyTo='info@example.test',client='22222222-2222-4222-8222-222222222222';
const person={id:client,full_name:'Lea Proef',status:'active',email:'lea@example.test'};
const other={...person,id:'33333333-3333-4333-8333-333333333333',full_name:'Els Voorbeeld',email:'els@example.test'};
let role='super_admin',cleanup,failExtras=false,failHistory=false,examples=0;
const templates=[],actions=[],errors=[],dates=new Map();
function automatic(category,kind,date,name,email,options={}){
  const created_at='2026-12-'+date+':00Z';
  return {id:randomUUID(),queue:category+'_mail_jobs',kind,created_at,sent_at:created_at,
    display_status:'sent',attempts:1,completion_outcome:'sent',diagnosis_code:null,
    lease_until:null,next_attempt_at:null,recipient_name:name,client_name:name,recipient_email:email,
    recipient_source:category==='booking'?'job':'snapshot',...options};
}
const history=[
  automatic('booking','confirmation','31T14:26',person.full_name,person.email),
  automatic('commerce','paid','31T13:10','Noor Van Acker','noor@example.test'),
  automatic('booking','reminder','31T11:45',person.full_name,'Lea@example.test',{
    display_status:'pending',attempts:0,sent_at:null,completion_outcome:null,next_attempt_at:'2027-01-04T08:30:00Z'}),
  automatic('support','receipt','31T09:32','Bram De Vos','bram@example.test'),
  automatic('booking','rescheduled','30T15:40','Elise Peeters','elise@example.test',{
    display_status:'failed',attempts:6,sent_at:null,completion_outcome:null,diagnosis_code:'delivery_failed'}),
  automatic('website','contact','30T13:20','MyGrowise-team',replyTo,{client_name:'Robin Jacobs'}),
  automatic('website','purchase_access','30T09:11',null,'mila@example.test',{
    display_status:'unconfirmed',sent_at:null,completion_outcome:'skipped',recipient_source:'job'}),
  automatic('support','reply','29T08:35','Niels Maes','niels@example.test',{recipient_source:'current'}),
  {...automatic('booking','record','28T12:15',person.full_name,person.email),queue:'practice_mail_receipts'},
];
const {put,boxes,port:imapPort,commands}=await fixture({after:fn=>cleanup=fn},{parseAppends:true});
const pdf=Buffer.from('%PDF-1.6\nTestbijlage\n%%EOF');
const sample=Buffer.from([
  'From: Lea <lea@example.test>', 'To: Info <info@example.test>',
  'Message-ID: <hello@example.test>', 'Subject: Vraag', 'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="test"', '', '--test', 'Content-Type: text/html; charset=utf-8', '',
  '<p>Dag Virginie,</p><p>Kunnen we mijn afspraak volgende week naar dinsdag verplaatsen?</p><p>Groetjes,<br>Lea</p><script>hidden</script><img src="https://tracker.invalid/pixel">',
  '--test', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="document.pdf"',
  'Content-Transfer-Encoding: base64', '', pdf.toString('base64'), '--test--', '',
].join('\r\n'));
put('INBOX',Buffer.from(sample.toString().replace('<hello@example.test>','<other@example.test>')),{from:'lou'});
put('INBOX',sample,{subject:'Vraag over mijn afspraak'});
const stub=createServer(async(req,res)=>{
  const {pathname,searchParams:q}=new URL(req.url,'http://127.0.0.1');
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  const input=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):null;
  const json=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value))};
  switch(pathname){
    case '/auth/v1/user':return json({id:owner,email:'beheer@example.be',user_metadata:{full_name:'Virginie Test'},email_confirmed_at:'2026-01-01'});
    case '/rest/v1/user_roles':return json([{role}]);
    case '/rest/v1/practitioners':return json([]);
    case '/rest/v1/practice_managers':return json([]);
    case '/rest/v1/mailbox_followups':{
      if(req.method==='POST'){
        assert.equal(input.actor,owner);
        assert.match(input.message_key,/^[a-f0-9]{64}$/);
        assert.deepEqual(Object.keys(input).sort(),['actor','due_on','message_key']);
        dates.set(input.message_key,input);
        return json(null,201);
      }
      assert.equal(q.get('actor'),'eq.'+owner);
      if(req.method==='DELETE'){
        assert.ok(dates.delete(q.get('message_key').slice(3)));
        return json(null);
      }
      return json([...dates.values()].filter(row=>q.get('message_key').includes(row.message_key)));
    }
    case '/rest/v1/mailbox_sent_copies':{
      assert.equal(req.method,'GET');
      const {id,queue}=history[1];
      assert.match(q.get('created_at'),/^gte\./);
      if(q.get('select')==='queue,job_id')return json(q.get('job_id').includes(id)?[{queue,job_id:id}]:[]);
      assert.equal(q.get('job_id'),'eq.'+id);
      assert.equal(q.get('queue'),'eq.'+queue);
      return json([{subject:'Je bestelling',body:'Dag Noor, bedankt! [Persoonlijke link verborgen]',hidden_links:true,
        attachment_name:'voorwaarden.txt',attachment_text:'Je mag dit e-boek zelf gebruiken.'}]);
    }
    case '/rest/v1/booking_mail_jobs':{
      assert.equal(req.method,'GET');
      assert.equal(q.get('select'),'kind,payload');
      assert.equal(q.get('id'),'eq.'+history[0].id);
      assert.equal(q.get('status'),'in.(sent,pending)');
      examples++;
      return json([{kind:'confirmation',payload:{name:person.full_name,appointment:'Kennismakingsgesprek',
        startsAt:'2027-01-07T08:30:00Z',endsAt:'2027-01-07T09:30:00Z',channel:'online',
        practitioner:'Virginie Test',instructions:'Meer informatie op https://example.test/secret',token:'hidden'}}]);
    }
    case '/rest/v1/admin_mail_overview':{
      assert.equal(req.method,'GET');
      if(failHistory)return json({message:'Synthetic service error'},400);
      const matches=(field,value)=>{
        const filter=q.get(field);
        return filter==='eq.'+value || (filter?.startsWith('in.(')&&filter.slice(4,-1).split(',').includes(value));
      };
      const recipient=q.get('recipient_email');
      if(recipient)assert.equal(recipient,'imatch.^lea@example\\.test$');
      const search=q.get('or')?.match(/recipient_name\.imatch\.("[^"]+")/);
      if(q.has('or'))assert.ok(search);
      const term=search&&JSON.parse(search[1]).toLowerCase();
      const rows=history.filter(row=>matches('queue',row.queue)&&matches('display_status',row.display_status)
        &&(!q.has('id')||matches('id',row.id))
        &&(!recipient||row.recipient_email.toLowerCase()===person.email)
        &&(!term||[row.recipient_email,row.recipient_name,row.client_name].some(v=>v?.toLowerCase().includes(term))));
      res.setHeader('content-range',(rows.length?'0-'+(rows.length-1):'*')+'/'+rows.length);
      return json(rows);
    }
    case '/rest/v1/patients':{
      if(failExtras)return json({message:'Test failure'},400);
      assert.equal(q.get('status'),'eq.active');
      const like=(key)=>q.getAll(key).find(val=>val.startsWith('ilike.'))?.slice(6).replace(/[%*]/g,'').toLowerCase()||'';
      return json([person,other].filter(p=>(!q.get('id')||q.get('id')==='eq.'+p.id)&&
        p.email.includes(like('email'))&&p.full_name.toLowerCase().includes(like('full_name'))));
    }
    case '/rest/v1/bookings':
      assert.equal(q.get('status'),'eq.confirmed');
      return json([{patient_id:client,starts_at:'2030-01-15T10:00:00Z'},{patient_id:other.id,starts_at:'2030-02-20T14:00:00Z'}]);
    case '/rest/v1/mailbox_templates':{
      if(failExtras)return json({message:'Test failure'},400);
      if(req.method==='POST'){const row={id:randomUUID(),...input};templates.push(row);return json(row);}
      assert.equal(q.get('actor'),'eq.'+owner);
      if(req.method==='GET')return json(templates);
      const ix=templates.findIndex(t=>q.get('id')==='eq.'+t.id);
      if(req.method==='DELETE')return json(templates.splice(ix,1)[0]);
      return json(Object.assign(templates[ix],input));
    }
    case '/rest/v1/mailbox_actions':{
      if(req.method==='POST'){
        assert.equal(input.actor,owner);
        if(actions.some(a=>a.request_key===input.request_key||(a.previous_draft && a.previous_draft===input.previous_draft)))return json({code:'23505'},409);
        actions.push({...input,status:'sending'});return json(null,201);
      }
      assert.equal(q.get('actor'),'eq.'+owner);
      const found=actions.find(a=>'eq.'+a.request_key===q.get('request_key'));
      if(req.method==='PATCH'){Object.assign(found,input);return json(null);}
      return json(found?[found]:[]);
    }
  }
  errors.push('Unexpected request '+req.method+' '+pathname);
  return json({message:'unexpected_request'},404);
});
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port};
const root=await mkdtemp(join(tmpdir(),'mygrowise-mailbox-'));
let dev,browser,page,log='';
try{
  const mockPort=await listen(stub);
  const temp=createServer(),port=await listen(temp);temp.close();
  const origin='http://127.0.0.1:'+port, url=origin+'/admin/mailbox',api=origin+'/api/admin/mailbox';

  const capture=join(root,'output/mail-test/mailbox.jsonl');
  const messages=async()=>existsSync(capture)?(await readFile(capture,'utf8')).trim().split('\n').map(line=>JSON.parse(line)):[];
  await mkdir(output,{recursive:true});
  await symlink(resolve('node_modules'),join(root,'node_modules'),'dir');
  for(const name of ['src','package.json','tsconfig.json'])
    await cp(resolve(name),join(root,name),{recursive:true});
  // Redirect the adapter in the disposable project only. This environment has no real credentials.
  const adapter=join(root,'src/lib/mailbox/imap.ts');
  const source=await readFile(adapter,'utf8');
  assert.match(source,/export const imap = createMailbox\(webnode\)/);
  await writeFile(adapter,source.replace('createMailbox(webnode)',`createMailbox(()=>new ImapFlow({host:'127.0.0.1',port:${imapPort},secure:false,doSTARTTLS:false,auth:{user:'test@example.test',pass:'fixture'},logger:false,disableAutoIdle:true}))`));
  // Only dependencies are linked into the isolated project. Allow Vite to serve those local modules.
  const config=await readFile('astro.config.mjs','utf8');
  const allowed=await Promise.all([realpath(root),realpath('node_modules')]);
  await writeFile(join(root,'astro.config.mjs'),config.replace('vite: {','devToolbar:{enabled:false},vite: {server:{fs:{allow:'+JSON.stringify(allowed)+'}},'));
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
  browser=useWebkit ? await webkit.launch() :
    await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({locale:'nl-BE',timezoneId:'Europe/Brussels',reducedMotion:'reduce'});
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.href==='https://www.mygrowise.be/images/logo-lelie.png')return r.fulfill({path:resolve('public/images/logo-lelie.png')});
    if(u.origin!==origin)return r.abort();
    if(u.pathname==='/manifest.webmanifest')return r.fulfill({path:resolve('public/manifest.webmanifest')});
    if(u.pathname.startsWith('/icons/')||u.pathname==='/favicon.ico')return r.fulfill({path:resolve('public/icons/mygrowise-32-v2.png')});
    // Use the local brand mark instead of loading a staff profile picture.
    if(u.pathname==='/images/logo-lelie.webp'||u.pathname.startsWith('/images/practitioners/'))
      return r.fulfill({path:resolve('public/images/logo-lelie.webp')});
    if(u.pathname.startsWith('/api/')&&u.href!==api){
      if(r.request().method()!=='GET')errors.push('Unexpected side effect '+u.pathname);
      return r.fulfill({json:{notifications:[],results:[],items:[],unreadCount:0}});
    }
    return r.continue();
  });
  const post=data=>context.request.post(api,{data,headers:{origin},maxRedirects:0});
  assert.equal((await post({action:'contacts',search:'Lea'})).status(),401);
  const token='test.'+Buffer.from(JSON.stringify({exp:Math.ceil(Date.now()/1000)+1800})).toString('base64url')+'.test';
  await context.addCookies([{name:'mg_session',value:token,url:origin}]);
  for(role of ['support','employee','practitioner','customer']){
    assert.ok([303,403].includes((await context.request.get(url,{maxRedirects:0})).status()));
    assert.equal((await post({action:'list'})).status(),403);
    assert.equal((await post({action:'automatic',status:'all',queue:'',search:'',page:1})).status(),403);
    assert.equal((await context.request.get(api,{maxRedirects:0})).status(),403);
  }
  role='super_admin';
  assert.equal((await context.request.post(api,{data:{action:'list'},headers:{origin:'https://outside.invalid'}})).status(),403);
  for(const date of [null,'','2020-01-01','2099-02-29','2099-01-01T22:00:00Z'])
    assert.equal((await post({action:'schedule',id:'inbox:71:2',date})).status(),422);
  assert.equal((await post({action:'schedule',id:'trash:71:2',date:'2099-01-01'})).status(),422);
  assert.equal(commands.length,0);
  const list=await post({action:'list',folder:'inbox',search:'',filter:'all',page:1});
  assert.equal(list.status(),200,await list.text());
  assert.match(list.headers()['cache-control'],/no-store/);
  assert.equal((await list.json()).unread,2);
  assert.equal((await post({action:'mark',id:'inbox:19:2',flag:'read',value:true})).status(),409);
  const file=await post({action:'file',id:'inbox:71:2',index:0});
  assert.deepEqual(await file.body(),pdf);
  assert.match(file.headers()['content-disposition'],/attachment/);
  assert.equal(file.headers()['x-content-type-options'],'nosniff');
  const form=fields=>context.request.post(api,{multipart:{requestKey:randomUUID(),action:'send',to:person.email,subject:'Vraag',html:'<p>Hallo</p>',...fields},headers:{origin}});
  for(const input of [{to:'a@b.test,other@c.test'},{html:'<p>Dag {{voornaam}}</p>'},{contactId:client,to:'other@example.test'},{files:{name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('abc')}}]){
    assert.equal((await form(input)).status(),422);
  }
  assert.equal(actions.length,0);
  const custom=await post({action:'template',name:'Eigen',subject:'Dag',html:'<p>Hoi</p><img src="https://tracker.invalid/" onerror="x()">'});
  const template=(await custom.json())[0];
  assert.equal(template.html,'<p>Hoi</p>');
  assert.equal((await (await post({action:'deleteTemplate',id:template.id})).json()).length,0);
  page=await context.newPage();
  page.setDefaultTimeout(9500);
  await page.clock.install();
  async function send(dialog) {
    await button('Mail versturen',dialog).click();
    await button('Ongedaan maken',dialog).waitFor();
    await page.clock.fastForward(10300);
  }
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.url().includes('tracker.invalid'))errors.push('tracker');});
  const button=(name,base=page)=>base.getByRole('button',{name,exact:true});
  const rendered=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const shot=async label=>{
    await rendered();
    await page.screenshot({path:join(output,label+'.png')});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width '+label)};
  const open=()=>page.locator('.mb-row-open').first().click();
  const dialog=page.locator('dialog.compose');
  const desktop={width:1450,height:910};
  const reader=page.locator('article.mb-reader');
  const expandReader=button('Volledig scherm',reader);
  const shrinkReader=button('Verkleinen',reader);
  const checkReader=async full=>{
    const control=full?shrinkReader:expandReader;
    await control.waitFor();
    await rendered();
    assert.equal(await control.getAttribute('aria-pressed'),String(full));
    assert.ok(await control.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),'reader size control unobstructed');
    const list=page.locator('.mb-panes > .mb-list');
    if(full){
      assert.equal(await list.isVisible(),false);
      assert.ok(await reader.evaluate(el=>{
        const r=el.getBoundingClientRect();
        // Keep delivery confirmations and errors visible even when the list is hidden.
        const notice=document.querySelector('.mb-notice');
        const top=notice ? notice.getBoundingClientRect().bottom+parseFloat(getComputedStyle(notice).marginBottom) : 0;
        return Math.abs(r.left)<=1 && Math.abs(r.top-top)<=1 && Math.abs(r.right-innerWidth)<=1
          && Math.abs(r.bottom-innerHeight)<=1 && el.scrollWidth<=el.clientWidth+1;
      }),'full reader fits viewport '+JSON.stringify(page.viewportSize()));
    }else if(page.viewportSize().width===desktop.width){
      await list.waitFor();
    }
  };
  const composeDesktop={width:1440,height:812};
  const editor=dialog.locator('.compose-writing[contenteditable=true]');
  const inspectComposer=async label=>{
    await editor.waitFor();
    await page.mouse.move(0,0);
    await shot(label);
    // Measure the visible editor, excluding any text hidden by scroll containers.
    const area=await editor.evaluate(el=>new Promise(resolve=>{
      const observer=new IntersectionObserver(([entry])=>{
        observer.disconnect();
        const {width,height}=entry.intersectionRect;
        resolve({width,height});
      });
      observer.observe(el);
    }));
    assert.ok(area.width>=1200 && area.height>=380,
      label+' needs 1200 × 380 visible CSS pixels for writing, got '+JSON.stringify(area));
    for(const name of ['Sluiten','Bijlage toevoegen','Concept bewaren','Controleren']){
      assert.ok(await button(name,dialog).evaluate(el=>{
        const r=el.getBoundingClientRect();
        return !el.disabled && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),name+' unobstructed in '+label);
    }
  };
  await page.setViewportSize(desktop);
  await page.goto(url);
  await page.locator('.mb-row-open').first().waitFor();
  await page.setViewportSize(composeDesktop);
  await button('Nieuwe mail').click();
  await inspectComposer('new-mail-desktop');
  await button('Sluiten',dialog).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(actions.length,0);
  await page.setViewportSize(desktop);
  const auto=page.locator('.mb-auto');
  const rows=auto.locator('button.mb-auto-row');
  const confirmation=rows.filter({hasText:'Afspraakbevestiging'});
  const detail=auto.locator('.mb-auto-detail:visible');
  const search=auto.locator('input[type=search]');
  const status=auto.getByLabel('Verzendstatus',{exact:true});
  const category=auto.getByLabel('Categorie',{exact:true});
  const rowCount=n=>page.waitForFunction(count=>{
    const list=document.querySelector('.mb-auto .mb-scroll[aria-busy=false]');
    return list && list.querySelectorAll('button.mb-auto-row').length===count;
  },n,{timeout:9500});
  const showAll=async()=>{
    await rowCount(8);
    assert.equal(await status.inputValue(),'all');
  };
  const inspectConfirmation=async label=>{
    await confirmation.click();
    await detail.waitFor();
    assert.equal(await confirmation.getAttribute('aria-expanded'),'true');
    assert.match(await confirmation.innerText(),/lea@example\.test/);
    assert.match(await confirmation.innerText(),/Verzonden/);
    assert.match(await detail.innerText(),/mailserver/);
    await page.mouse.move(0,0);
    await shot(label);
    const calls=examples;
    await button('Voorbeeld bekijken',detail).click();
    const example=detail.locator('.mb-auto-example');
    await example.getByText(/Kennismakingsgesprek/).waitFor();
    assert.equal(examples,calls+1);
    assert.doesNotMatch(await example.innerText(),/https?:|secret|hidden/);
    assert.match(await example.innerText(),/huidige sjabloon/);
    assert.match(await example.innerText(),/7 januari 2027/);
    await shot(label+'-example');
    assert.ok(await example.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight+1 && el.scrollWidth<=el.clientWidth+1));
    if(label==='automatic-desktop') await page.keyboard.press('Escape');
    else await button('Voorbeeld sluiten',detail).click();
    await example.waitFor({state:'hidden'});
    assert.equal(await confirmation.getAttribute('aria-expanded'),'true');
    await confirmation.click();
    await detail.waitFor({state:'hidden'});
    assert.equal(await confirmation.getAttribute('aria-expanded'),'false');
  };
  const beforeHistory=commands.length;
  await button('Automatische mails',page.locator('.mb-folders')).click();
  await showAll();
  assert.equal(examples,0);
  await shot('automatic-list');
  await inspectConfirmation('automatic-desktop');
  assert.match(await rows.filter({hasText:'Niels Maes'}).innerText(),/Huidig adres/);
  assert.match(await rows.filter({hasText:'Robin Jacobs'}).innerText(),/info@example\.test/);
  const historyUrl=url+'?map=automatisch';
  assert.equal(page.url(),historyUrl);
  await search.fill('van acker');
  await search.press('Enter');
  await rowCount(1);
  assert.match(await rows.innerText(),/noor@example\.test/);
  assert.equal(page.url(),historyUrl);
  assert.match(await rows.innerText(),/Verzendkopie/);
  await rows.click();
  await button('Verzendkopie bekijken',detail).click();
  const copy=page.getByRole('dialog',{name:'Verzendkopie'});
  await copy.getByText(/Dag Noor/).waitFor();
  assert.match(await copy.locator('.mb-auto-address').innerText(),/noor@example\.test/);
  assert.match(await copy.innerText(),/Persoonlijke links/);
  await copy.locator('summary').click();
  await copy.getByText(/Je mag dit e-boek/).waitFor();
  await shot('sent-copy');
  await button('Verzendkopie sluiten',copy).click();
  await search.fill('Onbekend');
  await search.press('Enter');
  await rowCount(0);
  await auto.getByText(/Geen automatische mails/).waitFor();
  await button('Filters wissen',auto).click();
  await showAll();
  await category.selectOption('booking_mail_jobs');
  await rowCount(3);
  await status.selectOption('pending');
  await rowCount(1);
  assert.match(await rows.innerText(),/Afspraakherinnering/);
  await status.selectOption('failed');
  const failed=rows.filter({hasText:'Afspraak verplaatst'});
  await failed.click();
  await shot('automatic-failed');
  assert.equal(await detail.locator('a').getAttribute('href'),'/admin/mail?queue=booking_mail_jobs&status=failed');
  assert.equal(await detail.locator('form').count(),0);
  await status.selectOption('all');
  await rowCount(3);
  await category.selectOption('');
  await rowCount(8);
  await status.selectOption('unconfirmed');
  await rowCount(1);
  assert.match(await rows.innerText(),/Overgeslagen/);
  assert.doesNotMatch(await rows.innerText(),/Verzonden/);
  failHistory=true;
  await page.goto(historyUrl);
  await auto.getByRole('alert').waitFor();
  failHistory=false;
  await button('Opnieuw proberen',auto).click();
  await showAll();
  assert.equal(await auto.locator('form[action="/api/admin/mail"]').count(),0);
  assert.deepEqual(commands.slice(beforeHistory).filter(command=>/^UID (STORE|MOVE|FETCH|SEARCH)|^APPEND/.test(command)),[]);
  assert.equal(actions.length,0);
  assert.equal((await messages()).length,0);
  await page.goto(url+'?client='+client);
  await page.locator('.mb-row-open').first().waitFor();
  await button('Automatische mails',page.locator('.mb-history')).click();
  await rowCount(2);
  await shot('automatic-client');
  assert.ok((await rows.allInnerTexts()).every(value=>/lea@example\.test/i.test(value)));
  assert.equal(new URL(page.url()).searchParams.get('client'),client);
  assert.equal(new URL(page.url()).searchParams.get('map'),'automatisch');
  assert.doesNotMatch(page.url(),/lea|%40|@/i);
  await button('Mailgeschiedenis sluiten').click();
  await showAll();
  assert.equal(page.url(),historyUrl);
  for(const [width,height] of [[820,800],[390,844],[320,568]]){
    await page.setViewportSize({width,height});
    const folder=page.getByLabel('Mailmap',{exact:true});
    await folder.selectOption('inbox');
    await page.locator('.mb-row-open').first().waitFor();
    await folder.selectOption('automatic');
    await showAll();
    await shot('automatic-list-'+width);
    await inspectConfirmation('automatic-'+width);
    assert.ok(await auto.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'automatic history width '+width);
  }
  await page.setViewportSize({width:1450,height:910});
  await page.goto(url);
  await button('Verzonden',page.locator('.mb-folders')).click();
  await button('Bekijk automatische mails').click();
  await showAll();
  await page.goto(url);
  await open();
  await page.getByText('Lea Proef',{exact:true}).first().waitFor();
  assert.equal(await page.locator('.mb-client-links a').first().getAttribute('href'),'/admin/clienten/'+client);
  assert.equal(await page.locator('.mb-client-links a').last().getAttribute('href'),'/admin/agenda#vervolg=client/'+client);
  await page.locator('[data-mail-label]').getByText('1 ongelezen mail').or(page.locator('[data-mail-label]').filter({hasText:'1 ongelezen mail'})).first().waitFor({state:'attached'});
  assert.equal(await page.locator('.mb-sender .mb-initials').getAttribute('aria-hidden'),'true');
  assert.equal(await page.locator('.mb-row[data-selected=true] .mb-initials').innerText(),await page.locator('.mb-sender .mb-initials').innerText());
  await shot('reader');
  await checkReader(false);
  await expandReader.click();
  await checkReader(true);
  await shot('reader-full');
  await button('Opvolgdatum').click();
  await button('Morgen').focus();
  await page.keyboard.press('Escape');
  await button('Morgen').waitFor({state:'hidden'});
  await checkReader(true);
  await reader.locator('.mb-text').click();
  await page.keyboard.press('Escape');
  await checkReader(false);
  await reader.locator('.mb-text').filter({hasText:'Kunnen we mijn afspraak'}).waitFor();
  await button('Opvolgdatum').click();
  await button('Morgen').click();
  await shot('date');
  const tomorrow=await page.getByLabel('Kies een opvolgdatum').inputValue();
  await button('Datum bewaren').click();
  await page.locator('.mb-follow time').filter({hasText:'Morgen'}).waitFor();
  assert.equal([...dates.values()][0].due_on,tomorrow);
  await page.reload();
  await button('Opvolgen',page.locator('.mb-filters')).click();
  await page.locator('.mb-follow-scope').waitFor();
  await page.locator('.mb-due').waitFor();
  assert.equal(await page.locator('.mb-row-open').count(),1);
  await shot('follow-list');
  await open();
  await page.locator('.mb-follow time').waitFor();
  await button('Opvolging stoppen',page.locator('.mb-actionbar')).click();
  await page.getByText('Opvolging gestopt.').waitFor();
  assert.equal(dates.size,0);
  await page.goto(url);
  await open();
  await page.setViewportSize(composeDesktop);
  await button('Beantwoorden').click();
  const original=dialog.getByText('Oorspronkelijk bericht');
  const originalText=dialog.locator('.compose-original p').filter({hasText:'Kunnen we mijn afspraak'});
  await original.click();
  await originalText.waitFor();
  await original.click();
  await originalText.waitFor({state:'hidden'});
  await dialog.getByRole('textbox',{name:'Bericht'}).fill('Dank je voor je bericht, Lea.');
  await inspectComposer('reply-desktop');
  await page.setViewportSize(desktop);
  await button('Controleren',dialog).click();
  await shot('reply');
  await send(dialog);
  await dialog.waitFor({state:'hidden'});
  assert.equal((await messages()).length,1);
  const mime=await simpleParser((await messages())[0].mime);
  assert.equal(mime.to.value[0].address,person.email);
  assert.equal(mime.inReplyTo,'<hello@example.test>');
  assert.match(mime.text,/Virginie van MyGrowise/);
  assert.match(mime.html,/max-width:600px/);
  assert.match(mime.html,/Dank je voor je bericht, Lea/);
  assert.equal(boxes.get('INBOX.Sent').size,1);
  const beforeConversation=commands.length;
  await button('Gesprek bekijken').click();
  const related=page.locator('.mb-conversation-row');
  await related.first().waitFor();
  assert.equal(await related.count(),2);
  assert.match(await related.first().innerText(),/Lea/i);
  assert.match(await related.last().innerText(),/Jij/);
  assert.match(await related.last().innerText(),/lea@example\.test/);
  assert.equal(await related.first().getAttribute('aria-expanded'),'false');
  await page.locator('.mb-text').filter({hasText:'Dank je voor je bericht, Lea.'}).waitFor();
  assert.ok(!commands.slice(beforeConversation).some(cmd=>/STORE|MOVE|EXPUNGE/.test(cmd)));
  await shot('conversation');
  await related.first().click();
  await page.locator('.mb-text').filter({hasText:'Kunnen we mijn afspraak'}).waitFor();
  assert.equal(await page.locator('.mb-text:visible').count(),2);
  await shot('conversation-open');
  await expandReader.click();
  await checkReader(true);
  assert.equal(await reader.locator('.mb-text:visible').count(),2);
  await shot('conversation-full');
  await button('Bijlagen',page.locator('.mb-thread-bar')).click();
  const download=page.locator('.mb-thread-files button').filter({hasText:'document.pdf'});
  await download.waitFor();
  await checkReader(true);
  await shot('conversation-files');
  const [fileDownload]=await Promise.all([page.waitForEvent('download'),download.click()]);
  assert.equal(fileDownload.suggestedFilename(),'document.pdf');
  assert.deepEqual(await readFile(await fileDownload.path()),pdf);
  await button('Terug naar gesprek').click();
  await checkReader(true);
  await page.keyboard.press('Escape');
  await checkReader(false);
  assert.equal(await related.first().getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('.mb-text:visible').count(),2);
  await expandReader.click();
  await button('Beantwoorden').click();
  await dialog.getByText('Oorspronkelijk bericht').click();
  await dialog.getByText(/Dank je voor je bericht, Lea/).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await checkReader(true);
  await shrinkReader.click();
  await checkReader(false);
  await button('Terug',reader).click();
  await page.locator('.mb-text').filter({hasText:'Kunnen we mijn afspraak'}).waitFor();
  assert.equal((await messages()).length,1);
  await page.goto(url+'?client='+client);
  await page.locator('.mb-row-open').first().waitFor();
  await button('Nieuwe mail').click();
  await dialog.getByLabel('Sjabloon',{exact:true}).selectOption('appointment');
  await button('Invullen',dialog).click();
  await dialog.getByText('15 januari 2030 om 11:00',{exact:false}).first().waitFor();
  await dialog.locator('input[type=file]').setInputFiles({name:'agenda.pdf',mimeType:'application/pdf',buffer:pdf});
  await shot('appointment');
  await dialog.getByText('Concept automatisch bewaard',{exact:true}).waitFor();
  assert.equal(boxes.get('INBOX.Drafts').size,1);
  const initialDraft=[...boxes.get('INBOX.Drafts').keys()][0];
  const body=dialog.getByRole('textbox',{name:'Bericht'});
  await body.fill('Je afspraak is bevestigd, Lea.');
  await body.selectText();
  await button('Meer opmaak',dialog).click();
  await dialog.getByLabel('Tekstgrootte').selectOption('large');
  await dialog.getByLabel('Tekstkleur').selectOption('rose');
  await button('Markeren',dialog).click();
  await button('Centreren',dialog).click();
  await body.press('ArrowRight');
  const picture=Buffer.from(await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=740; canvas.height=120;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#dcece5'; ctx.fillRect(0,0,740,120);
    ctx.font='34px sans-serif'; ctx.fillStyle='#173d35'; ctx.fillText('Afspraak op dinsdag om 11 uur',30,70);
    return canvas.toDataURL('image/png').split(',')[1];
  }),'base64');
  const addPicture=async()=>{
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),button('Afbeelding invoegen',dialog).click()]);
    await picker.setFiles({name:'afspraak.png',mimeType:'image/png',buffer:picture});
    await dialog.locator('.compose-image img[alt="afspraak.png"]').waitFor();
  };
  await addPicture();
  await button('Afbeelding verwijderen',dialog).click();
  await dialog.locator('.compose-image').waitFor({state:'detached'});
  await addPicture();
  await shot('appointment-picture');
  await dialog.getByText('Concept automatisch bewaard',{exact:true}).waitFor();
  assert.equal(boxes.get('INBOX.Drafts').size,1);
  assert.ok(!boxes.get('INBOX.Drafts').has(initialDraft));
  const saves=actions.length;
  await button('Concept bewaren',dialog).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(boxes.get('INBOX.Drafts').size,1);
  assert.equal((await messages()).length,1);
  assert.equal(actions.length,saves);
  await page.locator('.mb-folders button').filter({hasText:'Concepten'}).click();
  await page.getByText('Je afspraak bij MyGrowise',{exact:true}).first().waitFor();
  await open();
  await button('Naar prullenbak').click();
  await page.getByText('Verplaatst naar Prullenbak.').waitFor();
  await page.locator('.mb-folders button').filter({hasText:'Prullenbak'}).click();
  await open();
  await button('Terug naar Concepten').click();
  await page.getByText('Verplaatst naar Concepten.').waitFor();
  await page.locator('.mb-folders button').filter({hasText:'Concepten'}).click();
  await open();
  await button('Concept bewerken').click();
  await dialog.locator('.compose-image img[alt="afspraak.png"]').waitFor();
  await dialog.locator('[data-mail-highlight=yes]').waitFor();
  await button('Controleren',dialog).click();
  await shot('picture-preview');
  assert.equal(await dialog.locator('.compose-image img').evaluate(img=>img.naturalWidth),740);
  assert.equal(await button('Afbeelding verwijderen',dialog).isVisible(),false);
  await send(dialog);
  await dialog.waitFor({state:'hidden'});
  assert.equal(boxes.get('INBOX.Drafts').size,0);
  const second=await simpleParser((await messages())[1].mime);
  assert.equal(second.attachments.length,2);
  assert.deepEqual(second.attachments.find(item=>item.filename==='agenda.pdf').content,pdf);
  const inline=second.attachments.find(item=>item.filename==='afspraak.png');
  assert.deepEqual(inline.content,picture);
  assert.equal(inline.contentDisposition,'inline');
  assert.ok(inline.cid);
  for(const style of ['font-size:18px','color:#823f49','background-color:#fff0ad','text-align:center'])
    assert.ok(second.html.includes(style),style);
  assert.match(second.text,/Je afspraak is bevestigd, Lea/);
  assert.equal(second.text.match(/Virginie van MyGrowise/g).length,1);
  for(const [width,height] of [[820,800],[390,844],[320,568],[667,375],[844,390]]){
    await page.setViewportSize({width,height});
    await page.goto(url);
    await page.locator('.mb-row-open').first().waitFor();
    // In production the dashboard CSS can load after the mailbox styles.
    await page.addStyleTag({content:'.admin-topbar{height:64px}'});
    for(const name of ['Nieuwe mail','Mail ophalen']){
      assert.ok(await button(name).evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),name+' unobstructed '+width);
    }
    await button('Nieuwe mail').click();
    await dialog.getByRole('textbox',{name:'Bericht'}).waitFor();
    await button('Sluiten',dialog).click();
    await dialog.waitFor({state:'hidden'});
    await shot('inbox-'+width);
    await open();
    await page.locator('.mb-client-links').waitFor();
    await shot('read-'+width);
    if(width<=580 || height<=540){
      for(const name of ['Nieuwe mail','Mail ophalen'])assert.equal(await button(name).isVisible(),false);
    }else{
      await page.getByLabel('Mailmap',{exact:true}).waitFor();
    }
    if(width===390){
      await expandReader.click();
      await checkReader(true);
      await shot('reader-full-390');
    }
    await button('Gesprek bekijken').click();
    await page.locator('.mb-text').filter({hasText:'Dank je voor je bericht, Lea.'}).waitFor();
    if(width===390){
      await checkReader(true);
      await shot('conversation-full-390');
      await shrinkReader.click();
      await checkReader(false);
      await related.last().waitFor();
    }
    assert.ok(await page.locator('.mb-conversation').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot('conversation-'+width);
    await page.keyboard.press('Escape');
    await button('Gesprek bekijken').waitFor();
    if(width<=390){
      await button('Opvolgdatum').click();
      await button('Morgen').click();
      await shot('follow-'+width);
      assert.ok(await page.locator('.mb-letter').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await button('Datum bewaren').click();
      await page.locator('.mb-follow time').waitFor();
      await button('Opvolging stoppen',page.locator('.mb-actionbar')).click();
      await page.getByText('Opvolging gestopt.').waitFor();
      await button('Melding sluiten',page.locator('.mb-notice')).click();
      await button('Verplaats').click();
      await button('Naar spam').waitFor();
      await shot('move-'+width);
      await button('Verplaats').focus();
      await page.keyboard.press('Escape');
      await button('Naar spam').waitFor({state:'hidden'});
    }
    assert.ok(await page.locator('.mb-reply').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight+1),'reply buttons '+width);
    await button('Beantwoorden').click();
    await dialog.getByRole('textbox',{name:'Bericht'}).waitFor();
    await shot('write-'+width);
    await page.keyboard.press('Escape');
  }
  failExtras=true;
  await page.setViewportSize({width:390,height:844});
  await page.goto(url);
  await page.getByText(/Je eigen sjablonen konden niet/).waitFor();
  await open();
  await page.getByText(/cliëntgegevens konden niet/).waitFor();
  await page.getByText(/Kunnen we mijn afspraak/).waitFor();
  assert.equal(await page.locator('.mb-client-links').count(),0);
  await button('Beantwoorden').click();
  await dialog.getByRole('textbox',{name:'Bericht'}).waitFor();
  await page.keyboard.press('Escape');
  failExtras=false;
  // Inspecting files from an older, unread message must leave it unread.
  const earlier=put('INBOX', Buffer.from(sample.toString().replace('Message-ID: <hello@example.test>',
    'Date: Tue, 02 Dec 2025 13:15:00 +0000\r\nMessage-ID: <before@example.test>\r\nReferences: <hello@example.test>')
    .replace('document.pdf','eerder.pdf')),{subject:'Vraag over mijn afspraak'});
  const unseen=()=>!boxes.get('INBOX').get(earlier).flags.has('\\Seen');
  await page.setViewportSize({width:1450,height:910});
  await page.goto(url);
  await page.locator('.mb-row-open').nth(1).click();
  await button('Gesprek bekijken').click();
  await related.nth(2).waitFor();
  await button('Bijlagen',page.locator('.mb-thread-bar')).click();
  await page.locator('.mb-thread-files button').filter({hasText:'eerder.pdf'}).waitFor();
  assert.ok(unseen());
  await button('Terug naar gesprek').click();
  // Its clock says December, but this message references the January mail.
  // The actual parent still belongs first even with that date discrepancy.
  assert.match(await related.first().innerText(),/2026/);
  const unreadReply=related.nth(1);
  assert.match(await unreadReply.innerText(),/2025/);
  await unreadReply.getByText('Ongelezen').waitFor();
  await unreadReply.click();
  await unreadReply.getByText('Ongelezen').waitFor({state:'hidden'});
  assert.equal(unseen(),false);
  await button('Hierop antwoorden').click();
  await dialog.getByRole('textbox',{name:'Bericht'}).fill('Antwoord op je eerste vraag.');
  await button('Controleren',dialog).click();
  await send(dialog);
  await dialog.waitFor({state:'hidden'});
  await page.locator('.mb-text').filter({hasText:'Antwoord op je eerste vraag.'}).waitFor();
  assert.equal(await related.count(),4);
  const added=await simpleParser((await messages())[2].mime);
  assert.equal(added.inReplyTo,'<before@example.test>');
  assert.equal(added.to.value[0].address,person.email);

  const key=randomUUID();
  await Promise.all([form({requestKey:key}),form({requestKey:key})]);
  assert.equal((await messages()).length,4);
  assert.equal(boxes.get('INBOX.Sent').size,4);
  // New answers arrive while the user is reading an earlier message. The
  // next automatic sync should preserve their place and update the reply target.
  await related.first().click();
  const thread=page.locator('.mb-conversation');
  await thread.evaluate(el=>{el.scrollTop=0;});
  const newer=put('INBOX',Buffer.from(sample.toString().replace('Message-ID: <hello@example.test>',
    'Date: Tue, 02 Dec 2031 13:15:00 +0000\r\nMessage-ID: <newer@example.test>\r\nIn-Reply-To: <hello@example.test>')
    .replace('Kunnen we mijn afspraak volgende week naar dinsdag verplaatsen?','Kan het ook op vrijdag?')),
    {subject:'Aanvulling op mijn vraag'});
  const loaded=page.waitForResponse(r=>r.url()===api && r.request().postDataJSON()?.action==='conversation');
  await page.clock.fastForward(92000);
  await loaded;
  await page.locator('.mb-row-open').filter({hasText:'Aanvulling op mijn vraag'}).waitFor();
  await related.nth(4).waitFor();
  assert.equal(await related.first().getAttribute('aria-expanded'),'true');
  await thread.locator('.mb-text').filter({hasText:'Kan het ook op vrijdag?'}).waitFor();
  assert.equal(await thread.evaluate(el=>el.scrollTop),0);
  assert.ok(!boxes.get('INBOX').get(newer).flags.has('\\Seen'));
  await button('Nieuw bericht',page.locator('.mb-thread-bar')).click();
  await related.last().getByText('Ongelezen').waitFor({state:'hidden'});
  assert.ok(boxes.get('INBOX').get(newer).flags.has('\\Seen'));
  await shot('conversation-refreshed');
  await button('Beantwoorden').click();
  await dialog.getByText('Oorspronkelijk bericht').click();
  assert.match(await dialog.locator('.compose-original p').innerText(),/Kan het ook op vrijdag/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});

  // Keep the thread usable on a failed refresh, without replying to a stale last message.
  let failOnce=true;
  const interrupt=async route=>{
    if(failOnce && route.request().method()==='POST' && route.request().postDataJSON()?.action==='conversation'){
      failOnce=false;
      return route.fulfill({status:503,json:{error:'Tijdelijk onderbroken.'}});
    }
    await route.fallback();
  };
  await page.route(api,interrupt);
  await button('Mail ophalen').click();
  await page.getByText(/Gesprek niet bijgewerkt/).waitFor();
  assert.equal(await button('Beantwoorden').count(),0);
  assert.equal(await related.count(),5);
  await button('Opnieuw proberen',page.locator('.mb-thread-reply')).click();
  await page.locator('.mb-thread-reply .mb-primary:enabled').waitFor();
  await page.unroute(api,interrupt);
  assert.equal(await related.first().getAttribute('aria-expanded'),'true');

  // Change the client on a reopened personalised draft. Neither autosave,
  // a dismissed prompt nor a stale client can persist or send to a new address.
  await page.goto(url+'?client='+client);
  await page.locator('.mb-row-open').first().waitFor();
  await button('Nieuwe mail').click();
  await dialog.getByLabel('Sjabloon',{exact:true}).selectOption('appointment');
  await button('Invullen',dialog).click();
  await dialog.getByText('15 januari 2030 om 11:00',{exact:false}).first().waitFor();
  await button('Concept bewaren',dialog).click();
  await dialog.waitFor({state:'hidden'});
  await page.goto(url);
  await button('Concepten',page.locator('.mb-folders')).click();
  await page.getByText('Je afspraak bij MyGrowise',{exact:true}).first().waitFor();
  await open();
  await button('Concept bewerken').click();
  const to=dialog.getByRole('combobox',{name:'Aan',exact:true});
  assert.equal(await to.inputValue(),person.email);
  const oldDraft=[...boxes.get('INBOX.Drafts').keys()][0];
  const beforeChange=actions.length;
  const change={draftId:'drafts:71:'+oldDraft,to:other.email};
  for(const payload of [change,{...change,action:'draft'},{...change,confirmedTo:person.email}]){
    const rejected=await form(payload);
    assert.equal(rejected.status(),422);
    assert.match((await rejected.json()).error,/ontvanger van je concept/);
  }
  await to.fill('Els');
  await dialog.getByRole('option',{name:/Els Voorbeeld/}).click();
  await dialog.getByText(/Automatisch bewaren is gepauzeerd/).waitFor();
  await page.clock.fastForward(3500);
  await shot('changed-draft');
  await page.setViewportSize({width:320,height:680});
  await shot('changed-draft-mobile');
  assert.ok(await dialog.locator('.compose-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.setViewportSize({width:1450,height:910});
  const confirmRecipient=async(label,accept)=>{
    const question=page.waitForEvent('dialog');
    const click=button(label,dialog).click();
    const prompt=await question;
    assert.equal(prompt.type(),'confirm');
    assert.ok(prompt.message().includes(other.email));
    if(accept) await prompt.accept(); else await prompt.dismiss();
    await click;
  };
  await confirmRecipient('Concept bewaren',false);
  await confirmRecipient('Controleren',false);
  assert.equal(await button('Mail versturen',dialog).count(),0);
  assert.equal(actions.length,beforeChange);
  assert.ok(boxes.get('INBOX.Drafts').has(oldDraft));
  await body.fill('Dag Els, je afspraak is op 20 februari.');
  await confirmRecipient('Controleren',true);
  await send(dialog);
  await dialog.waitFor({state:'hidden'});
  const changed=await simpleParser((await messages())[4].mime);
  assert.equal(changed.to.value[0].address,other.email);
  assert.match(changed.text,/Dag Els/);
  assert.doesNotMatch(changed.text,/Lea|15 januari/);
  assert.equal(boxes.get('INBOX.Drafts').size,0);

  // The reader and the forward editor must agree on unnamed attachments.
  put('INBOX',Buffer.from(sample.toString().replace('<hello@example.test>','<unnamed@example.test>')
    .replace('; filename="document.pdf"','')),{subject:'Bijlage zonder naam'});
  await page.goto(url);
  await page.locator('.mb-row-open').filter({hasText:'Bijlage zonder naam'}).click();
  await page.locator('.mb-files button').filter({hasText:'bijlage-1.pdf'}).waitFor();
  await page.setViewportSize(composeDesktop);
  await button('Doorsturen').click();
  await inspectComposer('forward-desktop');
  assert.match(await editor.innerText(),/Kunnen we mijn afspraak/);
  await page.setViewportSize(desktop);
  await button('Originele bijlagen toevoegen (1)',dialog).click();
  await button('bijlage-1.pdf verwijderen',dialog).waitFor();
  await button('Concept bewaren',dialog).click();
  await dialog.waitFor({state:'hidden'});
  const forwarded=await simpleParser([...boxes.get('INBOX.Drafts').values()][0].raw);
  assert.equal(forwarded.attachments[0].filename,'bijlage-1.pdf');
  assert.deepEqual(forwarded.attachments[0].content,pdf);

  // The larger viewport can clamp scrollTop near the end of a long message.
  put('INBOX',Buffer.from([
    'From: Lea <lea@example.test>', 'To: Info <info@example.test>',
    'Message-ID: <schedule@example.test>', 'Content-Type: text/plain', '',
    ...Array.from({length:120},(_,i)=>'Week '+(i+1)+' - dinsdag om 10 uur'),
  ].join('\r\n')),{subject:'Overzicht van afspraken'});
  await page.goto(url);
  await page.locator('.mb-row-open').filter({hasText:'Overzicht van afspraken'}).click();
  const letter=reader.locator('.mb-letter');
  await letter.locator('.mb-text').filter({hasText:'Week 120'}).waitFor();
  const position=await letter.evaluate(el=>{el.scrollTop=el.scrollHeight;return el.scrollTop;});
  assert.ok(position>1000);
  await expandReader.click();
  await checkReader(true);
  assert.ok(await letter.evaluate(el=>el.scrollTop)>0);
  await shrinkReader.click();
  await checkReader(false);
  assert.ok(Math.abs(await letter.evaluate(el=>el.scrollTop)-position)<=1,'restore previous reading position');
  // A deliberate scroll in full screen supersedes the earlier position.
  await expandReader.click();
  await letter.evaluate(el=>{el.scrollTop=800;});
  await shrinkReader.click();
  await checkReader(false);
  assert.ok(Math.abs(await letter.evaluate(el=>el.scrollTop)-800)<=32,'keep the new reading position');
  await expandReader.click();
  await button('Terug',reader).click();
  await reader.waitFor({state:'hidden'});
  await page.locator('.mb-row-open').first().waitFor();

  assert.deepEqual(errors,[]);
  console.log('Mailbox integration passed: recipient changes, conversation sync and retry, unnamed attachments, permissions, automatic history, IMAP, editor, reply, contact, agenda, attachment, restore draft, duplicate, unavailable extras, 6 layouts');
}catch(e){
  console.log(log.slice(-1800),errors);
  if(page){await page.screenshot({path:join(output,'failure.png')});console.log((await page.locator('body').innerText()).slice(-900));}
  throw e;
}finally{
  await browser?.close();dev?.kill();stub.close();cleanup();await rm(root,{recursive:true,force:true,maxRetries:3});
}
