import type {Offer} from './appointmentCatalog';

type Choice = Pick<Offer,'channel'|'location'|'locationId'|'locationName'|'locationAddress'|'practitionerId'>;
export function locationKey(offer:Choice){
  if(offer.channel==='online') return 'online';
  // Older onsite offers have no practice_locations record.
  return offer.locationId || 'praktijk-'+offer.practitionerId+'-'+offer.location.trim();
}

export function bookingLocations<T extends Choice>(offers:T[], requested:string|null){
  const places=new Map<string,{key:string;name:string;address:string}>();
  for(const offer of offers){
    const key=locationKey(offer);
    if(places.has(key))continue;
    places.set(key,{
      key,name:key==='online'?'Online':offer.locationName||offer.location||'In de praktijk',
      address:key==='online'?'':offer.locationAddress||'',
    });
  }
  const options=[...places.values()].sort((a,b)=>Number(b.key==='online')-Number(a.key==='online')||a.name.localeCompare(b.name,'nl'));
  const selected=requested?places.get(requested):options.length===1?options[0]:undefined;
  return {options,selected,expired:!!requested&&!selected,items:selected?offers.filter(o=>locationKey(o)===selected.key):[]};
}

export function bookingListUrl(slug:string,place:string){
  const query=new URLSearchParams();
  if(slug) query.set('therapeut',slug);
  query.set('locatie',place);
  return '/afspraak?'+query.toString()+'#locatie';
}

export function bookingPlace(channel:unknown,location:unknown){
  if(channel==='online')return 'Online';
  return String(location||'').trim() || (channel==='in_person'?'In de praktijk':'');
}

// Online is already shown beside the duration on public booking screens.
export function bookingTitle(offer: Pick<Offer,'name'|'channel'>) {
  return offer.channel==='online' ? offer.name.replace(/\s*[-–—]\s*online\s*$/i,'') : offer.name;
}
