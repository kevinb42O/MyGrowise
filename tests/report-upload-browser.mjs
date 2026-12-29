// Use real page scripts with synthetic data. All server requests and storage writes are intercepted.
import {createRequire} from 'node:module';
import {writeFile,readFile,unlink} from 'node:fs/promises';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.MYGROWISE_AUDIT_ORIGIN||'http://127.0.0.1:4386';
const fixture=new URL('../src/pages/assessment-browser-fixture.astro',import.meta.url);
const source=await readFile(new URL('../src/pages/admin/afnames/[id].astro',import.meta.url),'utf8');
const user={sub:crypto.randomUUID(),name:'Voorbeeld',roles:['super_admin']};
const delivery={id:crypto.randomUUID(),title:'Vragenlijst',instructions:'',status:'received',report_path:'oud.pdf',updated_at:'a',
 order_items:{order_id:crypto.randomUUID(),orders:{status:'paid',provider_reference:'TEST'}}};
const template=source.slice(source.indexOf('<AdminLayout')).replaceAll('../../../','../');
const body=`---
import AdminLayout from '../layouts/AdminLayout.astro';
import {deliveryStatusLabel} from '../lib/catalog/server';
import '../styles/catalog-admin.css';
if(!import.meta.env.DEV)return new Response(null,{status:404});
Astro.locals.currentUser=Astro.locals.adminUser=${JSON.stringify(user)};
const source=null;
const delivery=${JSON.stringify(delivery)};
---
${template}`;
await writeFile(fixture,body,{flag:'wx'});
let browser;
try{
 for(let i=0;i<60;i++){
  if((await fetch(origin+'/assessment-browser-fixture')).ok)break;
  if(i===59)throw Error('Local fixture unavailable');
  await new Promise(resolve=>setTimeout(resolve,500));
 }
 browser=await chromium.launch({channel:'chrome',headless:true});
 const page=await browser.newPage({baseURL:origin,viewport:{width:390,height:844}});
 const calls=[],errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 let interrupted=true,conflict=true;
 await page.route('**/api/**',route=>{
   if(!route.request().url().includes('/api/admin/afnames/'))return route.fulfill({json:{}});
   const payload=route.request().postDataBuffer().toString();
   assert.ok(payload.length<10000);
   assert.match(payload,/Uitleg voor de klant/);
   assert.doesNotMatch(payload,/filename=/);
   if(payload.includes('name="action"\r\n\r\nstart')){
    calls.push('start');return route.fulfill({json:{uploadUrl:origin+'/fake-upload',report:'new-report'}});
   }
   assert.match(payload,/new-report/);calls.push('save');
   if(conflict)return route.fulfill({status:409,json:{error:'Deze afname is intussen gewijzigd.'}});
   return route.fulfill({json:{location:'/assessment-browser-fixture?opgeslagen=1'}});
 });
 await page.route('**/fake-upload',route=>{
  assert.equal(route.request().method(),'PUT');
  assert.equal(route.request().headers()['content-type'],'application/pdf');
  calls.push('put');return interrupted?route.abort():route.fulfill({status:200});
 });
 await page.goto('/assessment-browser-fixture?opgeslagen=1');
 const field=page.locator('textarea[name=instructions]');
 const input=page.locator('input[type=file]');
 const save=page.getByRole('button',{name:'Afname opslaan'});
 const message=page.locator('[data-message]');
 const file=buffer=>input.setInputFiles({name:'rapport.pdf',mimeType:'application/pdf',buffer});
 await field.fill('Uitleg voor de klant');
 for(const buffer of [Buffer.from('abc'),Buffer.alloc(15*1024*1024+1)]){
  await file(buffer);await save.click();
  await message.filter({hasText:'geldig PDF-bestand'}).waitFor();
  assert.equal(await field.inputValue(),'Uitleg voor de klant');
  assert.equal(await page.locator('[data-saved]').count(),0);
 }
 assert.deepEqual(calls,[]);
 await file(Buffer.concat([Buffer.from('%PDF-1.7\n'),Buffer.alloc(6*1024*1024),Buffer.from('%%EOF')]));
 await save.click();
 await message.filter({hasText:'onderbroken'}).waitFor();
 assert.equal(await field.inputValue(),'Uitleg voor de klant');
 assert.deepEqual(calls,['start','put']);
 interrupted=false;
 await save.click();
 await message.filter({hasText:'intussen gewijzigd'}).waitFor();
 assert.equal(await field.inputValue(),'Uitleg voor de klant');
 assert.equal(await page.locator('[data-saved]').count(),0);
 assert.ok(await save.isEnabled());
 conflict=false;
 await save.click();
 await page.locator('[data-saved]').waitFor();
 assert.deepEqual(calls,['start','put','start','put','save','start','put','save']);
 assert.deepEqual(errors,[]);
 console.log('PASS isolated 6 MB direct upload, size/type validation, failed upload, retry and saved status');
}finally{await browser?.close();await unlink(fixture);}
