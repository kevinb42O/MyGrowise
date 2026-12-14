import {useMemo,useState} from 'react';
type Slot={startsAt:string;endsAt:string};
const brussels={timeZone:'Europe/Brussels'};
const localDay=new Intl.DateTimeFormat('sv-SE',{...brussels,year:'numeric',month:'2-digit',day:'2-digit'});
const localTime=new Intl.DateTimeFormat('nl-BE',{...brussels,hour:'2-digit',minute:'2-digit'});
const fullDay=new Intl.DateTimeFormat('nl-BE',{dateStyle:'full',timeZone:'UTC'});
const dayOf=(value:string)=>localDay.format(new Date(value));

export default function BookingSlots({slots,selected='',guestPath}:{
 slots:Slot[];selected?:string;guestPath?:string;
}){
 const byDate=useMemo(()=>{
   const map=new Map<string,Slot[]>();
   for(const slot of slots){
     const key=dayOf(slot.startsAt);
     if(!map.has(key))map.set(key,[]);
     map.get(key)!.push(slot);
   }
   return map;
 },[slots]);
 const initial=slots.find(s=>s.startsAt===selected)||slots[0];
 const [day,setDay]=useState(initial?dayOf(initial.startsAt):'');
 const [month,setMonth]=useState((initial?dayOf(initial.startsAt):dayOf(new Date().toISOString())).slice(0,7));
 const [choice,setChoice]=useState(slots.some(s=>s.startsAt===selected)?selected:'');
 const months=[...new Set([...byDate.keys()].map(d=>d.slice(0,7)))].sort();
 const index=months.indexOf(month);
 const [year,m]=month.split('-').map(Number),first=new Date(Date.UTC(year,m-1,1));
 const offset=(first.getUTCDay()+6)%7;
 const days=Array.from({length:42},(_,i)=>new Date(Date.UTC(year,m-1,i-offset+1)).toISOString().slice(0,10));
 function chooseDay(date:string){
   if(date===day)return;
   setDay(date);setMonth(date.slice(0,7));setChoice('');
 }
 function move(step:number){
   const next=months[index+step];
   const date=next&&[...byDate.keys()].find(d=>d.startsWith(next));
   if(date)chooseDay(date);
 }
 const next=encodeURIComponent((guestPath||'')+(choice?'?moment='+Date.parse(choice):''));
 return <fieldset className="practice-card booking-slots"><legend>1. Kies een datum en tijd</legend>
 {!slots.length?<p>Voor dit gesprek is er nu geen plek vrij. Vraag de praktijk gerust wanneer je terechtkan.</p>:<>
 <div className="booking-calendar-head"><button type="button" className="practice-button secondary" aria-label="Vorige maand" disabled={index<=0} onClick={()=>move(-1)}>←</button><strong aria-live="polite">{new Intl.DateTimeFormat('nl-BE',{month:'long',year:'numeric',timeZone:'UTC'}).format(first)}</strong><button type="button" className="practice-button secondary" aria-label="Volgende maand" disabled={index===months.length-1} onClick={()=>move(1)}>→</button></div>
 <div className="booking-days">{['ma','di','wo','do','vr','za','zo'].map(d=><span key={d}>{d}</span>)}{days.map(d=>d.startsWith(month)?<button key={d} type="button" disabled={!byDate.has(d)} className={day===d?'selected':''} aria-pressed={day===d} aria-label={fullDay.format(new Date(d+'T12:00:00Z'))} onClick={()=>chooseDay(d)}>{Number(d.slice(-2))}{byDate.has(d)&&<small>vrij</small>}</button>:<span key={d} aria-hidden="true"/>)}</div>
 <p className="practice-muted">Op de gekleurde dagen is er nog plaats. Je ziet de uren in Belgische tijd.</p>
 <p aria-live="polite"><strong>{fullDay.format(new Date(day+'T12:00:00Z'))}</strong></p>
 <div className="booking-times" aria-label="Beschikbare uren">{byDate.get(day)?.map(s=><label key={s.startsAt}><input type="radio" name="starts_at" value={s.startsAt} required checked={choice===s.startsAt} onChange={()=>setChoice(s.startsAt)}/><span>{localTime.format(new Date(s.startsAt))}</span></label>)}</div>
 <p aria-live="polite">{choice?'Gekozen op '+new Intl.DateTimeFormat('nl-BE',{...brussels,dateStyle:'full',timeStyle:'short'}).format(new Date(choice)):'Welk uur past voor jou?'}</p>
 {guestPath&&<><h2>Meld je aan om te boeken</h2>
   <p>We onthouden je keuze en controleren het uur opnieuw na het aanmelden. Je afspraak staat pas vast na je bevestiging.</p>
   <div className="practice-actions"><a className="practice-button" href={'/account/inloggen?next='+next}>Inloggen</a>
   <a className="practice-button secondary" href={'/account/aanmaken?next='+next}>Account aanmaken</a></div></>}
 </>}
 </fieldset>;
}
