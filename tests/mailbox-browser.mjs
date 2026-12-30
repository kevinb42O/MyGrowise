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

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve('output/mailbox');
const owner = '11111111-1111-4111-8111-111111111111';
import {fixture} from './mailbox-imap-server.mjs';
import {simpleParser} from 'mailparser';
const replyTo='info@example.test',client='22222222-2222-4222-8222-222222222222';
const person={id:client,full_name:'Lea Proef',status:'active',email:'lea@example.test'};
let role='super_admin',cleanup,failExtras=false;
const templates=[],actions=[],errors=[];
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
put('INBOX',sample,{from:'lou'});
put('INBOX',sample);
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
    case '/rest/v1/patients':{
      if(failExtras)return json({message:'Test failure'},400);
      assert.equal(q.get('status'),'eq.active');
      return json(q.get('id')&&q.get('id')!=='eq.'+client?[]:[person]);
    }
    case '/rest/v1/bookings':
      assert.equal(q.get('status'),'eq.confirmed');
      return json([{patient_id:client,starts_at:'2030-01-15T10:00:00Z'}]);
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
  browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
  const context=await browser.newContext({locale:'nl-BE',timezoneId:'Europe/Brussels',reducedMotion:'reduce'});
  await context.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.href==='https://www.mygrowise.be/images/logo-lelie.png')return r.fulfill({path:resolve('public/images/logo-lelie.png')});
    if(u.origin!==origin)return r.abort();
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
    assert.equal((await context.request.get(api,{maxRedirects:0})).status(),403);
  }
  role='super_admin';
  assert.equal((await context.request.post(api,{data:{action:'list'},headers:{origin:'https://outside.invalid'}})).status(),403);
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
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.url().includes('tracker.invalid'))errors.push('tracker');});
  const button=(name,base=page)=>base.getByRole('button',{name,exact:true});
  const shot=async label=>{await page.screenshot({path:join(output,label+'.png')});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'width '+label)};
  const open=()=>page.locator('.mb-row-open').first().click();
  await page.setViewportSize({width:1450,height:910});
  await page.goto(url);
  await open();
  await page.getByText('Lea Proef',{exact:true}).first().waitFor();
  assert.equal(await page.locator('.mb-client-links a').first().getAttribute('href'),'/admin/clienten/'+client);
  assert.equal(await page.locator('.mb-client-links a').last().getAttribute('href'),'/admin/agenda#vervolg=client/'+client);
  await page.locator('[data-mail-label]').getByText('1 ongelezen mail').or(page.locator('[data-mail-label]').filter({hasText:'1 ongelezen mail'})).first().waitFor({state:'attached'});
  await shot('reader');
  await button('Beantwoorden').click();
  const dialog=page.locator('dialog.compose');
  await dialog.getByRole('textbox',{name:'Bericht'}).fill('Dank je voor je bericht, Lea.');
  await button('Controleren',dialog).click();
  await shot('reply');
  await button('Mail versturen',dialog).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal((await messages()).length,1);
  const mime=await simpleParser((await messages())[0].mime);
  assert.equal(mime.to.value[0].address,person.email);
  assert.equal(mime.inReplyTo,'<hello@example.test>');
  assert.match(mime.text,/Virginie van MyGrowise/);
  assert.equal(boxes.get('INBOX.Sent').size,1);
  await page.goto(url+'?client='+client);
  await page.locator('.mb-row-open').first().waitFor();
  await button('Nieuwe mail').click();
  await dialog.getByLabel('Sjabloon',{exact:true}).selectOption('appointment');
  await button('Invullen',dialog).click();
  await dialog.getByText('15 januari 2030 om 11:00',{exact:false}).first().waitFor();
  await dialog.locator('input[type=file]').setInputFiles({name:'agenda.pdf',mimeType:'application/pdf',buffer:pdf});
  await shot('appointment');
  await button('Concept bewaren',dialog).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(boxes.get('INBOX.Drafts').size,1);
  assert.equal((await messages()).length,1);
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
  await button('Controleren',dialog).click();
  await button('Mail versturen',dialog).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(boxes.get('INBOX.Drafts').size,0);
  const second=await simpleParser((await messages())[1].mime);
  assert.deepEqual(second.attachments[0].content,pdf);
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
  const key=randomUUID();
  await Promise.all([form({requestKey:key}),form({requestKey:key})]);
  assert.equal((await messages()).length,3);
  assert.equal(boxes.get('INBOX.Sent').size,3);
  assert.deepEqual(errors,[]);
  console.log('Mailbox integration passed: permissions, IMAP, editor, reply, contact, agenda, attachment, restore draft, duplicate, unavailable extras, 6 layouts');
}catch(e){
  console.log(log.slice(-1800),errors);
  if(page){await page.screenshot({path:join(output,'failure.png')});console.log((await page.locator('body').innerText()).slice(-900));}
  throw e;
}finally{
  await browser?.close();dev?.kill();stub.close();cleanup();await rm(root,{recursive:true,force:true,maxRetries:3});
}
