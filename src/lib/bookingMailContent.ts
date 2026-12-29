import {patientGreeting} from './patientSalutation.ts';
import {renderMessage,emailUrl,type EmailContent} from './emailTemplate.ts';
export type BookingMailPayload={name:string;salutation?:string;appointment:string;practitioner:string;startsAt:string;endsAt:string;channel:string;location?:string;instructions?:string};
export function bookingMailContent(kind:string,p:BookingMailPayload,origin='https://www.mygrowise.be') {
 const cancelled=kind==='cancelled';
 const online=p.channel==='online';
 const includeGuidance=kind==='confirmation'||kind==='reminder';
 const base=emailUrl(origin);
 const site=base.startsWith('http') ? new URL(base).origin : 'https://www.mygrowise.be';
 const account=`${site}/account/begeleiding`;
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
 const sections: NonNullable<EmailContent['sections']>=[];
 if (includeGuidance) {
   sections.push({
     title:'Waar vind je je afspraken?',
     body:'Kies ‘Bekijk mijn afspraken’ en log in met hetzelfde e-mailadres als voor je afspraak. Je ziet je afspraken onder ‘Mijn begeleiding’. Nog geen account? Kies bij het inloggen ‘Maak er één aan’ en bevestig je e-mailadres via de mail die je krijgt. Zie je je afspraak nog niet? Antwoord op deze mail, dan kijken we of je account al aan je dossier is gekoppeld.',
   });
 }
 if (!cancelled && online) sections.push({title:'Hoe neem je deel?',body:'Vijf minuten voor je afspraak krijg je een mail met de link naar Google Meet. Open die link om deel te nemen aan je gesprek.'});
 if (!cancelled && p.instructions) sections.push({title:'Voor je gesprek',body:p.instructions});
 if (includeGuidance) {
   sections.push({
     title:'Kan je niet komen?',
     body:'Mail je behandelaar minstens 48 uur voor je afspraak. Ken je het adres niet? Mail dan naar info@mygrowise.be. Annuleer je later of kom je niet opdagen, dan rekenen we de afspraak alleen aan als we dat vóór de boeking met je hebben afgesproken. Bij ziekte kan je je afwezigheid verantwoorden met een doktersbriefje. Vraag je behandelaar hoe je dat veilig kan bezorgen.',
   },{
     title:'Wil je jezelf beter leren kennen?',
     body:'Waarom reageer je in de ene situatie anders dan in de andere? Met het persoonlijkheidsprofiel ontdek je je sterke kanten en hoe je met lastige momenten omgaat.',
     link:{label:'Ontdek het Persoonlijkheidsprofiel voor volwassenen',url:`${site}/profielen/persoonlijkheidsprofiel-volwassenen`},
   });
 }
 return renderMessage(`${subject} — MyGrowise`,{
   title,preheader:cancelled?'Je hoeft verder niets te doen.':kind==='rescheduled'?'Hier vind je de nieuwe datum en het uur.':'Hier vind je de datum, het uur en de praktische afspraken.',
   greeting:patientGreeting(p.name,p.salutation),paragraphs:[intro],
   details:[['Afspraak',p.appointment],['Met',p.practitioner],['Datum',date],['Uur',hours],
     ...(cancelled?[]:[['Waar',online?'Online via Google Meet':p.location||'Vraag het adres even na bij de praktijk'] as [string,string]])],
   sections,action:{label:'Bekijk mijn afspraken',url:account},
   note:cancelled?undefined:'Heb je nog een praktische vraag? Antwoord gerust op deze mail.',
 });
}
