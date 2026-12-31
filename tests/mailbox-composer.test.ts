import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Contact, Detail, Settings } from '../src/lib/mailbox/types.ts';
import { fillTemplate, initialMessage, isOutgoingMail, messageError, standardTemplates } from '../src/components/mailbox/ComposerContent.ts';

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
