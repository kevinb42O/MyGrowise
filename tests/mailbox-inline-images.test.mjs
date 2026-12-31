import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';
import {simpleParser} from 'mailparser';
import sharp from 'sharp';
import {fixture} from './mailbox-imap-server.mjs';
import * as mime from '../src/lib/mailbox/mime.ts';
import * as inline from '../src/lib/mailbox/inlineImages.ts';
import * as letter from '../src/lib/mailbox/letter.ts';
import * as validation from '../src/lib/mailbox/validation.ts';
import * as record from '../src/lib/recordMail.ts';
import * as attachments from '../src/lib/mailbox/attachmentValidation.ts';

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
    './attachmentValidation':attachments,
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
  const {mail}=await fixture(t,{parseAppends:true});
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

function multipart(parts) {
  const lines=['From: lea@example.test','To: info@example.test','MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary="m"', '', '--m','Content-Type: text/plain','','Hallo'];
  for (const [type,bytes,name] of parts) {
    lines.push('--m','Content-Type: '+type,'Content-Transfer-Encoding: base64',
      'Content-Disposition: attachment'+(name ? '; filename="'+name+'"' : ''),'',bytes.toString('base64'));
  }
  return Buffer.from([...lines,'--m--',''].join('\r\n'));
}

test('Unnamed PDF, PNG and JPEG files have matching names on open, download and forward',async t=>{
  const {mail,put}=await fixture(t);
  const jpeg=await sharp(png).jpeg().toBuffer();
  const parts=[['application/pdf',Buffer.from(await doc.arrayBuffer())],['image/png',png],['image/jpeg',jpeg]];
  const opened=await mail.open('inbox:71:'+put('INBOX',multipart(parts)));
  const names=['bijlage-1.pdf','bijlage-2.png','bijlage-3.jpg'];
  assert.deepEqual(opened.files.map(item=>item.filename),names);
  const files=[];
  for(const item of opened.files){
    const file=await mail.file(opened.id,item.index);
    assert.equal(file.filename,item.filename);
    files.push(new File([file.content],file.filename,{type:file.contentType}));
  }
  assert.equal(record.recordFilesError(files),'');
  const {compose,raw}=harness(mail);
  assert.equal((await compose(message('<p>Doorsturen</p>',[],files))).status,'sent');
  const forwarded=await simpleParser(raw[0]);
  assert.deepEqual(forwarded.attachments.map(item=>item.filename),names);
  assert.deepEqual(forwarded.attachments.map(item=>item.content),parts.map(([,bytes])=>bytes));
});

test('Names are preserved and an extension is never guessed from an unchecked MIME declaration',async t=>{
  const {mail,put}=await fixture(t);
  const damaged=Buffer.from(png);
  damaged[42]^=255;
  const raw=multipart([['image/png',png,'origineel.PNG'],['image/png',png,'GeenPunt'],
    ['image/png',damaged],['application/pdf',png],['image/jpeg',png],['application/octet-stream',png]]);
  const opened=await mail.open('inbox:71:'+put('INBOX',raw));
  assert.deepEqual(opened.files.map(item=>item.filename),
    ['origineel.PNG','GeenPunt','bijlage-3','bijlage-4','bijlage-5','bijlage-6.png']);
  for(const item of opened.files)assert.equal((await mail.file(opened.id,item.index)).filename,item.filename);
});

test('Undecodable image data with valid header and trailer fails before saving or sending',async()=>{
  const {compose,raw,claims}=harness();
  const damaged=Buffer.from(png);
  damaged[42]^=255; // Bad IDAT, intact dimensions and IEND.
  assert.equal((await sharp(damaged).metadata()).width,1);
  const jpg=await sharp(png).jpeg().toBuffer();
  jpg.fill(0,jpg.indexOf(Buffer.from([0xff,0xda])),jpg.length-2);
  for(const file of [new File([damaged],'map.png',{type:'image/png'}),new File([jpg],'map.jpg',{type:'image/jpeg'})]){
    assert.equal(record.validAttachmentBytes(file.type,new Uint8Array(await file.arrayBuffer())),true);
    for(const action of ['draft','send']){
      for(const form of [message(html,[file],[]),message('<p>Test</p>',[],[file])]){
        form.set('action',action);
        await assert.rejects(compose(form),error=>error instanceof validation.Validation && error.message===inline.unreadableImage);
      }
    }
  }
  assert.equal(raw.length+claims.length,0);
});

test('Small compressed files cannot bypass the image pixel limit',async()=>{
  const bytes=await sharp({create:{width:5001,height:4000,channels:3,background:'#fff'}}).png().toBuffer();
  assert.ok(bytes.length<record.maxMailBytes);
  assert.equal(await attachments.verifiedExtension('image/png',bytes),'');
});
