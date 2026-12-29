with added as (
  insert into public.platform_updates(slug,title,summary,body,next_step,status,category,audience,published,action_path,action_label)
  values ('praktijkmailbox','Je leest en beantwoordt je praktijkmail in je dashboard',
    'Open ‘Mailbox’ voor je mail van info@mygrowise.be. Je kunt vanuit een mail naar het dossier, een afspraak plannen of de eerdere mails met die cliënt bekijken.',
    $copy$Open ‘Mailbox’ en kies een bericht in ‘Postvak IN’. Klik op ‘Beantwoorden’ of ‘Doorsturen’. Wil je iemand zelf mailen? Kies ‘Nieuwe mail’ en typ een naam of één e-mailadres bij ‘Aan’. Controleer altijd het adres, zeker als verschillende cliënten het delen.

Bij ‘Sjabloon’ kun je bijvoorbeeld ‘Afspraak bevestigen’ kiezen. Klik op ‘Invullen’. Je ziet de naam en de eerstvolgende bevestigde afspraak als je een cliënt uit de lijst hebt gekozen. Bij ‘Betaling’ vul je het bedrag zelf in. Kijk de gegevens na. Via ‘Sjablonen beheren’ kun je ook je eigen teksten bewaren.

Met ‘Bijlage toevoegen’ kies je tot drie pdf’s of afbeeldingen in JPG of PNG, samen maximaal 3 MB. Gebruik mail voor praktische afspraken. Deel geen verslagen of medische gegevens via mail.

Kies ‘Concept bewaren’ om later verder te schrijven. Je vindt de mail dan onder ‘Concepten’. Klaar om te versturen? Kies ‘Controleren’, lees de mail na en klik dan op ‘Mail versturen’. Je vindt je mail terug in ‘Verzonden’.$copy$,
    'Klik op het vlaggetje naast een mail als je er nog op wilt terugkomen. Met ‘Opvolgen’ zie je die mails in de gekozen map. Via het belletje zie je hoeveel mails in je postvak nog ongelezen zijn.',
    'released','Werkruimte','dashboard',true,'/admin/mailbox','Open je mailbox')
  on conflict (slug) do nothing returning id,revision,status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select id,1,revision,status,'Zo vind je eerdere mails en plan je een afspraak',
 'Zie je de naam van een cliënt bij de mail? Kies ‘Dossier’, ‘Afspraak plannen’ of ‘Mailgeschiedenis’. Ook vanuit een actief dossier kun je ‘Mailgeschiedenis’ openen. Je ziet dan de mails voor dat adres uit ‘Postvak IN’, ‘Verzonden’ en ‘Archief’. Gebruiken twee mensen hetzelfde adres? Controleer dan bij wie de mail hoort.' from added
union all
select id,2,revision,status,'Je houdt hetzelfde mailadres',
 'Gebruik je ook Apple Mail of Webnode? Het is dezelfde mailbox. Als je een bericht verplaatst of leest, zie je dat ook daar zodra je mail is bijgewerkt. Bij twijfel over een verzending kijk je eerst in ‘Verzonden’. Verstuur de mail niet zomaar opnieuw.' from added;
