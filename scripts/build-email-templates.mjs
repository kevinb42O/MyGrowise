import {mkdirSync,writeFileSync} from 'node:fs';
import {renderEmail,escapeEmailHtml} from '../src/lib/emailTemplate.ts';
import {bookingMailContent} from '../src/lib/bookingMailContent.ts';

const link={url:'{{ .ConfirmationURL }}'};
const personal='Deze link is alleen voor jou. Deel hem niet met anderen.';
const templates={
 confirmation:{
  subject:'Bevestig je e-mailadres — MyGrowise',
  title:'Welkom bij MyGrowise!',
  preheader:'Nog één stap om je account te gebruiken.',
  paragraphs:['Fijn dat je er bent. Bevestig even dat dit je e-mailadres is. Daarna kan je aan de slag met je account.'],
  action:{...link,label:'Bevestig mijn e-mailadres'},
  note:`${personal} Heb je geen account aangemaakt? Dan mag je deze mail negeren.`,
 },
 recovery:{
  subject:'Kies een nieuw wachtwoord voor MyGrowise',
  title:'Je wachtwoord vergeten?',
  preheader:'Met deze link kies je zelf een nieuw wachtwoord.',
  paragraphs:['Dat kan gebeuren. Je kan hier een nieuw wachtwoord kiezen. Je huidige wachtwoord blijft werken tot je het nieuwe opslaat.'],
  action:{...link,label:'Kies een nieuw wachtwoord'},
  note:`Heb je geen nieuw wachtwoord gevraagd? Dan mag je deze mail negeren. ${personal}`,
 },
 invite:{
  subject:'Je uitnodiging voor MyGrowise',
  title:'Welkom bij MyGrowise!',
  preheader:'Kies je wachtwoord om je account te activeren.',
  paragraphs:['Fijn dat je erbij komt. We hebben een account voor je klaargezet. Kies zelf een wachtwoord om te beginnen.'],
  action:{...link,label:'Activeer mijn account'},
  note:`${personal} Komt deze uitnodiging onverwacht? Open de link dan niet en mail ons op info@mygrowise.be.`,
 },
 magic_link:{
  subject:'Je persoonlijke inloglink voor MyGrowise',
  title:'Welkom terug!',
  preheader:'Je kan meteen inloggen, zonder wachtwoord.',
  paragraphs:['Hier is de link die je vroeg. Je kan er meteen mee inloggen, zonder je wachtwoord in te vullen.'],
  action:{...link,label:'Log in op MyGrowise'},
  note:`${personal} Heb je geen link gevraagd? Dan mag je deze mail negeren.`,
 },
 email_change:{
  subject:'Bevestig de wijziging van je e-mailadres — MyGrowise',
  title:'Een ander e-mailadres gebruiken?',
  preheader:'Bevestig dat je het e-mailadres van je account wil wijzigen.',
  paragraphs:['Wil je voortaan met een ander e-mailadres inloggen? Bevestig de wijziging dan hier.','Krijg je op beide adressen een mail van ons? Bevestig de wijziging dan in allebei de mails.'],
  action:{...link,label:'Bevestig de wijziging'},
  note:`Heb je dit niet gevraagd? Open de link dan niet en mail ons op info@mygrowise.be. ${personal}`,
 },
 reauthentication:{
  subject:'Je beveiligingscode — MyGrowise',
  title:'Hier is je code',
  preheader:'Vul de code in op de pagina waar je hem hebt aangevraagd.',
  paragraphs:['Ga terug naar de pagina van MyGrowise waar je deze code hebt gevraagd. Vul hem daar in om verder te gaan.'],
  details:[['Je code','{{ .Token }}']],
  note:'Hou deze code voor jezelf. Ook wij zullen je nooit vragen om hem door te sturen. Heb je geen code gevraagd? Dan mag je deze mail negeren.',
 },
};
mkdirSync('supabase/templates',{recursive:true});mkdirSync('output/email-preview',{recursive:true});
const config={};
for(const [kind,content] of Object.entries(templates)){
 const html=renderEmail(content);writeFileSync(`supabase/templates/${kind}.html`,html+'\n');
 writeFileSync(`output/email-preview/auth-${kind}.html`,html+'\n');
 writeFileSync(`output/email-preview/auth-${kind}.txt`,html+'\n');
 writeFileSync(`output/email-preview/auth-${kind}.source.html`,`<!doctype html><html lang="nl"><meta charset="utf-8"><title>Mailbron ${kind}</title><textarea aria-label="Mailbron" style="width:95vw;height:90vh">${escapeEmailHtml(html)}</textarea></html>`);
 config[`mailer_subjects_${kind}`]=content.subject;config[`mailer_templates_${kind}_content`]=html;
 writeFileSync(`output/email-preview/${kind}.html`,html.replaceAll('{{ .ConfirmationURL }}','https://www.mygrowise.be/account/bevestigingslink?example=1').replaceAll('{{ .Token }}','123456'));
}
writeFileSync('output/email-preview/supabase-auth-templates.json',JSON.stringify(config,null,2)+'\n');
const payload={name:'Anne',appointment:'Psychologiesessie – online',practitioner:'Margot',startsAt:'2026-11-12T09:00:00Z',endsAt:'2026-11-12T09:50:00Z',channel:'online',instructions:'Kies een rustige plek waar je vrijuit kan praten.'};
for(const kind of ['confirmation','reminder','rescheduled','cancelled'])writeFileSync(`output/email-preview/appointment-${kind}.html`,bookingMailContent(kind,payload).html);
writeFileSync('output/email-preview/purchase.html',renderEmail({title:'Bedankt voor je betaling!',preheader:'Je betaling is binnen.',greeting:'Dag Anne,',paragraphs:['Je betaling is binnen. Je kan je materiaal meteen openen via ‘Mijn aankopen’.'],details:[['Referentie','MG-VOORBEELD'],['Bedrag','€ 89,00']],action:{label:'Open mijn aankopen',url:'https://www.mygrowise.be/aankopen'},note:'Deze link is alleen voor jou. Hij werkt één keer en is 30 minuten geldig. Deel hem niet. Via ‘Mijn aankopen’ kan je altijd een nieuwe link aanvragen.'}));
writeFileSync('output/email-preview/index.html','<!doctype html><html lang="nl"><meta charset="utf-8"><title>MyGrowise mailvoorbeelden</title><body style="font:18px/1.8 Arial;background:#fbf8f2;color:#173d35;padding:32px"><h1>MyGrowise mailvoorbeelden</h1>'+['appointment-confirmation','appointment-reminder','appointment-rescheduled','appointment-cancelled','purchase',...Object.keys(templates)].map(kind=>`<p><a href="${kind}.html">${kind}</a></p>`).join('')+'</body></html>');
console.log('Generated 6 Supabase Auth templates and synthetic visual previews. No mail sent.');
