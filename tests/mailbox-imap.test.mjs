import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './mailbox-imap-server.mjs';
import { createMailbox } from '../src/lib/mailbox/imap.ts';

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
