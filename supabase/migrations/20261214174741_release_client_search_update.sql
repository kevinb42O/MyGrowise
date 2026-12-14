-- Correct the original notice in place so its date and read receipts stay intact.
with corrected as (
  update public.platform_updates
  set status = 'released',
      summary = 'Zoek op naam of e-mailadres en open meteen het dossier, de verslagen of de afspraken van je cliënt.',
      body = 'Typ een naam of e-mailadres in het zoekveld bovenaan. Je kunt de achternaam eerst typen en accenten weglaten. Zo vind je bijvoorbeeld José ook als je Jose typt.

Klik op de naam om het dossier te openen. Wil je alleen de verslagen of afspraken zien? Kies dan meteen ‘Verslagen’ of ‘Afspraken’ naast de naam.',
      next_step = 'Zoek je een ouder dossier? Vink ‘Ook gearchiveerde dossiers’ aan in het zoekvenster.'
  where slug = 'clienten-sneller-terugvinden'
    and status = 'review' and content_revision = 1
    and next_step like '%Vercel%'
  returning id, status
)
update public.platform_update_events as event
set status = corrected.status,
    title = 'Een recent dossier opnieuw openen',
    body = 'Klik in het lege zoekveld om je recent geopende dossiers te zien. Je kunt er meteen een kiezen zonder de naam opnieuw te typen.'
from corrected
where event.update_id = corrected.id and event.position = 1 and event.revision = 1
  and event.title = 'Zoekfunctie vernieuwd en lokaal gecontroleerd';
