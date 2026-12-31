// Isolated UI test. All requests are intercepted. No IMAP, SMTP, Supabase or client records are used.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {build} from 'esbuild';
const {chromium,webkit} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const isWebKit = process.env.BROWSER === 'webkit';
const output = 'output/mailbox-composer' + (isWebKit ? '-webkit' : '');
await mkdir(output,{recursive:true});
const {outputFiles} = await build({
  write:false, bundle:true, outfile:'test.js', jsx:'automatic', define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
    import './src/styles/admin.css';
    import './src/styles/practice-management.css';
    import './src/styles/practice-improvements.css';
    import './src/styles/agenda-workspace.css';
    import './src/components/mailbox/mailbox.css';
    import Composer from './src/components/mailbox/Composer';
    import {createRoot} from 'react-dom/client';
    import {useState} from 'react';
    function App() {
      const [templates,setTemplates]=useState([]);
      const [done,setDone]=useState('');
      return done ? <p>{done}</p> : <Composer initial={window.initial}
        settings={{address:'owner@example.invalid',signature:'Hartelijke groeten,\\nVirginie van MyGrowise',
          iban:'BE00 0000 0000 0000',beneficiary:'Test',templates}}
        onTemplates={setTemplates} onClose={()=>setDone('Gesloten')} onDone={setDone}/>;
    }
    createRoot(document.querySelector('main')).render(<App/>);
  `},
});
const person = {id:'123',name:'Anne-Sophie Van den Berg',email:'anne.sophie@example.invalid',date:'3 januari 2027',time:'14:30'};
const sample = {folder:'inbox',id:'inbox:1:2',subject:'Praktische vraag',from:person.email,to:['owner@example.invalid'],text:'<img src="https://invalid.invalid/">',files:[{index:0,size:10,filename:'test.pdf'}]};
const browser = isWebKit ? await webkit.launch() :
  await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
try {
  const page = await browser.newPage({hasTouch:true});
  await page.clock.install();
  async function finishDelay() {
    await btn('Ongedaan maken').waitFor();
    await page.clock.fastForward(10300);
  }
  const errors = [];
  const submissions = [];
  let draftGate, loseDraftResponse=false, previousDraftKept=false;
  const savedDrafts=new Map();
  let outcome = 'sent', initial = {mode:'new'}, templates=[], unavailableFile=false;
  const btn = name => page.getByRole('button',{name,exact:true});
  const editor = () => page.getByRole('textbox',{name:'Bericht',exact:true});
  const choose = page.getByRole('combobox',{name:'Sjabloon',exact:true});
  const to = page.getByRole('combobox',{name:'Aan',exact:true});
  page.setDefaultTimeout(4500);
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d=>d.accept());
  await page.route('**/*',async route=>{
    const url = new URL(route.request().url());
    if (url.protocol==='blob:' && url.origin==='https://test.invalid') return route.continue();
    if (url.hostname !== 'test.invalid') return route.abort();
    if (url.pathname==='/') return route.fulfill({contentType:'text/html',body:`<!doctype html><html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body class="admin-body"><main></main></body></html>`});
    if (url.pathname!=='/api/admin/mailbox') return route.abort();
    const req = route.request();
    if (req.headers()['content-type'].startsWith('application/json')) {
      const body = req.postDataJSON();
      if(body.action==='contacts') return route.fulfill({json:[person]});
      if(body.action==='template') templates=[{...body,id:'template'}];
      if(body.action==='deleteTemplate') templates=[];
      if(body.action==='file' && unavailableFile) return route.fulfill({status:503,body:''});
      if(body.action==='file') return route.fulfill({body:'test',headers:{'x-filename':'test.pdf','x-content-type':'application/pdf'}});
      return route.fulfill({json:templates});
    }
    const form = await new Request(url,{method:'POST',headers:req.headers(),body:req.postDataBuffer()}).formData();
    submissions.push(form);
    if(form.get('action')==='draft'){
      const key=form.get('requestKey');
      if (!savedDrafts.has(key)) savedDrafts.set(key,'drafts:1:'+(savedDrafts.size+10));
      if (draftGate) {
        const gate=draftGate;
        draftGate=undefined;
        gate.started.resolve(form);
        await gate.release.promise;
      }
      if (loseDraftResponse) {loseDraftResponse=false;return route.abort();}
      return route.fulfill({json:{status:'draft',notice:'Resultaat draft',draftId:savedDrafts.get(key),previousDraftKept}});
    }
    if(outcome==='disconnected') return route.abort();
    if(outcome==='expired') return route.fulfill({status:401,body:''});
    if(outcome==='validation') return route.fulfill({status:422,json:{error:'Controleer de mail.'}});
    return route.fulfill({json:{status:outcome,notice:'Resultaat ' + outcome}});
  });
  async function load(data={mode:'new'},width=1366){
    initial=data;
    await page.setViewportSize({width,height:width<600?760:860});
    await page.goto('https://test.invalid/');
    await page.evaluate(data=>{window.initial=data},initial);
    await page.addStyleTag({content:outputFiles.find(o=>o.path.endsWith('.css')).text.replace(/@import[^;]+;/g,'')});
    await page.addScriptTag({content:outputFiles.find(o=>o.path.endsWith('.js')).text});
    await page.locator('dialog[open]').waitFor();
    assert.deepEqual(errors,[]);
  }
  async function screenshot(name){
    const overflow = await page.evaluate(()=>[...document.querySelectorAll('dialog[open],.compose-scroll:not([hidden]),.compose-tools,footer')].filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className || el.tagName));
    assert.deepEqual(overflow,[]);
    await page.screenshot({path:output+'/'+name+'.png'});
  }
  // Measure the usable editable element, not just the dialog. Long mail must
  // scroll with its signature and keep the desktop toolbar and actions in reach.
  for (const [width,height,minHeight] of [[1280,720,330],[390,760,190]]) {
    await load({mode:'new'},width);
    await page.setViewportSize({width,height});
    await editor().waitFor();
    const area=await editor().boundingBox();
    assert.ok(area.width>=width*.88 && area.height>=minHeight,JSON.stringify(area));
    await screenshot('new-'+width);
  }
  await load({mode:'new',contact:person},1440);
  await page.setViewportSize({width:1440,height:812});
  await page.getByLabel('Onderwerp').fill('Routebeschrijving');
  await editor().fill(Array.from({length:44},(_,i)=>'Regel '+(i+1)+' met praktische informatie.').join('\n'));
  const paper=page.locator('.compose-page');
  await paper.evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.ok(await paper.evaluate(el=>{
    const sign=el.querySelector('.compose-signature').getBoundingClientRect();
    const area=el.getBoundingClientRect();
    return el.scrollTop>0 && sign.top>=area.top && sign.bottom<=area.bottom+1;
  }));
  for (const name of ['Meer opmaak','Bijlage toevoegen','Concept bewaren','Controleren']) {
    assert.ok(await btn(name).evaluate(el=>{
      const r=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    }),name);
  }
  await btn('Controleren').click();
  await page.locator('.compose-addresses').waitFor();
  assert.ok((await page.locator('.compose-writing').boundingBox()).width<=600);
  await btn('Aanpassen').click();
  assert.match(await editor().innerText(),/Regel 44/);
  assert.ok((await editor().boundingBox()).width>1200);
  // A phone keyboard can shrink and pan the visual viewport without resizing the layout viewport.
  async function keyboard(height, offsetTop) {
    return page.evaluate(async ({height, offsetTop})=>{
      Object.defineProperties(window.visualViewport,{
        height:{configurable:true,value:height}, offsetTop:{configurable:true,value:offsetTop},
      });
      visualViewport.dispatchEvent(new Event('resize'));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const {top,bottom}=document.querySelector('dialog').getBoundingClientRect();
      const scroller=document.querySelector('.compose-scroll').getBoundingClientRect();
      const line=document.querySelector('.compose-writing p').getBoundingClientRect();
      return {top,bottom,visible:line.top>=scroller.top && line.bottom<=scroller.bottom};
    }, {height,offsetTop});
  }
  // Reply context stays separate from the outgoing text. A forward includes
  // the quote, but source attachments must remain opt-in across preview/resize.
  for(const mode of ['reply','forward']){
    const message={...sample,text:'Kunnen we later beginnen?\n'+'Extra informatie.\n'.repeat(35)};
    await load({mode,message,contact:mode==='reply'?person:undefined},390);
    if(mode==='reply'){
      await btn('Oorspronkelijk bericht').click();
      const quote=page.locator('.compose-original p');
      assert.ok(await quote.evaluate(el=>el.scrollHeight>el.clientHeight));
      await btn('Sjablonen').click();
      assert.ok(await choose.isVisible());
      await btn('Sjablonen').click();
    }else{
      await to.fill(person.email);
      await to.press('Tab');
      assert.equal(await btn('test.pdf verwijderen').count(),0);
    }
    await editor().locator('p').first().click();
    await page.keyboard.insertText('Dag Anne!');
    const viewport=await keyboard(365,45);
    assert.ok(viewport.visible && viewport.bottom<=410,mode+' '+JSON.stringify(viewport));
    await keyboard(760,0);
    await btn('Volledig scherm').click();
    await btn('Verkleinen').click();
    await btn('Controleren').click();
    await page.locator('.compose-addresses').waitFor();
    assert.equal(await page.locator('.compose-addresses li').count(),0);
    const reviewed=await page.locator('.compose-writing').innerText();
    assert.ok(reviewed.startsWith('Dag Anne!'));
    assert.equal(reviewed.includes('Kunnen we later beginnen?'),mode==='forward');
    await btn('Aanpassen').click();
    assert.ok((await editor().innerText()).startsWith('Dag Anne!'));
    if(mode==='reply') await btn('Oorspronkelijk bericht').click();
    else await btn('Originele bijlagen toevoegen (1)').waitFor();
  }
  await load({mode:'new',contact:person},390);
  await editor().fill('Dag Anne!');
  const keyboardOpen=await keyboard(365,45);
  assert.ok(keyboardOpen.top>=45 && keyboardOpen.bottom<=410 && keyboardOpen.visible,JSON.stringify(keyboardOpen));
  assert.ok((await keyboard(760,0)).bottom>410);
  const upload = page.locator('input[type=file]');
  const file = {name:'route.pdf',mimeType:'application/pdf',buffer:Buffer.from('test')};
  await upload.setInputFiles({...file,name:'route.txt',mimeType:'text/plain'});
  await page.getByText(/Kies een pdf/).waitFor();
  await page.locator('footer .admin-button--primary:disabled').waitFor();
  assert.equal(await btn('Concept bewaren').isEnabled(),false);
  await btn('Verder zonder bijlage').click();
  await page.locator('footer .admin-button--primary:enabled').waitFor();
  await upload.setInputFiles([file,file,file,file]);
  await page.locator('footer .admin-button--primary:disabled').waitFor();
  await upload.setInputFiles(file);
  await page.locator('footer .admin-button--primary:enabled').waitFor();
  await load({mode:'new',to:person.email},390);
  await choose.selectOption('appointment');
  await btn('Invullen').tap();
  await to.tap();
  await page.getByRole('option',{name:/Anne-Sophie/}).tap();
  assert.match(await editor().innerText(),/3 januari 2027 om 14:30/);
  // A cancelled send retains text, recipient, formatting and files. Only a
  // second, explicit confirmation can start another delivery.
  for(const width of [1366,390,320]) {
    await load({mode:'new',contact:person},width);
    await page.getByLabel('Onderwerp').fill('Mijn afspraak');
    await editor().fill('Dinsdag om 11 uur');
    await btn('Volledig scherm').click();
    assert.equal(await page.locator('dialog').evaluate(el=>el.clientHeight===innerHeight),true);
    await editor().selectText();
    await btn('Meer opmaak').click();
    await page.getByLabel('Tekstgrootte').selectOption('large');
    await page.getByLabel('Tekstkleur').selectOption('green');
    await btn('Markeren').click();
    await btn('Centreren').click();
    await editor().locator('[data-mail-highlight=yes]').waitFor();
    await screenshot('opmaak-'+width);
    await btn('Verkleinen').click();
    await editor().evaluate(el=>{
      const dataTransfer=new DataTransfer();
      dataTransfer.items.add(new File(['%PDF-1.6\nBijlage\n%%EOF'],'route.pdf',{type:'application/pdf'}));
      for(const type of ['dragover','drop'])el.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer}));
    });
    await btn('route.pdf verwijderen').waitFor();
    const sends=()=>submissions.filter(form=>form.get('action')==='send').length;
    const before=sends();
    await btn('Controleren').click();
    await btn('Mail versturen').click();
    await page.getByRole('timer').waitFor();
    await page.clock.fastForward(8600);
    await screenshot('ongedaan-'+width);
    assert.equal(sends(),before);
    if(width===1366) await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
    else if(width===390) await page.keyboard.press('Escape');
    else await btn('Ongedaan maken').click();
    await editor().waitFor();
    await page.clock.fastForward(11000);
    await page.getByText('Concept automatisch bewaard',{exact:true}).waitFor();
    assert.equal(sends(),before);
    assert.match(await editor().innerText(),/Dinsdag om 11 uur/);
    const draft=submissions.at(-1);
    assert.equal(draft.get('files').name,'route.pdf');
    assert.equal(draft.get('to'),person.email);
    for(const attr of ['size="large"','color="green"','highlight="yes"','align="center"'])
      assert.ok(draft.get('html').includes('data-mail-'+attr),attr);
  }
  for(const width of [1366,768,390,320]) {
    await load({mode:'new'},width);
    await btn('Controleren').click();
    await page.getByRole('alert').waitFor();
    await to.fill('An');
    await page.getByRole('option',{name:/Anne-Sophie/}).waitFor();
    await to.press('ArrowDown'); await to.press('Enter');
    assert.equal(await to.inputValue(),person.email);
    await choose.selectOption('appointment');
    await btn('Invullen').click();
    await page.locator('.compose-tools button:enabled').first().waitFor();
    assert.match(await editor().innerText(),/3 januari 2027 om 14:30/);
    await screenshot('editor-'+width);
    await choose.selectOption('payment');
    await page.getByLabel('Bedrag in euro').fill('65,50');
    await btn('Invullen').click();
    assert.match(await editor().innerText(),/65,50/);
    await upload.setInputFiles(file);
    const before = submissions.length;
    await btn('Controleren').dblclick();
    await btn('Mail versturen').waitFor();
    assert.equal(submissions.length,before);
    const envelope = page.locator('.compose-addresses');
    assert.match(await envelope.locator(':scope > div').first().innerText(),/Aan[\s\S]*anne\.sophie@example\.invalid/);
    assert.match(await envelope.locator('li').innerText(),/route\.pdf/);
    assert.equal(await page.getByText('route.pdf',{exact:true}).count(),1);
    assert.ok(await envelope.evaluate(el=>el.querySelector('li').getBoundingClientRect().bottom<=el.querySelector('h3').getBoundingClientRect().top));
    await screenshot('preview-'+width);
    if(width<=390){
      const email=page.locator('.compose-addresses bdi').filter({hasText:person.email});
      assert.equal(await email.evaluate(el=>el.getClientRects().length),1,'recipient address on its own line at '+width);
    }
    await btn('Aanpassen').click();
    await btn('Controleren').click();
    await btn('Mail versturen').dblclick();
    await finishDelay();
    await page.getByText('Resultaat sent').waitFor();
    assert.equal(submissions.length,before+1);
    const sent=submissions.at(-1);
    assert.equal(sent.get('contactId'),person.id);
    assert.equal(sent.get('files').name,'route.pdf');
    assert.match(sent.get('html'),/<strong>.*65,50/);
  }
  await load({mode:'new',contact:person},390);
  await btn('Sjablonen beheren').click();
  await page.getByLabel('Naam',{exact:true}).fill('Mijn sjabloon');
  await page.getByRole('textbox',{name:'Onderwerp',exact:true}).fill('Hallo {{naam}}');
  await page.getByRole('textbox',{name:'Sjabloontekst'}).fill('Dag ');
  await btn('voornaam').click();
  await screenshot('templates');
  await btn('Sjabloon bewaren').click();
  await choose.selectOption('template');
  await btn('Invullen').click();
  assert.match(await editor().innerText(),/Anne-Sophie/);
  assert.match(await page.getByLabel('Onderwerp').inputValue(),/Van den Berg/);
  await btn('Sjablonen beheren').click();
  await choose.selectOption('template');
  await btn('Verwijderen').click();
  await btn('Sjablonen beheren').waitFor();
  assert.equal(templates.length,0);
  assert.match(await editor().innerText(),/Anne-Sophie/);
  // Formatting only the word inside a field must preserve substitution,
  // both for names and for the amount input controlled by the template.
  await load({mode:'new',contact:person},768);
  await btn('Sjablonen beheren').click();
  await page.getByLabel('Naam',{exact:true}).fill('Betaalgegevens');
  await page.getByRole('textbox',{name:'Onderwerp',exact:true}).fill('Dag {{voornaam}}');
  const templateText=page.getByRole('textbox',{name:'Sjabloontekst'});
  await templateText.fill('Dag {{voornaam}}, je bedrag is {{bedrag}}.');
  for(const key of ['voornaam','bedrag']){
    await templateText.evaluate((el,key)=>{
      const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
      let node;
      while((node=walker.nextNode())){
        const at=node.textContent.indexOf('{{'+key+'}}');
        if(at===-1)continue;
        el.focus();
        const range=document.createRange();
        range.setStart(node,at+2);
        range.setEnd(node,at+2+key.length);
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return;
      }
      throw new Error('Missing template field '+key);
    },key);
    await page.waitForFunction(value=>window.getSelection().toString()===value,key);
    await btn('Vet').click();
    await templateText.locator('strong').filter({hasText:key}).waitFor();
    await btn('Vet').hover();
    const background=await btn('Vet').evaluate(el=>getComputedStyle(el).backgroundColor);
    await page.mouse.move(0,0);
    assert.equal(background,await btn('Vet').evaluate(el=>getComputedStyle(el).backgroundColor));
  }
  await btn('Sjabloon bewaren').click();
  await choose.selectOption('template');
  await page.getByLabel('Bedrag in euro').fill('65,50');
  await btn('Invullen').click();
  await editor().locator('strong').filter({hasText:'Anne-Sophie'}).waitFor();
  await editor().locator('strong').filter({hasText:'65,50'}).waitFor();
  assert.doesNotMatch(await editor().innerText(),/\{\{/);
  await btn('Controleren').click();
  await btn('Mail versturen').waitFor();
  await screenshot('template-formatted');
  templates=[];

  for(const width of [390,768]){
    await load({mode:'new'},width);
    await editor().fill('Tekst blijft bewaard');
    for(const name of ['Tekstgrootte','Tekstkleur']){
      await btn('Meer opmaak').click();
      await page.getByLabel(name).focus();
      await page.keyboard.press('Escape');
      assert.equal(await btn('Meer opmaak').getAttribute('aria-expanded'),'false');
      assert.equal(await btn('Meer opmaak').evaluate(el=>el===document.activeElement),true);
      assert.match(await editor().innerText(),/Tekst blijft bewaard/);
    }
  }

  // Images with a PNG signature and footer but corrupted pixels should never
  // be inserted or submitted, even as a loose attachment.
  const damaged=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  damaged[damaged.indexOf('IDAT')+4] ^= 255; // Retain a readable header and dimensions.
  const broken={name:'beschadigd.png',mimeType:'image/png',buffer:damaged};
  await load({mode:'new',contact:person},390);
  const beforeBroken=submissions.length;
  for(const inline of [true,false]){
    if(inline) {
      const [picker]=await Promise.all([page.waitForEvent('filechooser'),btn('Afbeelding invoegen').click()]);
      await picker.setFiles(broken);
    }else await upload.setInputFiles(broken);
    await page.getByRole('alert').filter({hasText:'De afbeelding kan niet worden geopend'}).waitFor();
    assert.equal(await btn('Controleren').isEnabled(),false);
    assert.equal(await btn('Concept bewaren').isEnabled(),false);
    assert.equal(await page.locator('.compose-image').count(),0);
    await btn('Verder zonder bijlage').click();
  }
  assert.equal(submissions.length,beforeBroken);

  const beforeKeyboard = submissions.length;
  await load();
  await choose.selectOption('appointment');
  await btn('Invullen').click();
  await to.fill(person.email);
  await to.press('Tab');
  await btn('Controleren').click();
  await page.getByText(/Vul de velden tussen dubbele accolades in/).waitFor();
  await to.fill('An');
  await page.getByRole('option',{name:/Anne-Sophie/}).click();
  assert.match(await editor().innerText(),/3 januari 2027/);
  await page.getByLabel('Onderwerp').press('Enter');
  assert.equal(submissions.length,beforeKeyboard);
  await btn('Controleren').press('Enter');
  await btn('Mail versturen').waitFor();
  await page.keyboard.press('Enter');
  assert.equal(submissions.length,beforeKeyboard);
  await page.locator('footer .admin-button--primary:enabled').waitFor();
  await btn('Mail versturen').press('Enter');
  await finishDelay();
  await page.getByText('Resultaat sent').waitFor();
  assert.equal(submissions.length,beforeKeyboard+1);
  await load({mode:'reply',message:sample,contact:person},390);
  await page.getByText('Volgende afspraak',{exact:true}).click();
  await page.getByText('3 januari 2027 om 14:30',{exact:true}).waitFor();
  assert.equal(await choose.isVisible(),false);
  await btn('Sjablonen').click();
  assert.equal(await choose.isVisible(),true);
  await btn('Sjablonen').click();
  await editor().fill('Dag!');
  outcome='draft'; await btn('Concept bewaren').click();
  await page.getByText('Resultaat draft').waitFor();
  assert.equal(submissions.at(-1).get('replyId'),sample.id);
  const draft = {...sample,id:'drafts:1:3',folder:'drafts',to:[person.email],draftHtml:'<p>Hallo <strong>Anne</strong></p>',inReplyTo:'<source@example.invalid>'};
  // Two different dossiers can share the same mailbox. Re-selecting a
  // different person at that address still needs an explicit confirmation.
  await load({mode:'draft',message:{...draft,files:[]},contact:{...person,id:'sibling',name:'Andere cliënt'}});
  await to.fill('An');
  await page.getByRole('option',{name:/Anne-Sophie/}).click();
  await page.getByText(/Automatisch bewaren is gepauzeerd/).waitFor();
  const beforeShared=submissions.length;
  await page.clock.fastForward(3000);
  assert.equal(submissions.length,beforeShared);
  const consent=page.waitForEvent('dialog');
  await btn('Concept bewaren').click();
  assert.match((await consent).message(),/Anne-Sophie/);
  await page.getByText('Resultaat draft').waitFor();
  assert.equal(submissions.at(-1).get('confirmedTo'),person.email);
  unavailableFile = true;
  await load({mode:'draft',message:draft});
  await btn('Opnieuw ophalen').waitFor();
  assert.equal(await btn('Concept bewaren').isEnabled(),false);
  await page.locator('footer .admin-button--primary:disabled').waitFor();
  assert.equal(await btn('Verder zonder bijlage').count(),0);
  unavailableFile = false;
  await btn('Opnieuw ophalen').click();
  await btn('test.pdf verwijderen').waitFor();
  outcome='expired';
  await btn('Controleren').click();
  await btn('Mail versturen').click();
  await finishDelay();
  await page.getByText(/Meld je opnieuw aan/).waitFor();
  await btn('Aanpassen').click();
  assert.equal(await editor().innerText(),'Hallo Anne');
  await btn('test.pdf verwijderen').waitFor();
  await btn('Controleren').click();
  outcome='validation';
  await btn('Mail versturen').click();
  await finishDelay();
  await page.getByText('Controleer de mail.').waitFor();
  await btn('Aanpassen').click();
  await btn('Controleren').click();
  outcome='disconnected';
  await btn('Mail versturen').click();
  await finishDelay();
  await page.getByText(/De verzending is niet bevestigd/).waitFor();
  assert.equal(await btn('Mail versturen').count(),0);
  assert.equal(submissions.at(-1).get('draftId'),draft.id);
  assert.equal(submissions.at(-1).get('files').name,'test.pdf');
  await load({mode:'forward',message:sample},320);
  assert.equal(await to.inputValue(),'');
  assert.equal(await editor().locator('img').count(),0);
  await upload.setInputFiles(file);
  unavailableFile = true;
  await btn('Originele bijlagen toevoegen (1)').click();
  await btn('Huidige bijlagen behouden').waitFor();
  await page.locator('footer .admin-button--primary:disabled').waitFor();
  unavailableFile = false;
  await btn('Originele bijlagen toevoegen (1)').click();
  await btn('test.pdf verwijderen').waitFor();
  await to.fill(person.email);
  await to.press('Tab');
  outcome='unknown';
  await btn('Controleren').click();
  await btn('Mail versturen').click();
  await finishDelay();
  await page.getByText('Resultaat unknown').waitFor();
  assert.deepEqual(submissions.at(-1).getAll('files').map(f=>f.name),['route.pdf','test.pdf']);
  assert.equal(await btn('Mail versturen').count(),0);

  // Long-running IMAP writes must not freeze the editor or race a send or close.
  outcome='sent';
  const delayDraft=()=>{
    const gate={started:Promise.withResolvers(),release:Promise.withResolvers()};
    draftGate=gate;
    return gate;
  };
  const saved=page.getByText('Concept automatisch bewaard',{exact:true});
  const draftId=form=>savedDrafts.get(form.get('requestKey'));
  await load({mode:'reply',message:sample},390);
  const beforeReply=submissions.length;
  const saving=delayDraft();
  await editor().fill('Eerste tekst');
  await editor().fill('Gewijzigde tekst');
  await upload.setInputFiles(file);
  await page.getByText('Concept bewaren…',{exact:true}).waitFor();
  const first=await saving.started.promise;
  assert.equal(first.get('replyId'),sample.id);
  assert.equal(first.get('draftId'),null);
  assert.equal(first.get('files').name,'route.pdf');
  assert.match(first.get('html'),/Gewijzigde tekst/);
  await editor().fill('Laatste tekst');
  await btn('Controleren').click();
  await btn('Mail versturen').click();
  await finishDelay();
  assert.equal(submissions.length,beforeReply+1);
  saving.release.resolve();
  await page.getByText('Resultaat sent').waitFor();
  const sent=submissions.at(-1);
  assert.equal(submissions.length,beforeReply+2);
  assert.equal(sent.get('draftId'),draftId(first));
  assert.equal(sent.get('replyId'),draftId(first));
  assert.match(sent.get('html'),/Laatste tekst/);
  assert.equal(sent.get('files').name,'route.pdf');

  await load({mode:'draft',message:draft},320);
  await btn('test.pdf verwijderen').waitFor();
  const beforeDraft=submissions.length;
  await editor().fill('Nieuwe versie');
  await saved.waitFor();
  const firstUpdate=submissions.at(-1);
  assert.equal(firstUpdate.get('draftId'),draft.id);
  assert.equal(firstUpdate.get('files').name,'test.pdf');
  await screenshot('saved-320');
  const closing=delayDraft();
  await editor().fill('Nieuwe versie twee');
  await page.getByText('Concept bewaren…',{exact:true}).waitFor();
  const secondUpdate=await closing.started.promise;
  assert.equal(secondUpdate.get('draftId'),draftId(firstUpdate));
  await editor().fill('Definitieve versie');
  await btn('Sluiten').click();
  assert.equal(submissions.length,beforeDraft+2);
  closing.release.resolve();
  await page.getByText('Resultaat draft').waitFor();
  const lastUpdate=submissions.at(-1);
  assert.equal(submissions.length,beforeDraft+3);
  assert.equal(lastUpdate.get('draftId'),draftId(secondUpdate));
  assert.equal(lastUpdate.get('replyId'),draftId(secondUpdate));
  assert.match(lastUpdate.get('html'),/Definitieve versie/);

  await load();
  const beforeManual=submissions.length;
  await editor().fill('Concept zonder adres');
  await saved.waitFor();
  await btn('Concept bewaren').click();
  await page.getByText('Resultaat draft').waitFor();
  assert.equal(submissions.length,beforeManual+1);

  // No blind retry on a lost response. An explicit retry reuses the same body/key
  // and applies further edits only once the previous UID has been recovered.
  await load();
  loseDraftResponse=true;
  await editor().fill('Oorspronkelijk');
  await page.getByText(/Bewaren is niet bevestigd/).waitFor();
  assert.equal(await btn('Controleren').isEnabled(),false);
  const beforeRetry=submissions.length;
  const lost=submissions.at(-1);
  await editor().fill('Bewerkt na de onderbreking');
  await btn('Concept bewaren').click();
  await page.getByText('Resultaat draft').waitFor();
  assert.equal(submissions.length,beforeRetry+2);
  const replay=submissions.at(-2);
  assert.equal(replay.get('requestKey'),lost.get('requestKey'));
  assert.equal(replay.get('html'),lost.get('html'));
  assert.equal(submissions.at(-1).get('draftId'),draftId(lost));
  assert.match(submissions.at(-1).get('html'),/Bewerkt na de onderbreking/);

  await load();
  const beforeClose=submissions.length;
  await editor().fill('Snel sluiten');
  await page.keyboard.press('Escape');
  await page.getByText('Resultaat draft').waitFor();
  assert.equal(submissions.length,beforeClose+1);
  assert.equal(submissions.at(-1).get('action'),'draft');
  await load({mode:'draft',message:draft});
  await btn('test.pdf verwijderen').waitFor();
  previousDraftKept=true;
  await editor().fill('Nieuwe versie bewaard');
  await saved.waitFor();
  await page.getByRole('alert').filter({hasText:'oudere versie'}).waitFor();
  previousDraftKept=false;
  await btn('Controleren').click();
  await btn('Mail versturen').click();
  await finishDelay();
  await page.getByText(/Resultaat sent.*oudere versie/).waitFor();
  assert.deepEqual(errors,[]);
  console.log('Composer browser passed, image decoding, shared addresses, formatted fields, Escape, hover, 4 editor + preview widths, templates, autosave, send/close races, recovery, forwarding, attachments, validation, unconfirmed send');
} finally { await browser.close(); }
