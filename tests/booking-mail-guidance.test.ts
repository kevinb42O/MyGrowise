import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bookingMailContent} from '../src/lib/bookingMailContent.ts';
import {renderEmail, renderMessage} from '../src/lib/emailTemplate.ts';

const appointment = {
  name: 'Testcliënt', practitioner: 'Testbehandelaar', appointment: 'Gesprek',
  startsAt: '2027-01-05T13:00:00Z', endsAt: '2027-01-05T14:00:00Z',
  channel: 'online', instructions: 'Breng pen & papier mee.',
};
const account = '/account/begeleiding';
const profile = '/profielen/persoonlijkheidsprofiel-volwassenen';
const origin = 'https://praktijk.example.invalid';

for (const kind of ['confirmation','reminder']) {
  test(`${kind} gives the account steps and cancellation terms before the profile link in both formats`, () => {
    const mail = bookingMailContent(kind, appointment, origin);
    for (const body of [mail.text, mail.html]) {
      assert.match(body, /Bekijk mijn afspraken/);
      assert.match(body, /log in met hetzelfde e-mailadres/);
      assert.match(body, /Mijn begeleiding/);
      assert.match(body, /Maak er één aan/);
      assert.match(body, /bevestig je e-mailadres/);
      assert.match(body, /of je account al aan je dossier is gekoppeld/);
      assert.match(body, /Mail dan naar info@mygrowise.be/);
      assert.match(body, /Mail je behandelaar minstens 48 uur/);
      assert.match(body, /Annuleer je later of kom je niet opdagen, dan rekenen we de afspraak alleen aan als we dat vóór de boeking met je hebben afgesproken/);
      assert.match(body, /Bij ziekte.*doktersbriefje/);
      assert.match(body, /Vijf minuten voor je afspraak.*Google Meet/);
      assert.match(body, /Ontdek het Persoonlijkheidsprofiel voor volwassenen/);
      assert.ok(body.indexOf('48 uur') < body.indexOf(origin + profile));
    }
    assert.ok(mail.text.includes('Bekijk mijn afspraken\n' + origin + account));
    assert.ok(mail.text.includes('voor volwassenen\n' + origin + profile));
    assert.ok(mail.html.includes(`href="${origin}${account}"`));
    assert.ok(mail.html.includes(`href="${origin}${profile}"`));
    assert.ok(mail.text.includes(appointment.instructions));
    assert.match(mail.html, /Breng pen &amp; papier mee/);
  });
}

test('on-site guidance keeps the location, omits Meet and falls back to safe public links', () => {
  const mail = bookingMailContent('reminder', {...appointment, channel:'practice', location:'Kamer 1'}, 'javascript:alert(1)');
  for (const body of [mail.text, mail.html]) {
    assert.match(body, /Kamer 1/);
    assert.doesNotMatch(body, /Google Meet|javascript:/);
    assert.ok(body.includes('https://www.mygrowise.be' + account));
    assert.ok(body.includes('https://www.mygrowise.be' + profile));
  }
});

test('cancellation and rescheduling messages stay focused on the changed appointment', () => {
  for (const kind of ['cancelled','rescheduled']) {
    const mail = bookingMailContent(kind, appointment);
    for (const body of [mail.text,mail.html]) {
      assert.doesNotMatch(body, /doktersbriefje|48 uur|persoonlijkheidsprofiel|Maak er één aan/i);
      assert.ok(body.includes(account));
      assert.equal(body.includes('Google Meet'), kind === 'rescheduled');
    }
  }
});

const base = {title: 'Voorbeeld', preheader: 'Bericht', paragraphs: ['Dag,']};
test('section links are validated, escaped and kept consistent in both alternatives', () => {
  const sections = [
    {title:'Veilig',body:'Tekst',link:{label:'Lees <meer>',url:origin + '/a?x=1&y=2'}},
    {title:'Onveilig',body:'Tekst',link:{label:'Niet tonen',url:'javascript:alert(1)'}},
  ];
  const mail = renderMessage('Test', {...base,sections});
  assert.ok(mail.text.includes('Lees <meer>\n' + origin + '/a?x=1&y=2'));
  assert.ok(mail.html.includes(`href="${origin}/a?x=1&amp;y=2"`));
  assert.match(mail.html, /Lees &lt;meer&gt;<\/a>/);
  for (const body of [mail.text,mail.html]) assert.doesNotMatch(body, /Niet tonen|javascript:/);
});

test('custom signatures preserve plain text, escape HTML, and replace only the signoff', () => {
  const content = {...base,signature:'Groeten,\r\nVoorbeeld & <script>\nPraktijk'};
  const mail = renderMessage('Test',content);
  assert.ok(mail.text.includes(content.signature));
  assert.ok(mail.html.includes('Groeten,<br>Voorbeeld &amp; &lt;script&gt;<br>Praktijk'));
  assert.equal(mail.html,renderEmail(content));
  for (const body of [mail.text,mail.html]) {
    assert.doesNotMatch(body, /Hartelijke groeten|Het MyGrowise-team/);
    assert.match(body, /Hou je medische gegevens privé/);
  }
  const defaults = renderMessage('Test',base);
  assert.deepEqual(renderMessage('Test',{...base,signature:'  '}),defaults);
  assert.match(defaults.text, /Hartelijke groeten,\nHet MyGrowise-team/);
  assert.match(defaults.html, /Hartelijke groeten,<br><strong>Het MyGrowise-team<\/strong>/);
});
