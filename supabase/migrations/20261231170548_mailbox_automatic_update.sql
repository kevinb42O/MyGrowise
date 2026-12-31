-- Renew the existing mailbox guide once, keeping the previous instructions and read history.
with changed as (
  update public.platform_updates u
  set title='Je kunt automatische mails nalezen en je eigen mails opvolgen',
      summary='Je ziet wanneer een afspraakbevestiging vertrok en kunt de tekst van nieuwe automatische mails nalezen. Je vindt antwoorden bij elkaar, je concept wordt vanzelf bewaard en je kunt kiezen wanneer je op een mail wilt terugkomen.',
      body=$copy$Open ‘Mailbox’ en kies ‘Automatische mails’ naast ‘Verzonden’. Op je gsm tik je eerst op de mapnaam, bijvoorbeeld ‘Postvak IN’. Typ een naam of e-mailadres en kies het vergrootglas. Met ‘Categorie’ kies je bijvoorbeeld ‘Afspraken’. Via ‘Alle statussen’ kun je alleen de verzonden of geplande mails tonen.

Open een mail om te zien wat de status betekent. Kies bij een nieuwe verzonden mail ‘Verzendkopie bekijken’. Je kunt de verstuurde tekst tot een jaar nalezen. Persoonlijke toegangslinks zijn verborgen. Bij een oudere of geplande afspraakmail kun je met ‘Voorbeeld bekijken’ zien hoe de mail er met de huidige tekst uitziet. De verstuurde tekst kan daarvan afwijken.

Wil je teruglezen wat je al hebt geantwoord? Open de mail en kies onder de tekst ‘Gesprek bekijken’. Kies een van de antwoorden. Met ‘Terug’ ga je weer naar de vorige mail.

Wil je morgen iemand terugmailen? Open de mail en kies ‘Opvolgdatum’, ‘Morgen’ en ‘Datum bewaren’. Kies in ‘Postvak IN’ de filter ‘Opvolgen’. Je ziet ook je gemarkeerde mails uit ‘Verzonden’ en ‘Archief’. De vroegste datum staat bovenaan. Ben je klaar? Tik op het gekleurde vlaggetje om de opvolging te stoppen.

Als je even stopt met typen, bewaart je mailbox je concept. Wacht tot je ‘Concept automatisch bewaard’ ziet voor je het tabblad sluit. Wil je later verder schrijven? Kies ‘Concepten’, open de mail en kies ‘Concept bewerken’.

Wil je alleen de mails naar het adres van één cliënt zien? Open ‘Mailgeschiedenis’ in het dossier en kies ‘Automatische mails’. Controleer de naam als meerdere mensen hetzelfde adres gebruiken. Onder ‘Eigen mails’ vind je jullie andere berichten terug.

Wil je op je gsm een bericht uit ‘Postvak IN’ verplaatsen? Open de mail en tik op ‘Verplaats’. Je ziet dan de keuzes ‘Archiveren’, ‘Naar spam’ en ‘Naar prullenbak’.

$copy$ || u.body,
      next_step='Bij ‘Verzonden’ weet je dat de maildienst de mail heeft aanvaard. Je ziet niet of de ontvanger hem kreeg of las. Twijfel je? Vraag het eerst even na voor je opnieuw mailt. Bij ‘Huidig adres’ kan het adres intussen veranderd zijn.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Zo kijk je na of je mail vertrokken is')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Zo kijk je na of je mail vertrokken is',
       'Kies ‘Automatische mails’ voor afspraken, bestellingen, support, contactvragen en aankooplinks. Wil je weten wat er misliep? Kies bij ‘Alle statussen’ de optie ‘Mislukt’ en open de mail. Via ‘Open Mailopvolging’ kun je de verzending verder nakijken. Met ‘Filters wissen’ zie je de hele lijst weer.'
from changed c;
