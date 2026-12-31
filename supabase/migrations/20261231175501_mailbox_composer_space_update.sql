-- Renew the existing mailbox guide without changing its link or discussion.
with changed as (
  update public.platform_updates u
  set title='Je hebt meer ruimte om je mail te schrijven',
      summary='Open je een nieuwe mail of werk je verder aan een concept? Je ziet meteen meer van je tekst. Op een breed scherm blijven de opmaakknoppen en ‘Controleren’ in beeld terwijl je door je bericht scrolt.',
      body=$intro$Open ‘Mailbox’ en kies ‘Nieuwe mail’. Vul bij ‘Aan’ een naam of één e-mailadres in en geef je mail een onderwerp. Het schrijfvenster gebruikt meteen bijna je hele scherm. Met ‘Volledig scherm’ rechtsboven krijg je nog meer ruimte. Met ‘Verkleinen’ ga je terug.

Op een breed scherm staat ‘Sjabloon kiezen’ naast je onderwerp. Onderaan vind je ‘Bijlage toevoegen’, ‘Concept bewaren’ en ‘Controleren’. Op je gsm staan de sjablonen onder je onderwerp. Scrol voorbij je handtekening om een bijlage toe te voegen.

Wil je verder schrijven aan een bewaarde mail? Ga naar ‘Concepten’, open je mail en kies ‘Concept bewerken’. Je krijgt daar dezelfde schrijfruimte. Met ‘Controleren’ zie je hoe je mail eruitziet voor de ontvanger. Kies ‘Aanpassen’ om weer verder te schrijven.

$intro$ || replace(
        replace(u.body, 'Open ‘Mailbox’ en kies ‘Concepten’. Open je mail en tik op ‘Concept bewerken’. ', ''),
        'Begin je zelf een bericht? Kies ‘Nieuwe mail’ en vul bij ‘Aan’ een naam of één e-mailadres in. Met ‘Volledig scherm’ krijg je meer schrijfruimte. ', ''),
      next_step='Schrijf je bijvoorbeeld een routebeschrijving? Kies ‘Bijlage toevoegen’ voor het plannetje. Kijk via ‘Controleren’ na of je het juiste adres en bestand hebt gekozen. Deel geen verslagen of medische gegevens via mail.',
      updated_at=now(), revision=u.revision+1, content_revision=u.revision+1,
      published=true, status='released', audience='dashboard',
      action_path='/admin/mailbox', action_label='Open je mailbox'
  where u.slug='praktijkmailbox' and not exists (
    select 1 from public.platform_update_events e where e.update_id=u.id and e.title='Je ziet meer van je mail terwijl je schrijft')
  returning u.id,u.revision,u.status
)
insert into public.platform_update_events(update_id,position,revision,status,title,body)
select c.id,coalesce((select max(position) from public.platform_update_events e where e.update_id=c.id),0)+1,
       c.revision,c.status,'Je ziet meer van je mail terwijl je schrijft',
       'Kies ‘Nieuwe mail’ of open een concept via ‘Concept bewerken’. Je hebt meteen een ruimer schrijfvenster. Scrol op een breed scherm door je tekst en je houdt de opmaakknoppen bij de hand.'
from changed c;
