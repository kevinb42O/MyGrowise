import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contact, Detail, Settings } from '../src/lib/mailbox/types.ts';
import { fillTemplate, initialMessage, isOutgoingMail, messageError, standardTemplates, templateHasAmount, templateHtml } from '../src/components/mailbox/ComposerContent.ts';

const settings: Settings = {address: 'team@example.invalid', iban:'IBAN', beneficiary:'A & B', signature:'Groeten', templates:[]};
const visitor: Contact = {id:'1', name:'Anna <Test>', email:'anna@example.invalid', agendaUrl:'', dossierUrl:'', time:'09:45', date:'6 januari'};
const message: Detail = {
  folder:'inbox', from:settings.address, fromName:'Team', subject:'Vraag', to:[settings.address], replyTo:visitor.email,
  date:'2026-07-14T12:00:00Z', text:'Zichtbare tekst: <img src="https://example.invalid">\nGoed?', files:[], id:'1', read:true, flagged:false, attachments:false,
};

test('Reply uses a contact form visitor’s address and never sends Sent replies to ourselves by default', () => {
  const reply = initialMessage({mode:'reply', message}, settings.address);
  assert.equal(reply.to, visitor.email);
  assert.equal(reply.subject, 'Re: Vraag');
  const sent = {...message, folder:'sent' as const, to:[visitor.email], replyTo:settings.address, subject:reply.subject};
  assert.deepEqual(initialMessage({mode:'reply', message:sent}, settings.address), reply);
});

test('Archive and trash keep the recipient of outgoing mail and the reply address of contact forms', () => {
  for (const folder of ['archive', 'trash'] as const) {
    const sent = {...message, folder, from:settings.address.toUpperCase(), to:[visitor.email], replyTo:undefined};
    assert.equal(isOutgoingMail(sent, settings.address), true);
    assert.equal(isOutgoingMail({...sent, replyTo:settings.address.toUpperCase()}, settings.address), true);
    assert.equal(initialMessage({mode:'reply', message:sent}, settings.address).to, visitor.email);
    const form = {...message, folder};
    assert.equal(isOutgoingMail(form, settings.address), false);
    assert.equal(initialMessage({mode:'reply', message:form}, settings.address).to, visitor.email);
    assert.equal(isOutgoingMail({...form, from:visitor.email, replyTo:undefined}, settings.address), false);
  }
});

test('A forward starts without a recipient or executable quoted markup', () => {
  const forward = initialMessage({mode:'forward', contact:visitor, message}, settings.address);
  assert.equal(forward.to, '');
  assert.doesNotMatch(forward.html, /<img/);
  assert.match(forward.html, /&lt;img/);
});

test('Interpolation keeps contact data out of link targets, encodes markup and fills monetary fields', () => {
  const template = {id:'t', name:'t', subject:'Dag {{naam}}', html:'<p>{{naam}} <a href="https://example.invalid/{{naam}}">klik</a></p>'};
  const filled = fillTemplate(template, visitor, settings);
  assert.equal(filled.subject, 'Dag Anna <Test>');
  assert.equal(filled.html, '<p>Anna &lt;Test&gt; <a href="https://example.invalid/{{naam}}">klik</a></p>');
  const payment = fillTemplate(standardTemplates[1], visitor, settings, '€ 25,00');
  assert.match(payment.html, /A &amp; B/);
  assert.match(payment.html, /€ 25,00/);
  assert.match(payment.html, /IBAN/);
});

test('Formatted fields in saved templates and existing messages keep the underlying name and amount', () => {
  const template = {
    ...standardTemplates[1], subject:'Dag {{naam}}',
    html:'<p>🌿 Dag {{<strong>voornaam</strong>}}, betaal {<span data-mail-color="green">{bedrag}</span>}.</p>',
  };
  const normalized = '<p>🌿 Dag <strong>{{voornaam}}</strong>, betaal <span data-mail-color="green">{{bedrag}}</span>.</p>';
  assert.equal(templateHtml(template.html), normalized);
  assert.equal(templateHtml(normalized), normalized);
  for (const html of [template.html, normalized]) {
    assert.equal(templateHasAmount({...template, html}), true);
    const result = fillTemplate({...template, html}, visitor, settings, '€ 65,50');
    assert.equal(result.subject, 'Dag Anna <Test>');
    assert.equal(result.html, '<p>🌿 Dag <strong>Anna</strong>, betaal <span data-mail-color="green">€ 65,50</span>.</p>');
  }
  const noContact = fillTemplate(template, undefined, settings);
  assert.equal(noContact.html, normalized);
  assert.deepEqual(fillTemplate({...template, ...noContact}, visitor, settings, '€ 65,50'),
    fillTemplate(template, visitor, settings, '€ 65,50'));
});

test('Amount detection handles a subject-only field and never joins separated fields or searches link targets', () => {
  const html = '<p>{{be<br>drag}} {{be</p><p>drag}} <a href="https://example.invalid/{{bedrag}}">klik</a></p>';
  const template = {...standardTemplates[1], html};
  assert.equal(templateHasAmount(template), false);
  assert.equal(fillTemplate(template, visitor, settings, '€ 25,00').html, html);
  const subjectOnly = {...template, subject:'Betaling {{bedrag}}'};
  assert.equal(templateHasAmount(subjectOnly), true);
  assert.equal(fillTemplate(subjectOnly, visitor, settings, '€ 25,00').subject, 'Betaling € 25,00');
});

test('Split fields never interpolate into HTML attributes or reprocess an inserted value', () => {
  const href = '<a href="https://example.invalid/?name={{naam}}&amp;amount={{bedrag}}">';
  const html = '<p>' + href + '{{<em>naa</em>m}}</a> {{<strong>begunstigde</strong>}} {{constructor}}</p>';
  const result = fillTemplate({...standardTemplates[1], html}, {...visitor, name:'<Anna> {{iban}}'}, settings);
  assert.equal(result.html, '<p>' + href + '<em>&lt;Anna&gt; {{iban}}</em></a> <strong>A &amp; B</strong> {{constructor}}</p>');
});

test('A draft may have missing fields. A final message cannot have an unresolved variable or multiple addresses.', () => {
  assert.equal(messageError('', '', '<p>{{naam}}</p>', '{{naam}}', true), '');
  assert.equal(messageError('', 'Afspraak', '<p></p>', '', true), '');
  assert.equal(messageError('', '', '<p></p>', '', true, true), '');
  assert.ok(messageError('', '', '<p></p>', '', true));
  assert.match(fillTemplate(standardTemplates[0], {...visitor, name:'Naam ontbreekt'}, settings).html, /\{\{voornaam\}\}/);
  const invalid = (address:string, subject:string, text:string) => messageError(address, subject, '<p>' + text + '</p>', text, false);
  assert.ok(invalid(visitor.email, 'Hallo', '{{naam}}'));
  assert.ok(invalid(visitor.email + ',' + settings.address, 'Hallo', 'test'));
  assert.ok(invalid(visitor.email, 'Hallo\r\nBcc: other@example.invalid', 'test'));
  assert.ok(invalid(visitor.email, '{{datum}}', 'test'));
  assert.equal(invalid(visitor.email, 'Hallo', 'test'), '');
});
