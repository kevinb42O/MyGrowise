import {patientGreeting} from './patientSalutation.ts';
import {renderMessage,emailUrl} from './emailTemplate.ts';
export type BookingMailPayload={name:string;salutation?:string;appointment:string;practitioner:string;startsAt:string;endsAt:string;channel:string;location?:string;instructions?:string};
export function bookingMailContent(kind:string,p:BookingMailPayload,origin='https://www.mygrowise.be') {
 const cancelled=kind==='cancelled';
 const online=p.channel==='online';
 const account=`${(emailUrl(origin)||'https://www.mygrowise.be').replace(/\/$/,'')}/account/begeleiding`;
 const time=new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',hour:'2-digit',minute:'2-digit'});
 const start=new Date(p.startsAt);
 const date=new Intl.DateTimeFormat('nl-BE',{timeZone:'Europe/Brussels',dateStyle:'full'}).format(start);
 const hours=`${time.format(start)} – ${time.format(new Date(p.endsAt))} (Belgische tijd)`;
 const [subject,title,intro]=cancelled
   ? ['Je afspraak is geannuleerd','Je afspraak is geannuleerd','Je mag deze afspraak uit je agenda halen. Wil je een ander moment afspreken? Antwoord gerust op deze mail.']
   :kind==='rescheduled'
   ? ['Je afspraak is verplaatst','Je nieuwe afspraak staat vast','Hier vind je de nieuwe datum en het uur. Het vorige tijdstip mag je uit je agenda halen.']
   :kind==='reminder'
   ? ['Herinnering aan je afspraak','Tot binnenkort!',`We zien je op ${date} om ${time.format(start)} uur (Belgische tijd). We zetten alles nog even voor je op een rij.`]
   : ['Je afspraak is bevestigd','Je afspraak staat vast','Fijn dat je een afspraak hebt gemaakt. Hier vind je alle praktische informatie voor je gesprek.'];
 const sections=[];
 if (!cancelled && online) sections.push({title:'Hoe neem je deel?',body:'Vijf minuten voor je afspraak krijg je een mail met de link naar Google Meet. Open die link om deel te nemen aan je gesprek.'});
 if (!cancelled && p.instructions) sections.push({title:'Voor je gesprek',body:p.instructions});
 return renderMessage(`${subject} — MyGrowise`,{
   title,preheader:cancelled?'Je hoeft verder niets te doen.':kind==='rescheduled'?'Hier vind je de nieuwe datum en het uur.':'Hier vind je de datum, het uur en de praktische afspraken.',
   greeting:patientGreeting(p.name,p.salutation),paragraphs:[intro],
   details:[['Afspraak',p.appointment],['Met',p.practitioner],['Datum',date],['Uur',hours],
     ...(cancelled?[]:[['Waar',online?'Online via Google Meet':p.location||'Vraag het adres even na bij de praktijk'] as [string,string]])],
   sections,action:{label:'Bekijk mijn afspraken',url:account},
   note:cancelled?undefined:'Heb je nog een praktische vraag? Antwoord gerust op deze mail.',
 });
}
