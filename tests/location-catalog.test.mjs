import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const catalog=readFileSync(new URL('../src/lib/appointmentCatalog.ts',import.meta.url),'utf8');
const code=ts.transpileModule(catalog,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
function listOffers(rows,scheduled) {
  const db={
    from:()=>db,select:()=>db,order:()=>db,range:async()=>({data:rows}),
    rpc:name=>{
      assert.equal(name,'scheduled_location_offers');
      return {range:async (from,to)=>({data:scheduled.slice(from,to+1).map(id=>({id}))})};
    },
  };
  const exports={};
  vm.runInNewContext(code,{exports,require:name=>{
    if(name==='./supabase/server')return {getSupabaseAdmin:()=>db};
    assert.equal(name,'./mijndiadSync');
    return {};
  }});
  return exports.listOffers;
}
const online={
  id:'base',active:true,bookable:true,
  practitioners:{active:true,online_instructions:'Videolink',practitioner_settings:{requests_enabled:true}},
  appointment_types:{active:true,name:'Intake – online',channel:'online',duration_minutes:45,treatment_groups:{}},
};
const onsite=(id,changes={})=>({...online,id,location_id:id,place:{name:id,address:'Teststraat 1',active:true},...changes});
test('public locations need a matching roster and retain separate names, addresses and links',async()=>{
  const list=listOffers([online,onsite('Brugge'),onsite('Gent'),onsite('Leuven',{bookable:false}),
    onsite('Oostende',{place:{active:false}}),onsite('Antwerpen',{active:false})],
    [...Array.from({length:500},(_,i)=>'other-'+i),'Brugge','Leuven','Oostende','Antwerpen']);
  const rows=await list({publicOnly:true});
  assert.equal(rows.length,2);
  const physical=rows.find(o=>o.id==='Brugge');
  assert.equal(physical.name,'Intake');
  assert.equal(physical.channel,'in_person');
  assert.equal(physical.location,'Brugge · Teststraat 1');
  assert.equal(physical.instructions,'');
  const remote=rows.find(o=>o.id==='base');
  assert.equal(remote.name,'Intake – online');
  assert.equal(remote.instructions,'Videolink');
  assert.equal(remote.channel,'online');
  const staff=await list();
  assert.ok(staff.some(o=>o.id==='Gent'));
  assert.ok(staff.some(o=>o.id==='Leuven'));
  assert.ok(!staff.some(o=>o.id==='Oostende'));
});
