-- Keep earlier comments, event history and the link to the same guide.
with renewed as (
  update public.platform_updates u
  set title='Je kunt de informatiemail zelf versturen',
      summary='Je kiest zelf welke overgezette cliënten de mail krijgen. Iedereen krijgt een aparte mail en ziet alleen het eigen adres.',
      body=$copy$Open ‘Mailopvolging’ en kies ‘Informatiemail’. Bij ‘Je mail’ kun je het onderwerp en de tekst aanpassen. Wil je later verdergaan? Kies ‘Concept opslaan’. Daarmee verstuur je nog niets.

Vink bij ‘Ontvangers’ alleen de cliënten aan die je hebt overgezet en die deze uitleg nog niet kregen. Met ‘Alleen mijn selectie’ kijk je je lijst na. Een gedeeld adres kun je maar één keer kiezen.

Kies ‘Voorbeeld bekijken’. Controleer de tekst, de adressen en waar de antwoorden aankomen. Wil je iets wijzigen? Kies ‘Terug naar bewerken’. Klopt alles? Vink de bevestiging aan en kies de verzendknop. Bij twee adressen staat er bijvoorbeeld ‘Verstuur naar 2 adressen’. Je start daarmee de eenmalige verzending. Daarna liggen de tekst en je lijst vast.

Je kunt het scherm sluiten en later terugkomen. Bij ‘Informatiemail’ zie je de status per ontvanger. Met ‘Mail bekijken’ lees je terug wat je hebt verstuurd.$copy$,
      next_step='Twijfel je of een mail vertrokken is? Kies ‘Status controleren’. Bij ‘Niet bevestigd’ kan de mail al aangekomen zijn. Vraag het eerst na bij die cliënt.',
      action_path='/admin/mail/informatiemail', action_label='Open je informatiemail',
      status='released', audience='dashboard', published=true, updated_at=now(),
      revision=u.revision+1,content_revision=u.revision+1
  where u.slug='informatiemail-overgezette-clienten'
    and not exists(select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Hoe volg je de verzending zelf op?')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select r.id,coalesce((select max(position) from public.platform_update_events where update_id=r.id),0)+1,
 r.revision,r.status,'Hoe volg je de verzending zelf op?',
 'Je ziet ‘Verstuurd’ zodra de maildienst de mail heeft aanvaard. Na afloop kun je met ‘Mislukte mails opnieuw proberen’ alleen de mislukte mails voor ongewijzigde dossiers opnieuw versturen. Bij ‘Overgeslagen’ kijk je eerst het dossier na. De gegevens zijn veranderd of het dossier is niet meer actief.'
from renewed r;
