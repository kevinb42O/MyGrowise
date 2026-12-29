with added as (
  insert into public.platform_updates (
    slug, title, summary, body, next_step, status, category, audience, published, action_path, action_label
  ) values (
    'beveiliging-website-en-dashboard',
    'De beveiliging van je website en dashboard is bijgewerkt',
    'Je kunt met je bestaande account blijven werken. Ook je cliënten vinden hun afspraken nog via de knop in hun bevestigingsmail.',
    'Je hoeft zelf niets te installeren. Open je dashboard en kies ‘Agenda’ om je afspraken te bekijken. Je afspraken en je instellingen zijn ongewijzigd.',
    'Ziet je cliënt een afspraak niet? Vraag dan of je cliënt is ingelogd met het e-mailadres waarop de bevestiging is aangekomen.',
    'released', 'Werkruimte', 'dashboard', true, '/admin/agenda', 'Open je agenda'
  )
  on conflict (slug) do nothing
  returning id, revision, status
)
insert into public.platform_update_events (update_id, position, title, body, status, revision)
select id, 1, 'Wat verandert er voor je cliënten?',
  'Je cliënten kiezen ‘Bekijk mijn afspraken’ in hun bevestigingsmail en zien na het aanmelden ‘Mijn begeleiding’. Je hoeft geen nieuwe bevestiging te sturen.',
  status, revision
from added;
