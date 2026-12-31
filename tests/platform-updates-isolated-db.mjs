// PGLITE_MODULE=/path/to/pglite/dist/index.cjs node tests/platform-updates-isolated-db.mjs
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { PGlite } = require(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const owner = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222',
  staff = '33333333-3333-4333-8333-333333333333';
try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create table auth.users(id uuid primary key,email text);
 create table profiles(id uuid primary key);create table user_roles(user_id uuid,role text);
 create table security_audit_log(actor_user_id uuid,action text,object_type text,object_id text,metadata jsonb);
 insert into profiles values('${owner}'),('${other}'),('${staff}');insert into user_roles values('${owner}','super_admin'),('${other}','super_admin'),('${staff}','support');
 insert into auth.users values('${owner}','virginie@example.invalid'),('${other}','bourguignonphotography@gmail.com');
 grant select on user_roles to service_role; grant insert on security_audit_log to service_role;`);
  await db.exec(
    readFileSync(
      new URL('../supabase/migrations/20261118190000_platform_updates.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    readFileSync(
      new URL(
        '../supabase/migrations/20261118191000_platform_updates_history.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.equal((await db.query('select * from platform_updates')).rows.length, 10);
  await db.exec(
    readFileSync(
      new URL(
        '../supabase/migrations/20261118192000_update_feedback_mail_and_scope.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const call = async (action, id, data, actor = owner) =>
    (
      await db.query('select mutate_platform_update($1,$2,$3,$4,$5) as id', [
        actor,
        actor === owner ? 'Virginie' : 'Kevin',
        action,
        id,
        JSON.stringify(data),
      ])
    ).rows[0].id;
  const fields = {
    slug: 'nieuwe-verbetering',
    title: 'Een heldere verbetering',
    summary: 'Je vindt makkelijker wat je nodig hebt.',
    body: 'Uitleg voor Virginie.',
    next_step: 'Eerst de uitvoering.',
    status: 'planned',
    category: 'Werkruimte',
    published: false,
    action_path: '',
    action_label: '',
  };
  await assert.rejects(call('create', null, fields, staff), /forbidden/);
  const id = await call('create', null, fields);
  const get = async () =>
    (await db.query('select * from platform_updates where id=$1', [id])).rows[0];
  assert.equal((await get()).published, false);
  assert.equal(
    (await db.query('select * from platform_update_events where update_id=$1', [id])).rows.length,
    1,
  );
  await call('edit', id, { ...fields, revision: 1, published: true, notify: false });
  assert.equal((await get()).revision, 2, 'publication creates new revision');
  await call('edit', id, {
    ...fields,
    revision: 2,
    published: true,
    notify: false,
    title: 'Kleine correctie',
  });
  assert.equal((await get()).revision, 2, 'correction does not make old update new');
  await assert.rejects(
    call('event', id, {
      revision: 1,
      title: 'Te laat',
      body: 'Verouderde bewerking.',
      status: 'released',
      next_step: '',
    }),
    /conflict/,
  );
  assert.equal((await get()).status, 'planned');
  await call('event', id, {
    revision: 2,
    title: 'We zijn begonnen',
    body: 'De eerste stappen zijn gezet.',
    status: 'in_progress',
    next_step: 'De werking nakijken.',
  });
  assert.equal((await get()).revision, 3);
  assert.equal((await get()).status, 'in_progress');
  await call('read', id, { revision: 3 });
  await call('read', id, { revision: 1 });
  assert.equal(
    (
      await db.query(
        'select revision from platform_update_reads where user_id=$1 and update_id=$2',
        [owner, id],
      )
    ).rows[0].revision,
    3,
    'late read never moves backwards',
  );
  const token = '44444444-4444-4444-8444-444444444444';
  await call('comment', id, { token, body: 'Kunnen we dit ook op telefoon gebruiken?' });
  await call('comment', id, { token, body: 'Kunnen we dit ook op telefoon gebruiken?' });
  assert.equal(
    (await db.query('select * from platform_update_comments where update_id=$1', [id])).rows.length,
    1,
    'retry is idempotent',
  );
  await call('feedback', id, { comment_id: token, feedback_status: 'handling' }, other);
  await assert.rejects(
    call('feedback', id, { comment_id: token, feedback_status: 'answered' }, other),
    /invalid_status/,
  );
  await call(
    'comment',
    id,
    {
      token: '55555555-5555-4555-8555-555555555555',
      body: 'Ja, de weergave past zich aan je telefoon aan.',
      reply_to: token,
      event_id: (
        await db.query(
          'select id from platform_update_events where update_id=$1 order by position desc limit 1',
          [id],
        )
      ).rows[0].id,
    },
    other,
  );
  assert.equal(
    (await db.query('select feedback_status from platform_update_comments where id=$1', [token]))
      .rows[0].feedback_status,
    'answered',
  );
  const unread = await db.query('select * from list_platform_updates($1,$2,$3,$4,true)', [
    owner,
    'all',
    '',
    0,
  ]);
  assert.ok(unread.rows.some((r) => r.id === id));
  assert.equal(typeof unread.rows[0].title, 'string');
  assert.equal(
    (await db.query('select * from list_platform_updates($1,$2,$3,$4,true)', [staff, 'all', '', 0]))
      .rows.length,
    0,
  );
  await assert.rejects(
    call('event', id, {
      revision: (await get()).revision,
      title: 'Ongeldig',
      body: 'Dit moet volledig terugrollen.',
      status: 'wrong',
      next_step: '',
    }),
    /check constraint/,
  );
  assert.equal((await get()).status, 'in_progress');
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`set role ${role}`);
    for (const table of [
      'platform_updates',
      'platform_update_events',
      'platform_update_comments',
      'platform_update_reads',
    ])
      await assert.rejects(db.query(`select * from ${table}`), /permission denied/);
    await assert.rejects(
      db.query('select mutate_platform_update($1,$2,$3,$4,$5)', [
        owner,
        'Virginie',
        'read',
        id,
        '{"revision":1}',
      ]),
      /permission denied/,
    );
    await db.exec('reset role');
  }
  for (let i = 0; i < 14; i++)
    await call('create', null, { ...fields, slug: `extra-${i}`, published: true });
  const first = (
    await db.query('select * from list_platform_updates($1,$2,$3,$4,false)', [owner, 'all', '', 0])
  ).rows;
  const second = (
    await db.query('select * from list_platform_updates($1,$2,$3,$4,false)', [owner, 'all', '', 12])
  ).rows;
  assert.equal(first.length, 12);
  assert.equal(second.length, 12);
  assert.equal(Number(first[0].total_count), 25);
  assert.equal(new Set([...first, ...second].map((r) => r.id)).size, 24);
  assert.ok(
    first.every((r) => ['planned', 'in_progress', 'review', 'paused'].includes(r.status)),
    'active improvements lead the list',
  );
  assert.equal(
    (
      await db.query('select * from list_platform_updates($1,$2,$3,$4,false)', [
        owner,
        'all',
        'Uitleg voor Virginie.',
        0,
      ])
    ).rows.length,
    12,
    'search includes body content',
  );

  const mailJobs = (await db.query('select * from platform_update_mail_jobs')).rows;
  assert.equal(
    mailJobs.length,
    1,
    'Virginie queues one notification, the designer reply does not notify himself',
  );
  assert.equal(mailJobs[0].recipient, 'bourguignonphotography@gmail.com');
  assert.equal(mailJobs[0].payload.body, 'Kunnen we dit ook op telefoon gebruiken?');
  assert.equal(mailJobs[0].payload.title, 'Kleine correctie');
  const claim = (await db.query('select * from claim_platform_update_mail(1,null)')).rows;
  assert.equal(claim.length, 1);
  assert.equal(
    (await db.query('select * from claim_platform_update_mail(1,null)')).rows.length,
    0,
    'a live lease prevents duplicate delivery',
  );
  await db.query("update platform_update_mail_jobs set lease_until=now()-interval '1 minute'");
  const reclaimed = (await db.query('select * from claim_platform_update_mail(1,null)')).rows;
  assert.equal(reclaimed[0].attempts, 2);
  assert.notEqual(reclaimed[0].lease_token, claim[0].lease_token);
  const website = (
    await db.query("select * from list_platform_updates($1,'all','',0,false,'website')", [owner])
  ).rows;
  assert.ok(website.length > 0);
  assert.ok(website.every((row) => row.audience === 'website'));
  await db.exec('set role service_role');
  await call('read', id, { revision: 99 });
  assert.ok((await db.query('select * from platform_updates')).rows.length > 0);
  await db.exec('reset role');
  assert.ok((await db.query('select * from security_audit_log')).rows.length >= 6);

  const migration = (name) =>
    readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
  await db.exec(migration('20261118201000_client_search_update'));
  const searchNotice = async (filter) =>
    (await db.query(
      "select * from list_platform_updates($1,$2,'Cliënten sneller',0,false,'dashboard')",
      [owner, filter],
    )).rows[0];
  const original = await searchNotice('active');
  await call('read', original.id, { revision: original.revision });
  const correction = migration('20261214174741_release_client_search_update');
  await db.exec(correction);
  await db.exec(correction);
  assert.equal(await searchNotice('active'), undefined);
  const released = await searchNotice('released');
  assert.equal(released.id, original.id);
  assert.equal(released.unread, false);
  assert.deepEqual(released.updated_at, original.updated_at);
  const events = (await db.query('select * from platform_update_events where update_id=$1', [
    released.id,
  ])).rows;
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 'released');
  assert.doesNotMatch(
    [released.summary, released.body, released.next_step, events[0].title, events[0].body].join(' '),
    /Vercel|lokaal gecontroleerd|uitrol|implementatie/i,
  );
  for (const name of [
    '20261211141500_dashboard_speed_update',
    '20261212174930_workday_planning_update',
    '20261214163534_appointment_types_and_availability_update',
    '20261214170139_recurring_blocks_update',
    '20261214172538_roster_flow_update',
    '20261214173000_homepage_reviews_update',
    '20261214174147_practice_locations_update',
  ]) await db.exec(migration(name));
  const metadata = async () => (await db.query(`
    select u.id, u.slug, u.updated_at, u.revision, u.content_revision, u.status, e.id as event_id,
           e.created_at, e.position, e.revision as event_revision, e.status as event_status
    from platform_updates u join platform_update_events e on e.update_id = u.id
    order by u.id, e.id
  `)).rows;
  const before = await metadata();
  const copy = migration('20261214175442_practical_dashboard_update_copy');
  await db.exec(copy);
  assert.deepEqual(await metadata(), before);
  const notices = (await db.query(`
    select u.slug, u.title, u.summary, u.body, u.next_step, u.action_path,
           e.title as tip, e.body as explanation
    from platform_updates u join platform_update_events e on e.update_id = u.id
  `)).rows;
  assert.equal(notices.find(r => r.slug === 'mail-verzonden-terugvinden').action_path, '/admin/mail');
  assert.match(notices.find(r => r.slug === 'dashboard-sneller-in-beeld').body, /Laatste 7 dagen/);
  for (const row of notices)
    assert.doesNotMatch(Object.values(row).join(' '),
      /projectgeschiedenis|testverzending|praktijkflow|uitrol|superadmin|vijf metingen|start=09:30/i);
  assert.equal((await db.exec(copy))[0].affectedRows, 0, 'copy correction is idempotent');
  const profileUpdate = migration('20261214180748_profile_reports_dashboard_update');
  await db.exec(profileUpdate);
  await db.exec(profileUpdate);
  const profileNotices = (await db.query(
    "select * from list_platform_updates($1,'released','volledig profiel',0,true,'dashboard')",
    [owner],
  )).rows;
  assert.equal(profileNotices.length, 1);
  const profileNotice = profileNotices[0];
  assert.equal(profileNotice.slug, 'eindrapport-bij-een-profiel');
  assert.equal(profileNotice.action_path, '/admin/klanten');
  assert.match(profileNotice.body, /Gekochte profielen.*Eindrapport uploaden.*Beschikbaar maken/s);
  assert.equal((await db.query(
    "select * from platform_update_events where update_id=$1 and status='released'",
    [profileNotice.id],
  )).rows.length, 3);
  const mailUpdate = migration('20261214181400_personal_mail_update');
  await db.exec(mailUpdate);
  await db.exec(mailUpdate);
  const noticesMail = (await db.query(
    "select * from list_platform_updates($1,'released','Wat lezen je cliënten',0,true,'dashboard')",
    [owner],
  )).rows;
  assert.equal(noticesMail.length, 1);
  assert.equal(noticesMail[0].action_path, '/admin/mail');
  assert.equal(noticesMail[0].unread, true);
  assert.equal((await db.query('select * from platform_update_events where update_id=$1', [noticesMail[0].id])).rows.length, 2);
  const directoryUpdate = migration('20261214182425_customer_overview_dashboard_update');
  await db.exec(directoryUpdate);
  await db.exec(directoryUpdate);
  const directoryNotices = (await db.query(
    "select * from list_platform_updates($1,'released','wie een klantaccount heeft',0,true,'dashboard')",
    [owner],
  )).rows;
  assert.equal(directoryNotices.length, 1);
  const [directory] = directoryNotices;
  assert.equal(directory.slug, 'klantaccounts-en-dossiers');
  assert.equal(directory.unread, true);
  assert.equal(directory.action_path, '/admin/klanten');
  assert.match(directory.body, /Naam of e-mailadres.*Laatste aanmelding.*Open dossier/s);
  assert.match(directory.next_step, /Nieuw deze week.*Zonder aankopen.*Wissen/);
  assert.equal((await db.query(
    "select * from platform_update_events where update_id=$1 and status='released'",
    [directory.id],
  )).rows.length, 3);
  const accountLinkUpdate = migration('20261214184342_record_links_dashboard_update');
  await db.exec(accountLinkUpdate);
  await db.exec(accountLinkUpdate);
  const links = (await db.query(
    "select * from list_platform_updates($1,'released','Zo koppel je een klantaccount',0,true,'dashboard')",
    [owner],
  )).rows;
  assert.equal(links.length,1);
  assert.equal(links[0].slug,'klantaccount-en-dossier-koppelen');
  assert.equal(links[0].action_path,'/admin/klanten');
  assert.equal(links[0].unread,true);
  assert.match(links[0].body,/Dossier koppelen.*Koppeling bevestigen.*Klantaccount koppelen/s);
  assert.equal((await db.query("select * from platform_update_events where update_id=$1 and status='released'",[links[0].id])).rows.length,3);
  const previous=(await db.query('select * from platform_updates where id=$1',[directory.id])).rows[0];
  assert.match(previous.body,/Dossier koppelen/);
  assert.equal(previous.revision,directory.revision);
  const polish = migration('20261229114918_december_practice_and_website_updates');
  const topics = ['startpunt-een-passende-route','agenda-eerste-werkruimte','praktijk-afspraken-dossiers',
    'clienten-sneller-terugvinden','bestellen-toegang','klantaccounts-en-dossiers','updates-samen-verder',
    'je-eigen-combinatie','rapport-bij-een-afname'];
  const topicState = async () => (await db.query(`
    select id,slug,revision,content_revision,published,status,action_path,
      (select count(*)::int from platform_update_events e where e.update_id=u.id) events
    from platform_updates u where slug=any($1) order by slug`,[topics])).rows;
  const prior = await topicState();
  assert.equal(prior.length,7);
  for(const item of prior) await call('read',item.id,{revision:item.revision});
  await db.exec(polish);
  const updated = await topicState();
  assert.equal(updated.length,9);
  for(const item of updated){
    const old = prior.find(p=>p.slug===item.slug);
    assert.equal(item.events,(old?.events||0)+1);
    assert.equal(item.revision,(old?.revision||0)+1);
    assert.equal(item.revision,item.content_revision);
    assert.equal(item.published,true);
    assert.equal(item.status,'released');
    assert.match(item.action_path,/^\/(admin|startpunt|zelf-aan-de-slag)/);
  }
  const unseen = (await db.query("select * from list_platform_updates($1,'released','',0,true,'all')",[owner])).rows;
  assert.equal(unseen.filter(item=>topics.includes(item.slug)&&item.unread).length,9);
  await db.exec(polish);
  assert.deepEqual(await topicState(),updated);
  console.log('PASS 7 renewed topics and 2 new topics, released, unread, idempotent and linked.');
  const tips = migration('20261229120821_december_review_practical_tips');
  const renewed = ['rapport-bij-een-afname','clienten-sneller-terugvinden','je-eigen-combinatie','bestellen-toegang'];
  for(const item of updated) await call('read',item.id,{revision:item.revision});
  await db.exec(tips);
  await db.exec(tips);
  const recents = (await db.query("select * from list_platform_updates($1,'released','',0,true,'all')",[owner])).rows;
  assert.deepEqual(recents.filter(i=>topics.includes(i.slug)&&i.unread).map(i=>i.slug).sort(),[...renewed].sort());
  for(const item of await topicState()){
    const old = updated.find(i=>i.id===item.id);
    const count = renewed.includes(item.slug) ? 1 : 0;
    assert.deepEqual(item,{...old,revision:old.revision+count,content_revision:old.content_revision+count,events:old.events+count});
  }
  console.log('PASS four practical tips on existing topics, unread once and original links preserved.');
  const practiceTopics = {
    'persoonlijke-mails': '/admin/mail',
    'mailen-vanuit-je-dossier': '/admin/clienten',
    'betalingsverzoek-bij-je-afspraak': '/admin/boekingen',
  };
  await call('read',noticesMail[0].id,{revision:noticesMail[0].revision});
  const practiceNews = migration('20261229154000_practice_mail_updates');
  await db.exec(practiceNews);
  await db.exec(practiceNews);
  const visible = (await db.query("select * from list_platform_updates($1,'released','',0,true,'dashboard')",[owner])).rows
    .filter(row=>Object.hasOwn(practiceTopics,row.slug));
  assert.equal(visible.length,3);
  for (const row of visible) {
    const renewed = row.slug==='persoonlijke-mails';
    if (renewed) assert.equal(row.id,noticesMail[0].id);
    assert.equal(row.action_path,practiceTopics[row.slug]);
    assert.equal(row.status,'released');
    assert.equal(row.published,true);
    assert.equal(row.unread,true);
    assert.equal(row.revision,renewed?noticesMail[0].revision+1:1);
    assert.equal(row.content_revision,row.revision);
    const events=(await db.query('select position, revision from platform_update_events where update_id=$1 order by position',[row.id])).rows;
    assert.equal(events.length,renewed?3:1);
    assert.deepEqual(events.at(-1),{position:events.length,revision:row.revision});
  }
  console.log('PASS three available mail articles, renewal, unread status, actions and history.');
  const transferLinks = {
    'informatiemail-overgezette-clienten':'/admin/mail/informatiemail',
    'mail-verzonden-terugvinden':'/admin/mail',
    'mailen-vanuit-je-dossier':'/admin/clienten',
    'betalingsverzoek-bij-je-afspraak':'/admin/boekingen',
  };
  const beforeTransfer=(await db.query('select id,slug,revision from platform_updates where slug=any($1::text[])',[Object.keys(transferLinks)])).rows;
  assert.equal(beforeTransfer.length,3);
  for(const item of beforeTransfer)await call('read',item.id,{revision:item.revision});
  const updatesForTransfer=migration('20261229160400_transfer_mail_updates');
  await db.exec(updatesForTransfer);
  await db.exec(updatesForTransfer);
  const transferVisible=(await db.query("select * from list_platform_updates($1,'released','',0,true,'dashboard')",[owner])).rows
    .filter(r=>Object.hasOwn(transferLinks,r.slug));
  assert.equal(transferVisible.length,4);
  for(const item of transferVisible){
    const old=beforeTransfer.find(row=>row.slug===item.slug);
    if(old)assert.equal(old.id,item.id);
    assert.equal(item.action_path,transferLinks[item.slug]);
    assert.equal(item.published&&item.unread,true);
    assert.equal(item.revision,(old?.revision||0)+1);
    assert.equal(item.content_revision,item.revision);
    assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[item.id,item.revision])).rows.length,1);
  }
  console.log('PASS transfer email review link and three refreshed guides, each unread once.');
  const maintenance = migration('20261229164700_security_maintenance_update');
  await db.exec(maintenance);
  const maintenanceNotice = async () => (await db.query(
    "select * from list_platform_updates($1,'released','',0,true,'dashboard') where slug='beveiliging-website-en-dashboard'",
    [owner]
  )).rows;
  const maintenanceRows = await maintenanceNotice();
  assert.equal(maintenanceRows.length,1);
  assert.ok(maintenanceRows[0].published && maintenanceRows[0].unread);
  assert.equal(maintenanceRows[0].action_path,'/admin/agenda');
  assert.equal(maintenanceRows[0].action_label,'Open je agenda');
  await call('read',maintenanceRows[0].id,{revision:maintenanceRows[0].revision});
  await db.exec(maintenance);
  assert.equal((await maintenanceNotice()).length,0);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1',[maintenanceRows[0].id])).rows.length,1);
  console.log('PASS maintenance notice, dashboard link and read state on repeated application.');
  const previousTransfer = transferVisible.find(row=>row.slug==='informatiemail-overgezette-clienten');
  await call('read',previousTransfer.id,{revision:previousTransfer.revision});
  const selfService = migration('20261229170100_transfer_mail_self_service_update');
  await db.exec(selfService);
  const unreadTransfer = async () => (await db.query(
    "select * from list_platform_updates($1,'released','',0,true,'dashboard') where slug='informatiemail-overgezette-clienten'",[owner]
  )).rows;
  const [sendGuide]=await unreadTransfer();
  assert.equal(sendGuide.id,previousTransfer.id);
  assert.equal(sendGuide.revision,previousTransfer.revision+1);
  assert.equal(sendGuide.content_revision,sendGuide.revision);
  assert.equal(sendGuide.action_path,'/admin/mail/informatiemail');
  assert.match(sendGuide.body,/Verstuur naar 2 adressen/);
  assert.doesNotMatch(JSON.stringify(sendGuide),/Kevin|Akkoord bewaren/);
  await call('read',sendGuide.id,{revision:sendGuide.revision});
  await db.exec(selfService);
  assert.deepEqual(await unreadTransfer(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1',[sendGuide.id])).rows.length,2);
  console.log('PASS self-service guide replaces the old handoff and appears unread exactly once.');
  for (const name of ['20261229172500_mailbox_update','20261229173000_mailbox_open_update','20261230095500_mailbox_mobile_update']) {
    await db.exec(migration(name));
  }
  const unreadMailbox = async () => (await db.query(
    "select * from list_platform_updates($1,'released','',0,true,'dashboard') where slug='praktijkmailbox'",[owner]
  )).rows;
  const [previousMailbox] = await unreadMailbox();
  await call('read',previousMailbox.id,{revision:previousMailbox.revision});
  const automatic = migration('20261231170548_mailbox_automatic_update');
  await db.exec(automatic);
  const [guide] = await unreadMailbox();
  assert.equal(guide.id,previousMailbox.id);
  assert.equal(guide.revision,previousMailbox.revision+1);
  assert.equal(guide.content_revision,guide.revision);
  assert.equal(guide.action_path,'/admin/mailbox');
  assert.equal(guide.status,'released');
  assert.ok(guide.published && guide.unread);
  assert.match(guide.body,/Automatische mails.*Verzonden/);
  for (const label of ['Voorbeeld bekijken','Verzendkopie bekijken','Gesprek bekijken','Concept automatisch bewaard','Opvolgdatum','Datum bewaren'])
    assert.ok(guide.body.includes(label),label);
  assert.ok(guide.body.endsWith(previousMailbox.body));
  await call('read',guide.id,{revision:guide.revision});
  await db.exec(automatic);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[guide.id,guide.revision])).rows.length,1);
  console.log('PASS mailbox guide is renewed once with automatic mail instructions and the correct link.');
  const readability = migration('20261231172426_mailbox_readability_update');
  await db.exec(readability);
  const [refreshed] = await unreadMailbox();
  assert.equal(refreshed.id,guide.id);
  assert.equal(refreshed.revision,guide.revision+1);
  assert.equal(refreshed.content_revision,refreshed.revision);
  assert.equal(refreshed.action_path,'/admin/mailbox');
  assert.equal(refreshed.status,'released');
  assert.ok(refreshed.published && refreshed.unread);
  for (const label of ['Beantwoorden','Sjablonen','Volgende afspraak','Controleren','Aanpassen','Mail versturen','Verzendkopie bekijken'])
    assert.ok(refreshed.body.includes(label),label);
  await call('read',refreshed.id,{revision:refreshed.revision});
  await db.exec(readability);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[refreshed.id,refreshed.revision])).rows.length,1);
  console.log('PASS mailbox reading and composition guide has one new event and the previous link.');
  const conversation = migration('20261231173448_mailbox_conversation_editor_update');
  await db.exec(conversation);
  const [newGuide] = await unreadMailbox();
  assert.equal(newGuide.id,refreshed.id);
  assert.equal(newGuide.revision,refreshed.revision+1);
  assert.equal(newGuide.content_revision,newGuide.revision);
  assert.equal(newGuide.action_path,'/admin/mailbox');
  assert.equal(newGuide.status,'released');
  assert.ok(newGuide.published && newGuide.unread);
  for (const label of ['Gesprek bekijken','Terug naar gesprek','Hierop antwoorden','Meer opmaak','Volledig scherm',
    'Markeren','Afbeelding invoegen','Ongedaan maken','tien seconden','Concept automatisch bewaard','Verzendkopie bekijken'])
    assert.ok(newGuide.body.includes(label),label);
  await call('read',newGuide.id,{revision:newGuide.revision});
  await db.exec(conversation);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[newGuide.id,newGuide.revision])).rows.length,1);
  console.log('PASS mailbox conversation and editor are announced once in the existing guide.');
  const reliability = migration('20261231174709_mailbox_reliability_update');
  await db.exec(reliability);
  const [checked] = await unreadMailbox();
  assert.equal(checked.id,newGuide.id);
  assert.equal(checked.revision,newGuide.revision+1);
  assert.equal(checked.content_revision,checked.revision);
  assert.equal(checked.action_path,'/admin/mailbox');
  assert.equal(checked.action_label,'Open je mailbox');
  assert.equal(checked.status,'released');
  assert.ok(checked.published && checked.unread);
  for (const label of ['Concept bewerken','ontvanger','automatisch bewaren','Nieuw bericht','Mail ophalen',
    'Originele bijlagen toevoegen','Afbeelding invoegen','voornaam','Escape','Ongedaan maken','Verzendkopie bekijken'])
    assert.ok(checked.body.includes(label),label);
  await call('read',checked.id,{revision:checked.revision});
  await db.exec(reliability);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[checked.id,checked.revision])).rows.length,1);
  console.log('PASS mailbox recipient, thread, attachment and editor changes renew the same guide once.');
  const space = migration('20261231175501_mailbox_composer_space_update');
  await db.exec(space);
  const [roomy] = await unreadMailbox();
  assert.equal(roomy.id,checked.id);
  assert.equal(roomy.revision,checked.revision+1);
  assert.equal(roomy.content_revision,roomy.revision);
  assert.equal(roomy.action_path,'/admin/mailbox');
  assert.equal(roomy.action_label,'Open je mailbox');
  assert.equal(roomy.status,'released');
  assert.ok(roomy.published && roomy.unread);
  for (const label of ['Nieuwe mail','Concept bewerken','Sjabloon kiezen','Volledig scherm','Verkleinen',
    'Bijlage toevoegen','Controleren','Aanpassen','Gesprek bekijken','Ongedaan maken','Verzendkopie bekijken'])
    assert.ok(roomy.body.includes(label),label);
  assert.equal(roomy.body.split('Volledig scherm').length,2);
  await call('read',roomy.id,{revision:roomy.revision});
  await db.exec(space);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[roomy.id,roomy.revision])).rows.length,1);
  console.log('PASS the larger composer is visible once in the existing mailbox guide.');
  const replies = migration('20261231180258_mailbox_reply_forward_space_update');
  await db.exec(replies);
  const [answer] = await unreadMailbox();
  assert.equal(answer.id,roomy.id);
  assert.equal(answer.revision,roomy.revision+1);
  assert.equal(answer.content_revision,answer.revision);
  assert.equal(answer.action_path,'/admin/mailbox');
  assert.equal(answer.action_label,'Open je mailbox');
  assert.equal(answer.status,'released');
  assert.ok(answer.published && answer.unread);
  for (const label of ['Beantwoorden','Oorspronkelijk bericht','Sjablonen','Doorsturen','Doorgestuurd bericht',
    'Originele bijlagen toevoegen','Bijlage toevoegen','Controleren','Aanpassen','Nieuwe mail','Concept bewerken',
    'Volgende afspraak','Verzendkopie bekijken']) assert.ok(answer.body.includes(label),label);
  assert.equal(answer.body.split('Oorspronkelijk bericht').length,2);
  await call('read',answer.id,{revision:answer.revision});
  await db.exec(replies);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.equal((await db.query('select id from platform_update_events where update_id=$1 and revision=$2',[answer.id,answer.revision])).rows.length,1);
  console.log('PASS replies and forwards renew the mailbox guide exactly once.');
  const readingSpace = migration('20261231191020_mailbox_reading_space_update');
  const mailboxHistory = async () => (await db.query(
    'select * from platform_update_events where update_id=$1 order by position',[answer.id]
  )).rows;
  const historyBefore = await mailboxHistory();
  const discussion = async () => (await db.query(
    'select * from platform_update_comments where update_id=$1',[answer.id]
  )).rows;
  // Seed an existing comment tied to the previous milestone in this isolated database.
  await db.query(`insert into platform_update_comments(id,update_id,author_id,author_name,body,event_id,revision)
    values(gen_random_uuid(),$1,$2,'Test','Kan ik deze mail ook op mijn gsm vergroten?',$3,$4)`,
    [answer.id,other,historyBefore.at(-1).id,answer.revision]);
  const priorDiscussion = await discussion();
  assert.equal(priorDiscussion.length,1);
  await db.exec(readingSpace);
  const [reading] = await unreadMailbox();
  assert.equal(reading.id,answer.id);
  assert.equal(reading.revision,answer.revision+1);
  assert.equal(reading.revision,10);
  assert.equal(reading.content_revision,reading.revision);
  assert.equal(reading.action_path,'/admin/mailbox');
  assert.equal(reading.action_label,'Open je mailbox');
  assert.equal(reading.status,'released');
  assert.equal(reading.audience,'dashboard');
  assert.ok(reading.published && reading.unread);
  assert.ok(reading.body.includes(answer.body));
  assert.ok(reading.body.includes(answer.next_step));
  const intro = reading.body.slice(0,reading.body.indexOf(answer.body));
  assert.match(intro,/‘Gesprek bekijken’ naast ‘Opvolgdatum’/);
  assert.match(intro,/‘Volledig scherm’.*‘Verkleinen’.*Escape.*dezelfde mail of hetzelfde gesprek/s);
  assert.match(reading.summary,/gsm/);
  assert.match(reading.next_step,/‘Hierop antwoorden’.*‘Beantwoorden’.*laatste mail/);
  await call('read',reading.id,{revision:reading.revision});
  await db.exec(readingSpace);
  assert.deepEqual(await unreadMailbox(),[]);
  assert.deepEqual(await discussion(),priorDiscussion);
  const historyAfter = await mailboxHistory();
  assert.deepEqual(historyAfter.slice(0,-1),historyBefore);
  assert.equal(historyAfter.at(-1).revision,reading.revision);
  assert.equal(historyAfter.at(-1).status,'released');
  assert.match(historyAfter.at(-1).body,/‘Bijlagen’.*‘Terug naar gesprek’/);
  console.log('PASS reading a mail or conversation in full screen renews the mailbox guide once and preserves its history and discussion.');
  console.log(
    'PASS updates SQL: history, roles, publication, corrections, atomic milestones, optimistic locking, monotonic reads, comment retries, answers, unread filtering and audit.',
  );
} finally {
  await db.close();
}
