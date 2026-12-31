import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './mailbox-imap-server.mjs';
import { createMailbox } from '../src/lib/mailbox/imap.ts';
import { reminderKey } from '../src/lib/mailbox/types.ts';

const raw = Buffer.from([
  'From: Lea <lea@example.test>', 'To: Info <info@example.test>', 'Cc: tea@example.test',
  'Message-ID: <hello@example.test>', 'Subject: Vraag', 'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="test"', '', '--test', 'Content-Type: text/html; charset=utf-8', '',
  '<p>Vraag over <b>mijn afspraak</b>.</p><script>hidden</script><img src="https://tracker.invalid/pixel">',
  '--test', 'Content-Type: application/pdf', 'Content-Disposition: attachment; filename="document.pdf"',
  'Content-Transfer-Encoding: base64', '', Buffer.from('dummy pdf').toString('base64'), '--test--', '',
].join('\r\n'));
const query = { folder: 'inbox', page: 1, filter: 'all', search: '' };

test('IMAP opens MIME as text with safe file metadata and without marking mail as seen', async t => {
  const { mail, put, commands } = await fixture(t);
  put('INBOX', raw);
  assert.equal(await mail.unread(), 1);
  const list = await mail.list(query);
  assert.deepEqual(list.items.map(i => i.id), ['inbox:71:1']);
  const detail = await mail.open('inbox:71:1');
  assert.equal(detail.from, 'lea@example.test');
  assert.equal(detail.multiRecipient, true);
  assert.equal(detail.messageId, '<hello@example.test>');
  assert.match(detail.text, /mijn afspraak/);
  assert.doesNotMatch(detail.text, /<script|<img|hidden/);
  assert.equal(detail.draftHtml, undefined);
  assert.deepEqual(detail.files, [{ index: 0, filename: 'document.pdf', size: 9, contentType: 'application/pdf' }]);
  assert.deepEqual((await mail.file(detail.id, 0)).content, Buffer.from('dummy pdf'));
  await assert.rejects(mail.file(detail.id, 1), /attachment_missing/);
  assert(!commands.some(line => /^(SELECT|UID STORE) /.test(line)));
  assert(commands.some(line => line.includes('BODY.PEEK[]')));
});

test('HTML-only mail keeps nested button targets, image-only links and table spacing without remote images', async t => {
  const { mail, put } = await fixture(t);
  const table = '<table><tr><th>Afspraak</th><td>19:30</td></tr></table>';
  const links = '<a href="https://example.test/1?a=1&amp;b=2"><strong>Wijzigen</strong></a>' +
    '<a href="https://example.test/2"><img src="https://tracker.invalid"></a><a href="javascript:foo">Ongeldig</a>';
  put('INBOX', Buffer.from(raw.toString().replace(/<p>Vraag.*<\/p>/, table+links)));
  const { text } = await mail.open('inbox:71:1');
  assert.match(text, /Afspraak 19:30/);
  assert.ok(text.includes('Wijzigen (https://example.test/1?a=1&b=2)'));
  assert.ok(text.includes('https://example.test/2'));
  assert.doesNotMatch(text, /tracker|javascript|<img|<strong/);
});

test('IMAP flags, unread count and search use UID commands and preserve unrelated flags', async t => {
  const { mail, put, commands, boxes } = await fixture(t);
  put('INBOX', raw);
  put('INBOX', raw);
  await mail.mark('inbox:71:2', 'flagged', true);
  await mail.mark('inbox:71:2', 'read', true);
  const unread = await mail.list({ ...query, filter: 'unread' });
  assert.equal(unread.unread, 1);
  assert.deepEqual(unread.items.map(i => i.id), ['inbox:71:1']);
  const flagged = await mail.list({ ...query, filter: 'flagged', search: 'mijn afspraak' });
  assert.deepEqual(flagged.items.map(i => i.id), ['inbox:71:2']);
  assert(commands.some(c => /UID SEARCH .*FLAGGED.*TEXT "mijn afspraak"/.test(c)));
  await mail.mark('inbox:71:2', 'read', false);
  assert.equal(await mail.unread(), 2);
  assert.deepEqual([...boxes.get('INBOX').get(2).flags], ['\\Flagged']);
  await mail.mark('inbox:71:2', 'flagged', false);
  assert.equal(boxes.get('INBOX').get(2).flags.size, 0);
});

test('IMAP pagination retrieves one page of latest headers and no message bodies', async t => {
  const { mail, put, commands } = await fixture(t);
  for (let i = 0; i < 53; i++) put('INBOX', raw);
  const first = await mail.list(query);
  assert.equal(first.hasMore, true);
  assert.equal(first.items.length, 25);
  assert.equal(first.items[0].id, 'inbox:71:53');
  const second = await mail.list({ ...query, page: 2 });
  assert.equal(second.items.length, 25);
  assert.equal(second.items[0].id, 'inbox:71:28');
  const last = await mail.list({ ...query, page: 3 });
  assert.equal(last.hasMore, false);
  assert.deepEqual(last.items.map(i => i.id), ['inbox:71:3', 'inbox:71:2', 'inbox:71:1']);
  assert.equal(new Set([...first.items, ...second.items, ...last.items].map(i => i.id)).size, 53);
  assert(!commands.some(line => line.includes('BODY.PEEK')));
});

test('history merges exact sender, recipient and Reply-To only, sorted across three folders', async t => {
  const { mail, put, boxes, commands } = await fixture(t);
  boxes.set('INBOX.Archive', new Map());
  put('INBOX', raw, { day: 1 });
  put('INBOX', raw, { from: 'notlea', day: 6 });
  put('INBOX', raw, { from: 'web', reply: 'LEA', day: 4 });
  put('INBOX.Sent', raw, { from: 'info', to: 'lea', day: 2 });
  put('INBOX.Archive', raw, { day: 3 });
  put('INBOX.Spam', raw, { day: 5 });
  const result = await mail.list({ ...query, contact: 'lea@example.test' });
  assert.deepEqual(result.items.map(i => i.id), ['inbox:71:3', 'archive:71:5', 'sent:71:4', 'inbox:71:1']);
  assert(commands.some(line => line.includes('UID SEARCH') && line.includes('FROM') && line.includes('TO')
    && /HEADER "?REPLY-TO"?/i.test(line)));
});

test('archive is created only on first move, then trash and restore never permanently delete', async t => {
  const { mail, put, boxes, commands } = await fixture(t);
  put('INBOX', raw);
  assert.equal((await mail.list({ ...query, folder: 'archive' })).items.length, 0);
  assert(!boxes.has('INBOX.Archive'));
  await mail.move('inbox:71:1', 'archive');
  assert.equal(boxes.get('INBOX').size, 0);
  assert.deepEqual(boxes.get('INBOX.Archive').get(2).raw, raw);
  await mail.move('archive:71:2', 'trash');
  await mail.move('trash:71:3', 'inbox');
  assert.deepEqual(boxes.get('INBOX').get(4).raw, raw);
  await mail.move('inbox:71:4', 'junk');
  assert.deepEqual(boxes.get('INBOX.Spam').get(5).raw, raw);
  assert(!commands.some(line => line.includes('EXPUNGE') || line.includes('STORE')));
  assert.equal(commands.filter(line => line.startsWith('CREATE ')).length, 1);
});

test('a trashed draft can be restored to Drafts for editing with its recipient, HTML and attachments intact', async t => {
  const { mail, boxes, commands } = await fixture(t, { parseAppends: true });
  const sample = Buffer.from(raw.toString().replace('Cc: tea@example.test\r\n', ''));
  const original = await mail.append('drafts', sample);
  await mail.move(original, 'trash');
  const [trashed] = (await mail.list({ ...query, folder: 'trash' })).items;
  assert.equal(trashed.isDraft, true);
  const inTrash = await mail.open(trashed.id);
  assert.equal(inTrash.isDraft, true);
  assert.equal(inTrash.draftHtml, undefined);
  await assert.rejects(mail.move(trashed.id, 'inbox'), /mailbox_changed/);
  await mail.move(trashed.id, 'drafts');
  assert.equal(boxes.get('INBOX.Trash').size, 0);
  assert.equal(boxes.get('INBOX').size, 0);
  const [restored] = (await mail.list({ ...query, folder: 'drafts' })).items;
  assert.notEqual(restored.id, original);
  const detail = await mail.open(restored.id);
  assert.equal(detail.isDraft, true);
  assert.equal(detail.multiRecipient, false);
  assert.deepEqual(detail.to, ['info@example.test']);
  assert.match(detail.draftHtml, /<b>mijn afspraak<\/b>/);
  assert.deepEqual((await mail.file(detail.id, 0)).content, Buffer.from('dummy pdf'));
  assert(!commands.some(line => /STORE|EXPUNGE/.test(line)));
});

test('restoring to Drafts requires Trash as the source and a current IMAP draft flag', async t => {
  const { mail, put, commands, boxes } = await fixture(t);
  put('INBOX', raw, { flags: new Set(['\\Draft']) });
  put('INBOX.Trash', raw, { flags: new Set(['\\Draft']) });
  await assert.rejects(mail.move('inbox:71:1', 'drafts'), /mailbox_invalid/);
  const item = await mail.open('trash:71:2');
  assert.equal(item.isDraft, true);
  boxes.get('INBOX.Trash').get(2).flags.delete('\\Draft');
  await assert.rejects(mail.move(item.id, 'drafts'), /mailbox_changed/);
  assert.equal((await mail.open(item.id)).isDraft, false);
  assert(!commands.some(line => /STORE|MOVE|EXPUNGE/.test(line)));
});

test('draft and sent APPEND persist exact MIME. Deleting a replaced draft expunges just its UID', async t => {
  const { mail, put, boxes, commands } = await fixture(t);
  put('INBOX.Drafts', raw, { flags: new Set(['\\Deleted']) });
  const draft = await mail.append('drafts', raw);
  assert.equal(draft, 'drafts:71:2');
  assert.deepEqual(boxes.get('INBOX.Drafts').get(2).raw, raw);
  const copy = await mail.open(draft);
  assert.match(copy.draftHtml, /<b>mijn afspraak<\/b>/);
  assert.doesNotMatch(copy.draftHtml, /tracker|<script|hidden/);
  const sent = await mail.append('sent', raw);
  assert.equal(sent, 'sent:71:3');
  assert.deepEqual(boxes.get('INBOX.Sent').get(3).raw, raw);
  assert.deepEqual([...boxes.get('INBOX.Sent').get(3).flags], ['\\Seen']);
  await mail.removeDraft(draft);
  assert.deepEqual([...boxes.get('INBOX.Drafts').keys()], [1]);
  assert(commands.includes('UID EXPUNGE 2'));
  assert(!commands.includes('EXPUNGE'));
  await assert.rejects(mail.removeDraft(sent), /mailbox_invalid/);
});

test('old UIDs, malformed IDs, non-drafts and oversized messages fail without side effects', async t => {
  const { mail, put, commands } = await fixture(t);
  put('INBOX', raw, { size: 20_000_001 });
  put('INBOX.Drafts', raw);
  await assert.rejects(mail.open('inbox:71:1'), /message_large/);
  await assert.rejects(mail.mark('inbox:7:1', 'read', true), /message_missing/);
  await assert.rejects(mail.move('inbox:71:2', 'archive'), /message_missing/);
  await assert.rejects(mail.removeDraft('drafts:71:2'), /mailbox_changed/);
  await assert.rejects(mail.list({ ...query, search: 'one\r\ntwo' }), /mailbox_invalid/);
  for (const id of ['inbox:71:1:*', 'sent:71:0', 'inbox:0:1', 'bad:71:1', 'inbox:71:9999999999']) {
    await assert.rejects(mail.open(id), /mailbox_invalid/);
  }
  assert(!commands.some(c => /STORE|MOVE|EXPUNGE|CREATE|BODY\.PEEK/.test(c)));
});

test('missing UIDPLUS or MOVE capabilities cannot trigger destructive fallbacks', async t => {
  const { mail, put, commands } = await fixture(t, { noUidPlus: true, noMove: true });
  put('INBOX.Drafts', raw, { flags: new Set(['\\Draft']) });
  put('INBOX', raw);
  await assert.rejects(mail.removeDraft('drafts:71:1'), /mailbox_changed/);
  await assert.rejects(mail.move('inbox:71:2', 'trash'), /mailbox_changed/);
  await assert.rejects(mail.append('drafts', raw), /mailbox_unavailable/);
  assert(!commands.some(c => /STORE|MOVE|COPY|EXPUNGE|APPEND/.test(c)));
});

test('browser fixture keeps sent and draft envelope data from appended MIME', async t => {
  const { mail } = await fixture(t, { parseAppends: true });
  const sample = Buffer.from('From: info@example.test\r\nTo: lea@example.test\r\nSubject: Een afspraak voor Léa\r\n\r\nDag Lea');
  for (const folder of ['sent', 'drafts']) {
    const id = await mail.append(folder, sample);
    const detail = await mail.open(id);
    assert.deepEqual(detail.to, ['lea@example.test']);
    assert.equal(detail.from, 'info@example.test');
    assert.equal(detail.subject, 'Een afspraak voor Léa');
    assert.equal(detail.multiRecipient, false);
  }
});

test('upstream errors do not disclose transport or mailbox details', async () => {
  const mail = createMailbox(() => { throw new Error('Failure for private@example.test'); });
  await assert.rejects(mail.unread(), { message: 'mailbox_unavailable' });
});

const threadMail = (id, references = '') => Buffer.from(
  'Message-ID: <'+id+'@example.test>\r\nSubject: Vraag\r\n'+references+'\r\n\r\nNiet ophalen');

test('follow-up merges folders by due date, keeps undated flags last and preserves identity and unread state after archiving', async t => {
  const {mail, put, boxes, commands} = await fixture(t);
  boxes.set('INBOX.Archive', new Map());
  put('INBOX', threadMail('due'), {subject:'Vraag',day:2});
  put('INBOX', threadMail('undated'), {subject:'Vraag',day:2});
  put('INBOX.Sent', threadMail('sent'), {subject:'Antwoord',from:'info',to:'lea',day:3});
  put('INBOX.Archive', threadMail('archived'), {subject:'Afspraak',day:6});
  put('INBOX', threadMail('unflagged'), {subject:'Overig',day:8});
  put('INBOX.Trash', threadMail('deleted'), {subject:'Prullenbak',flags:new Set(['\\Flagged'])});
  const key = await mail.mark('inbox:71:1','flagged',true);
  assert.match(key,/^[0-9a-f]{64}$/);
  assert.notEqual(await mail.mark('inbox:71:2','flagged',true),key);
  const sentKey = await mail.mark('sent:71:3','flagged',true);
  await mail.mark('archive:71:4','flagged',true);
  const dates = new Map([[key,'2027-01-02'],[sentKey,'2027-01-04']]);
  const follow = { ...query, filter:'flagged' };
  const loadDates = async items => {
    for (const item of items) item.followUp = dates.get(item[reminderKey]);
  };
  const before = await mail.list(follow,loadDates);
  assert.deepEqual(before.items.map(item=>item.id),['inbox:71:1','sent:71:3','archive:71:4','inbox:71:2']);
  assert.equal(before.unread,3);
  assert.ok(!JSON.stringify(before).includes(key));
  await mail.move('inbox:71:1','archive');
  const after = await mail.list({...follow,folder:'sent'},loadDates);
  assert.deepEqual(after.items.map(item=>item.id),['archive:71:7','sent:71:3','archive:71:4','inbox:71:2']);
  assert.equal(after.items[0][reminderKey],key);
  assert.equal(after.items[0].followUp,'2027-01-02');
  assert.equal(after.unread,2);
  assert.ok(after.items.every(item=>item.flagged&&!item.read));
  const fallback = await mail.list(follow,async()=>{throw new Error('test');});
  assert.equal(fallback.datesUnavailable,true);
  assert.equal(fallback.items.length,4);
  assert.ok(!commands.some(line=>line.includes('BODY.PEEK')||line.includes('\\Seen')));
});

test('conversations follow exact reply chains in both directions across folders, using headers only', async t => {
  const {mail, put, boxes, commands} = await fixture(t);
  boxes.set('INBOX.Archive',new Map());
  put('INBOX.Archive', threadMail('root'), {day:1,subject:'Vraag'});
  put('INBOX.Sent', threadMail('reply','In-Reply-To: <root@example.test>'), {from:'info',to:'LEA',day:2});
  put('INBOX', threadMail('next','References: <absent@example.test>\r\n\t<reply@example.test>'), {day:3});
  put('INBOX', threadMail('extra','In-Reply-To: <next@example.test>'), {day:4,subject:'Veranderd onderwerp'});
  put('INBOX', threadMail('unrelated'), {subject:'Vraag'});
  put('INBOX', threadMail('other','References: <root@example.test>'), {from:'notlea'});
  put('INBOX', threadMail('suffix','References: <notroot@example.test>'));
  put('INBOX', threadMail('group','References: <root@example.test>'), {cc:'other'});
  put('INBOX', threadMail('deleted','References: <root@example.test>'), {flags:new Set(['\\Deleted'])});
  put('INBOX', threadMail('draft','References: <root@example.test>'), {flags:new Set(['\\Draft'])});
  put('INBOX.Trash', threadMail('trash','References: <root@example.test>'));
  put('INBOX.Spam', threadMail('spam','References: <root@example.test>'));
  put('INBOX.Archive', threadMail('next'), {day:3});
  const chain=['archive:71:1','sent:71:2','inbox:71:3','inbox:71:4'];
  for (const id of chain) {
    const {items, limited}=await mail.conversation(id);
    assert.deepEqual(items.map(row=>row.id),chain);
    assert.equal(limited,false);
    assert.ok(items.every(item=>!item.read && !('text' in item) && !('headers' in item) && !('messageId' in item)));
  }
  const copy = await mail.conversation('archive:71:13');
  assert.deepEqual(copy.items.map(row=>row.id),[chain[0],chain[1],'archive:71:13',chain[3]]);
  assert.equal(commands.filter(c=>c.startsWith('EXAMINE ')).length,3*(chain.length+1));
  assert.ok(commands.some(c=>c.includes('BODY.PEEK[HEADER.FIELDS (Message-ID In-Reply-To References)]')));
  assert.ok(!commands.some(c=>/SELECT |STORE |MOVE |EXPUNGE|BODY\.PEEK\[\]|EXAMINE .*?(Trash|Spam|Drafts)/.test(c)));
});

test('contact-form conversations match the visitor, and invalid or missing IDs cannot link messages', async t => {
  const {mail, put, commands}=await fixture(t);
  put('INBOX',threadMail('form'),{from:'info',reply:'lea'});
  put('INBOX.Sent',threadMail('answer','In-Reply-To: <form@example.test>'),{from:'info',to:'lea'});
  put('INBOX',threadMail('other','In-Reply-To: <form@example.test>'),{from:'info',reply:'bob'});
  put('INBOX',Buffer.from('Subject: Vraag\r\n\r\nMessage-ID: <form@example.test>'));
  put('INBOX',threadMail('duplicate','Message-ID: <form@example.test>'));
  put('INBOX',threadMail('different-peer','In-Reply-To: <form@example.test>'),{from:'lea',reply:'bob'});
  const chain = ['inbox:71:1','sent:71:2'];
  for (const id of chain) assert.deepEqual((await mail.conversation(id)).items.map(m=>m.id),chain);
  const before=commands.length;
  for (const id of ['inbox:71:4','inbox:71:5','inbox:71:6']) {
    const {items,limited}=await mail.conversation(id);
    assert.deepEqual(items.map(m=>m.id),[id]);
    assert.equal(limited,false);
  }
  await assert.rejects(mail.conversation('inbox:17:1'),/message_missing/);
  for(const name of ['drafts','trash','junk'])await assert.rejects(mail.conversation(name+':71:1'),/mailbox_invalid/);
  assert.ok(!commands.slice(before).some(c=>c.includes('SEARCH')));
});

test('conversation uses send dates and orders same-second replies after their parent across folders', async t=>{
  const {mail,put,boxes}=await fixture(t);
  boxes.set('INBOX.Archive',new Map());
  put('INBOX.Archive',threadMail('z','Date: Thu, 01 Jan 2026 10:00:00 +0000'),{day:7});
  put('INBOX.Sent',threadMail('b','In-Reply-To: <z@example.test>'),{from:'info',to:'lea'});
  put('INBOX',threadMail('a','In-Reply-To: <b@example.test>'));
  put('INBOX',threadMail('later','In-Reply-To: <a@example.test>'),{day:2});
  const chain = ['archive:71:1','sent:71:2','inbox:71:3','inbox:71:4'];
  const {items}=await mail.conversation(chain[2]);
  assert.deepEqual(items.map(m=>m.id),chain);
  assert.equal(items[0].date,'2026-01-01T10:00:00.000Z');
});

test('a direct answer stays last even when the sender clock lags behind the practice', async t => {
  const {mail, put} = await fixture(t);
  put('INBOX.Sent', threadMail('question', 'Date: Thu, 01 Jan 2026 10:00:00 +0000'), {from:'info',to:'lea'});
  put('INBOX', threadMail('answer', 'Date: Thu, 01 Jan 2026 09:59:47 +0000\r\n' +
    'In-Reply-To: <question@example.test>\r\nReferences: <question@example.test>'));
  const chain = ['sent:71:1','inbox:71:2'];
  for (const id of chain) {
    const {items} = await mail.conversation(id);
    assert.deepEqual(items.map(item => item.id), chain);
    assert.equal(items.at(-1).date, '2026-01-01T09:59:47.000Z');
  }
});

test('independent replies stay chronological while a skewed answer waits for its own parent', async t => {
  const {mail, put} = await fixture(t);
  put('INBOX', threadMail('root'));
  put('INBOX.Sent', threadMail('question', 'In-Reply-To: <root@example.test>'), {from:'info',to:'lea',day:4});
  put('INBOX', threadMail('answer', 'In-Reply-To: <question@example.test>'), {day:2});
  put('INBOX', threadMail('independent', 'In-Reply-To: <root@example.test>'), {day:3});
  put('INBOX', threadMail('later', 'In-Reply-To: <root@example.test>'), {day:5});
  const {items} = await mail.conversation('inbox:71:3');
  assert.deepEqual(items.map(item => item.id), ['inbox:71:1','inbox:71:4','sent:71:2','inbox:71:3','inbox:71:5']);
});

test('adjacent references bridge a missing message only for exact IDs and the same correspondent', async t => {
  const {mail, put} = await fixture(t);
  put('INBOX.Sent', threadMail('question'), {from:'info',to:'lea'});
  const refs = 'References: <question@example.test><missing@example.test>\r\nIn-Reply-To: <missing@example.test>';
  put('INBOX', threadMail('answer', refs), {day:2});
  put('INBOX', threadMail('another', refs), {from:'notlea'});
  put('INBOX', threadMail('group', refs), {cc:'other'});
  put('INBOX', threadMail('alias', refs), {reply:'other'});
  put('INBOX', threadMail('suffix', 'References: <notquestion@example.test><other@example.test>'));
  put('INBOX', threadMail('malformed', 'References: prefix<other@example.test><question@example.test>'));
  put('INBOX', threadMail('malformed-end', 'References: <question@example.test><other@example.test>suffix'));
  put('INBOX', threadMail('duplicate', 'Message-ID: <another@example.test>\r\n' + refs));
  const chain = ['sent:71:1','inbox:71:2'];
  for (const id of chain) {
    const {items, limited} = await mail.conversation(id);
    assert.deepEqual(items.map(item => item.id), chain);
    assert.equal(limited, false);
  }
});

test('cyclic references terminate, preserve the selected copy and keep a dependent answer after its parent', async t => {
  const {mail, put, boxes} = await fixture(t);
  boxes.set('INBOX.Archive', new Map());
  const first = threadMail('first', 'In-Reply-To: <second@example.test>');
  put('INBOX', first, {day:2});
  put('INBOX.Sent', threadMail('second', 'References: <first@example.test><first@example.test>'), {from:'info',to:'lea',day:3});
  put('INBOX.Archive', first, {day:2});
  put('INBOX', threadMail('child', 'In-Reply-To: <second@example.test>'), {day:1});
  for (const id of ['inbox:71:1','archive:71:3']) {
    const {items} = await mail.conversation(id);
    const actual = items.map(item => item.id);
    assert.equal(actual.length, 3);
    assert.deepEqual(new Set(actual), new Set([id,'sent:71:2','inbox:71:4']));
    assert.ok(actual.indexOf('sent:71:2') < actual.indexOf('inbox:71:4'));
  }
});

test('ordinary long conversations include all headers in bounded batches around the selected mail', async t=>{
  const {mail,put,commands}=await fixture(t);
  const chain = [];
  for(let n=0;n<101;n++){
    const previous=n ? 'In-Reply-To: <m'+(n-1)+'@example.test>' : '';
    chain.push('inbox:71:'+put('INBOX',threadMail('m'+n,previous)));
  }
  const {items,limited}=await mail.conversation(chain[50]);
  assert.equal(limited,false);
  assert.deepEqual(items.map(item=>item.id),chain);
  assert.equal(commands.filter(line=>line.startsWith('UID FETCH ')).length,3);
  assert.ok(!commands.some(line=>line.includes('BODY.PEEK[]')));
});

test('over the scan limit, direct links and nearby replies in each folder take priority', async t=>{
  const {mail,put,commands}=await fixture(t);
  put('INBOX',threadMail('root'),{day:4});
  put('INBOX.Sent',threadMail('first','In-Reply-To: <root@example.test>'),{from:'info',to:'lea',day:4});
  put('INBOX',threadMail('second','In-Reply-To: <first@example.test>'),{day:5});
  put('INBOX.Sent',threadMail('third','In-Reply-To: <second@example.test>'),{from:'info',to:'lea',day:6});
  for(let n=0;n<510;n++){
    put('INBOX',threadMail('incoming'+n),{day:7});
    put('INBOX.Sent',threadMail('outgoing'+n),{from:'info',to:'lea',day:7});
  }
  const distant=put('INBOX',threadMail('last','References: <root@example.test>'),{day:8});
  const {items,limited}=await mail.conversation('inbox:71:1');
  assert.equal(limited,true);
  assert.deepEqual(items.map(item=>item.id),['inbox:71:1','sent:71:2','inbox:71:3','sent:71:4','inbox:71:'+distant]);
  const reads=commands.filter(line=>line.startsWith('UID FETCH '));
  assert.equal(reads.length,1+7*2);
  assert.equal(reads.slice(1).reduce((sum,line)=>sum+line.split(' ')[2].split(',').length,0),1000);
  assert.ok(!commands.some(line=>line.includes('BODY.PEEK[]')));
});

test('conversation flags files inside multipart mail and exposes index and name only on demand', async t=>{
  const {mail,put,commands}=await fixture(t);
  const text='("TEXT" "PLAIN" NIL NIL NIL "7BIT" 3 1)';
  const html='("TEXT" "HTML" NIL NIL NIL "7BIT" 3 1)';
  const alternative='('+text+html+' "ALTERNATIVE")';
  const pdf='("APPLICATION" "PDF" NIL NIL NIL "BASE64" 12)';
  const mixed='('+alternative+pdf+' "MIXED")';
  put('INBOX',Buffer.from(raw.toString().replace('Cc: tea@example.test\r\n','')));
  put('INBOX.Sent',threadMail('answer','In-Reply-To: <hello@example.test>'),{from:'info',to:'lea',structure:alternative});
  put('INBOX',threadMail('more','In-Reply-To: <answer@example.test>'),{structure:mixed});
  const {items}=await mail.conversation('sent:71:2');
  assert.deepEqual(items.map(item=>item.attachments),[true,false,true]);
  assert.ok(items.every(item=>!('files' in item)));
  assert.ok(!commands.some(line=>line.includes('BODY.PEEK[]')));
  const detail=await mail.open(items[0].id);
  assert.deepEqual(detail.files.map(file=>[file.index,file.filename]),[[0,'document.pdf']]);
  assert.deepEqual((await mail.file(detail.id,detail.files[0].index)).content,Buffer.from('dummy pdf'));
  assert.equal(await mail.unread(),2);
  assert.ok(!commands.some(line=>/^(SELECT|UID STORE) /.test(line)));
});
