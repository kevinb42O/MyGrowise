import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
const {outputFiles} = buildSync({stdin:{contents:`export * from './src/lib/blockPlan';export * from './src/lib/blockPattern';`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'});
const {prepareBlocks,generateDates,occurrence,patternFor,initialPattern}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].contents).toString('base64'));
const make=(day,overrides={})=>({...patternFor(day+'T12:30',day+'T14:00'),repeat:'week',stop:'count',count:5,...overrides});
const dates=pattern=>generateDates(pattern).dates;
const proposal=(rule,extra={})=>({action:'create',pattern:rule,scope:'one',id:null,version:null,skip:[],...extra});
const rule=make('2027-01-04',{interval:2,stop:'until',until:'2027-03-01'});
const base=prepareBlocks(proposal(rule,{skip:['2027-02-01']}),null,0);
const rows=base.payload.items.map((row,i)=>({original_day:row.day,id:String(i),series_id:'s',starts_at:row.start,ends_at:row.end,private_reason:null,adjusted:false}));
const ctx={series:base.payload.next,current:rows[1],future:rows,version:'v'};
const change=(action,scope,more={})=>proposal(initialPattern(ctx,action,scope),{id:'1',version:'v',action,scope,...more});
test('Two-week recurrence includes its end date and skipping does not move the cycle',()=>{
  assert.deepEqual(dates(rule),['2027-01-04','2027-01-18','2027-02-01','2027-02-15','2027-03-01']);
  assert.equal(base.payload.items.length,4);
  assert.deepEqual(base.payload.next.skipped,['2027-02-01']);
  assert.deepEqual(dates(make('2027-01-06',{interval:2,days:[1,3],count:4})),['2027-01-06','2027-01-18','2027-01-20','2027-02-01']);
});
test('Gregorian monthly dates, ordinal and last weekday, including leap day',()=>{
  const jan=make('2027-01-31',{repeat:'month',count:3});
  assert.deepEqual(dates(jan),['2027-01-31','2027-03-31','2027-05-31']);
  assert.deepEqual(generateDates(jan).missing,['2027-02','2027-04']);
  assert.deepEqual(dates({...jan,monthly:'last'}),['2027-01-31','2027-02-28','2027-03-28']);
  assert.deepEqual(dates({...jan,monthly:'ordinal'}),['2027-01-31','2027-05-30','2027-08-29']);
  assert.deepEqual(dates(make('2028-01-29',{repeat:'month',count:2})),['2028-01-29','2028-02-29']);
  assert.equal(dates(make('2028-01-01',{repeat:'day',count:366})).length,366);
  assert.throws(()=>dates(make('2027-01-01',{repeat:'day',count:366})),/twaalf/);
  assert.throws(()=>dates(make('2027-01-01',{days:[]})),/weekdag/);
});
test('Local clock stays fixed across both DST transitions, whole days last 23/25 hours',()=>{
  for (const [day,length,hour] of [['2027-03-28',23,'10:30'],['2027-10-31',25,'11:30']]){
    const p=make(day);
    const whole=occurrence({...p,allDay:true},day);
    assert.equal((Date.parse(whole.end)-Date.parse(whole.start))/3600000,length);
    assert.equal(occurrence(p,day).start.slice(11,16),hour);
    const invalid=prepareBlocks(proposal({...p,start:day+'T02:15'}),null,0);
    assert.match(invalid.dates[0].conflict,/klokwissel/);
  }
  assert.throws(()=>occurrence({...rule,end:'2027-01-04T11:00'},'2027-01-04'),/eindtijd/);
});
test('Single, following and all scopes retain skips and moved dates, preserving history',()=>{
  const single=prepareBlocks(change('remove','one'),ctx,0);
  assert.deepEqual(single.payload.remove,['1']);
  assert.ok(single.payload.previous.skipped.includes('2027-01-18'));
  const split=prepareBlocks(change('edit','from'),ctx,0);
  assert.deepEqual(split.payload.remove,['1','2','3']);
  assert.equal(split.payload.previous.through,'2027-01-17');
  assert.equal(split.payload.next.skipped[0],'2027-02-01');
  assert.deepEqual(split.payload.items.map(i=>i.day),['2027-01-18','2027-02-15','2027-03-01']);
  const future=rows.map((r,i)=>i===2?{...r,adjusted:true,starts_at:'2027-02-16T08:30:00Z',ends_at:'2027-02-16T09:30:00Z'}:r);
  const edit=prepareBlocks(change('edit','all'),{...ctx,future},0);
  assert.equal(edit.payload.items[2].start,future[2].starts_at);
  const other=prepareBlocks(change('edit','all',{pattern:{...rule,days:[2]}}),{...ctx,future},0);
  assert.ok(other.warnings.length===2 && other.payload.items.some(i=>i.detached));
  const later=prepareBlocks(change('remove','all'),{...ctx,future:rows.slice(1)},0);
  assert.deepEqual(later.payload.remove,['1','2','3']);
  assert.throws(()=>prepareBlocks(change('edit','one'),{...ctx,version:'new'},0),/agenda_changed/);
  assert.throws(()=>prepareBlocks(change('edit','one'),ctx,Date.parse(rows[1].starts_at)),/begonnen/);
});
test('Extending respects the original cycle and never rewrites the existing dates',()=>{
  const extend=prepareBlocks(change('extend','one',{pattern:{...rule,stop:'count',count:2}}),ctx,0);
  assert.deepEqual(extend.payload.items.map(i=>i.day),['2027-03-15','2027-03-29']);
  assert.deepEqual(extend.payload.remove,[]);
  assert.equal(extend.payload.previous.through,'2027-03-29');
  assert.equal(extend.payload.next,null);
});
test('Editing all future dates cannot bring back a removed first date',()=>{
  const skipped={...ctx,future:rows.slice(1),series:{...ctx.series,skipped:['2027-01-04','2027-02-01']}};
  const edit=prepareBlocks(change('edit','all',{pattern:rule}),skipped,Date.parse('2026-12-01'));
  assert.equal(edit.dates[0].skipped,true);
  assert.equal(edit.payload.items.length,3);
});
test('Recurring roster exceptions retain their own offer and location when the series is changed',()=>{
  const roster={location:'online',offers:['offerA']};
  const moved={location:'in_person:Test',offers:null};
  const pattern={...rule,roster};
  const future=rows.map((r,i)=>({...r,roster:i===1?moved:roster,adjusted:i===1}));
  const context={...ctx,series:{...ctx.series,pattern},future,current:future[1]};
  const edited=prepareBlocks(change('edit','all',{pattern}),context,0);
  assert.equal(edited.payload.bookable,true);
  assert.deepEqual(edited.payload.items[1].roster,moved);
  assert.deepEqual(initialPattern(context,'edit','one').roster,moved);
  assert.deepEqual(edited.payload.next.pattern.roster,roster);
  const extended=prepareBlocks(change('extend','one',{pattern:{...pattern,stop:'count',count:2}}),context,0);
  assert.equal(extended.payload.items.length,2);
  assert.ok(extended.payload.items.every(d=>d.roster===roster));
  assert.throws(()=>prepareBlocks(change('edit','one'),context,0),/soort blok/);
  assert.throws(()=>prepareBlocks(proposal({...pattern,roster:{...roster,offers:[]}}),null,0),/afspraaktype/);
  assert.throws(()=>prepareBlocks(proposal({...pattern,allDay:true}),null,0),/dezelfde dag/);
});
