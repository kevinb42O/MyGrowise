import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { validReport } from '../src/lib/commerce/reportFiles.ts';
import * as pricing from '../src/lib/catalog/pricing.ts';

const source = readFileSync(new URL('../src/pages/api/admin/afnames/[id].ts',import.meta.url),'utf8');
const code = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const pdf = size => new Blob(['%PDF-1.7\n',new Uint8Array(size-14),'%%EOF']);
const MB = 1024*1024;

test('een afnamerapport mag 1, 6 of 15 MB groot zijn en moet een herkenbaar einde hebben',async()=>{
  for (const size of [MB,6*MB,15*MB]) assert.ok(await validReport(pdf(size)));
  for (const file of [pdf(15*MB+1),new Blob(['%PDF-1.7']),new Blob(['tekst %%EOF'])])
    assert.equal(await validReport(file),false);
});

test('afname gebruikt een privé-upload, bindt de pdf aan de juiste koper en publiceert pas na controle',async()=>{
  const [id,buyer,actor,order] = Array.from({length:4},()=>crypto.randomUUID());
  const base = buyer+'/'+id+'/';
  const delivery={id,buyer_id:buyer,report_path:base+'vorig.pdf',updated_at:'v1',order_items:{order_id:order}};
  const objects=new Map([[delivery.report_path,pdf(1024)]]);
  const saves=[], signed=[], removed=[];
  let fail=false;
  const bucket={
    createSignedUploadUrl: async(path,opts)=>{assert.equal(opts.upsert,false);signed.push(path);return {data:{signedUrl:'https://test.invalid/upload'}}},
    download:async path=>({data:objects.get(path)}),
    remove:async paths=>removed.push(...paths)
  };
  const db={
    storage:{from:name=>{assert.equal(name,'assessment-reports');return bucket;}},
    rpc:async(name,fields)=>{assert.equal(name,'update_assessment_delivery');saves.push(fields);return {error:fail};},
  };
  const deps={
    adminAuth:{isTrustedFormOrigin:r=>r.headers.get('origin')==='https://test.invalid'},
    'catalog/pricing':pricing,'catalog/mail':{deliverCommerceMail:async()=>{throw Error('offline');}},
    'catalog/server':{getDelivery:async()=>delivery,deliveryStatusLabel:{received:'Antwoorden ontvangen'}},
    'commerce/purchases':{privateHeaders:{'cache-control':'private, no-store'}},
    'commerce/profileReports':{reportBucket:'assessment-reports'},'commerce/reportFiles':{validReport},
    'supabase/server':{getSupabaseAdmin:()=>db},
  };
  const exports={};
  runInNewContext(code,{exports,require:key=>deps[key.split('lib/')[1]],Response,URL,crypto});
  const send=(fields={},role='super_admin',origin='https://test.invalid')=>exports.POST({
    request:new Request('https://test.invalid/api/admin/afnames/'+id,{method:'POST',headers:{origin,accept:'application/json'},
      body:new URLSearchParams({status:'received',version:'v1',instructions:' Mijn uitleg ',...fields})}),
    params:{id},locals:{adminUser:{sub:actor,roles:[role]}},
  });
  assert.equal((await send({action:'start'},'support')).status,403);
  assert.equal((await send({action:'start'},'super_admin','https://other.invalid')).status,403);
  assert.equal((await send({action:'start',externalUrl:'http://test.invalid'})).status,400);
  assert.equal((await send({action:'start',version:'old'})).status,409);
  assert.equal((await send({report:'../foreign.pdf'})).status,400);
  assert.equal(signed.length,0);
  const started=await send({action:'start'});
  assert.match(started.headers.get('cache-control'),/no-store/);
  const {report,uploadUrl}=await started.json();
  assert.ok(pricing.isUuid(report));
  assert.equal(uploadUrl,'https://test.invalid/upload');
  assert.deepEqual(signed,[base+report+'.pdf']);
  assert.equal((await send({report})).status,409);
  objects.set(signed[0],new Blob(['%PDF-incomplete']));
  assert.equal((await send({report})).status,400);
  assert.deepEqual(removed,[signed[0]]);
  assert.equal(saves.length,0);
  objects.set(signed[0],pdf(6*MB));
  fail=true;
  assert.equal((await send({report})).status,503);
  assert.deepEqual(removed,[signed[0]]);
  fail=false;
  assert.equal((await send({report})).status,200);
  assert.equal(saves.at(-1).p_report,signed[0]);
  assert.equal(saves.at(-1).p_instructions,'Mijn uitleg');
  assert.equal((await send()).status,200);
  assert.equal(saves.at(-1).p_report,null);
  assert.equal(removed.includes(delivery.report_path),false);
});
