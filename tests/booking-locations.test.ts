import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bookingListUrl,bookingLocations,bookingPlace} from '../src/lib/bookingLocations.ts';

const online={practitionerId:'a',channel:'online',location:'',type:'Intake'};
const brugge={...online,channel:'in_person',location:'Brugge · Markt 1',locationId:'a1',locationName:'Brugge',locationAddress:'Markt 1'};
const gent={...brugge,locationId:'a2',location:'Gent',locationName:'Gent',locationAddress:'',type:'Vervolg'};
const offers=[gent,brugge,online,{...online,type:'Vervolg'}];
test('a single location is automatic, multiple locations require a choice',()=>{
  assert.equal(bookingLocations([online],null).selected?.key,'online');
  assert.deepEqual(bookingLocations([brugge],null).items,[brugge]);
  const start=bookingLocations(offers,null);
  assert.deepEqual(start.options.map(p=>p.name),['Online','Brugge','Gent']);
  assert.deepEqual(start.items,[]);
  assert.deepEqual(bookingLocations(offers,'a1').items,[brugge]);
  assert.deepEqual(bookingLocations(offers,'online').items.map(o=>o.type),['Intake','Vervolg']);
});
test('withdrawn locations never silently switch a client to online',()=>{
  const result=bookingLocations([online],'a1');
  assert.ok(result.expired);
  assert.equal(result.items.length,0);
  assert.equal(bookingListUrl('therapeut','a1'),'/afspraak?therapeut=therapeut&locatie=a1#locatie');
});
test('same-named locations stay separate and account labels follow the booking snapshot',()=>{
  const other={...brugge,practitionerId:'b',locationId:'b1',locationAddress:'Markt 2'};
  assert.deepEqual(bookingLocations([other,brugge],'b1').items,[other]);
  assert.equal(bookingPlace('online',''), 'Online');
  assert.equal(bookingPlace('in_person',brugge.location),'Brugge · Markt 1');
  assert.equal(bookingPlace(null,null),'');
});
