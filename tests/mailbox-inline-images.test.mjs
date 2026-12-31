import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {simpleParser} from 'mailparser';
import {fixture} from './mailbox-imap-server.mjs';
import * as mime from '../src/lib/mailbox/mime.ts';
import * as inline from '../src/lib/mailbox/inlineImages.ts';
import * as letter from '../src/lib/mailbox/letter.ts';
import * as validation from '../src/lib/mailbox/validation.ts';
import * as record from '../src/lib/recordMail.ts';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const picture=new File([png],'route.png',{type:'image/png'});
const doc=new File(['%PDF-1.6\nTest\n%%EOF'],'route.pdf',{type:'application/pdf'});
const cid='mg-'+randomUUID()+'@mygrowise.be';
const html='<p>Dag Noor</p><img src="cid:'+cid+'"><p>Tot dan!</p>';
const actor={roles:['super_admin'],sub:randomUUID()};
const source=readFileSync(new URL('../src/lib/mailbox/compose.ts',import.meta.url),'utf8').replaceAll('import.meta.env','env');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

function harness(imap) {
  const raw=[],claims=[];
  const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:null}),update:()=>query,
    insert:async value=>{claims.push(value);return {error:null};}};
  const deps={
    './mime':mime,'./inlineImages':inline,'./letter':letter,'./validation':validation,'../recordMail':record,
    '../supabase/server':{getSupabaseAdmin:()=>({from:()=>query})},
    '../practiceMail':{practiceSender:()=>({signature:'Groeten'}),definitiveFailure:()=>false},
    './practice':{},'./imap':{imap},
    './transport':{transmit:async bytes=>raw.push(bytes),saveSent:async bytes=>{assert.equal(raw.at(-1),bytes);return true;}},
  };
  const exports={};
  vm.runInNewContext(code,{exports,Buffer,env:{SUPPORT_FROM_EMAIL:'info@example.test'},require:key=>{assert.ok(deps[key],key);return deps[key];}});
  return {compose:form=>exports.compose(actor,form),raw,claims};
}

function message(content=html,images=[picture],files=[doc]) {
  const form=new FormData();
  for(const [name,value] of Object.entries({requestKey:randomUUID(),action:'send',to:'noor@example.test',subject:'Praktisch',html:content}))form.set(name,value);
  for(const image of images)form.append('images',image);
  for(const file of files)form.append('files',file);
  return form;
}

test('A draft round trip keeps the image CID, file index and attachment bytes for final delivery',async t=>{
  const {mail}=await fixture(t);
  const {compose,raw}=harness(mail);
  const draft=message();
  draft.set('action','draft');
  const receipt=await compose(draft);
  assert.equal(receipt.status,'draft');
  assert.equal(raw.length,0);
  const opened=await mail.open(receipt.draftId);
  assert.deepEqual(inline.imageCids(opened.draftHtml),[cid]);
  assert.doesNotMatch(opened.draftHtml,/blob:|data:/);
  assert.match(opened.text,/\[Afbeelding\]/);
  assert.equal(opened.files.length,2);
  assert.equal(opened.files.find(f=>f.filename==='route.png').cid,cid);
  assert.equal(opened.files.find(f=>f.filename==='route.pdf').cid,undefined);
  const send=message(opened.draftHtml,[],[]);
  send.set('draftId',receipt.draftId);
  for(const item of opened.files){
    const file=await mail.file(opened.id,item.index);
    send.append(item.cid?'images':'files',new File([file.content],file.filename,{type:file.contentType}));
  }
  assert.equal((await compose(send)).status,'sent');
  assert.equal(raw.length,1);
  const result=await simpleParser(raw[0],{skipImageLinks:true});
  assert.ok(result.html.includes('src="cid:'+cid+'"'));
  assert.match(result.html,/max-width:100%;height:auto/);
  assert.doesNotMatch(result.html,/blob:|data:/);
  const image=result.attachments.find(item=>item.cid===cid);
  assert.equal(image.contentDisposition,'inline');
  assert.deepEqual(image.content,png);
  assert.equal(result.attachments.find(item=>item.filename==='route.pdf').contentDisposition,'attachment');
});

test('Unmatched, corrupt and oversized images are rejected before claiming a delivery',async()=>{
  const {compose,raw,claims}=harness();
  const corrupt=new File(['not a picture'],'image.png',{type:'image/png'});
  const tooBig=new File([new Uint8Array(3_000_000)],'big.png',{type:'image/png'});
  for(const form of [message(html,[]),message('<p>Text</p>'),message(html,[doc]),message(html,[corrupt]),
    message(html,[picture],[doc,doc,doc]),message(html,[picture],[tooBig])]){
    await assert.rejects(compose(form),validation.Validation);
  }
  assert.equal(raw.length+claims.length,0);
});

test('External and embedded URLs cannot enter a draft or trigger remote loading',async()=>{
  const unsafe=['https://tracker.invalid/pixel','//tracker.invalid','data:image/png;base64,AAA','blob:abc','cid:any@else.test'];
  const markup=unsafe.map(url=>'<img src="'+url+'">').join('');
  assert.equal(validation.cleanHtml(markup),'');
  const {compose,raw}=harness();
  await compose(message('<p>Test</p>'+markup,[],[]));
  const result=await simpleParser(raw[0],{skipImageLinks:true});
  assert.doesNotMatch(result.html,/<img|tracker\.invalid|data:image|blob:|cid:/);
  assert.equal(result.attachments.length,0);
});
