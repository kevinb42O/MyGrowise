import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simpleParser} from 'mailparser';
import {renderLetter} from '../src/lib/mailbox/letter.ts';
import {cleanHtml,asText} from '../src/lib/mailbox/validation.ts';
import {compileLetter} from '../src/lib/mailbox/mime.ts';

const signature = 'Hartelijke groeten,\nVirginie van MyGrowise';
const message = '<p>Dag Lea,</p><h2>Je afspraak</h2><p>Tot <strong>dinsdag</strong> om 10.00 uur.</p>'+
  '<ul><li><p>Je agenda</p></li><li><p>Je pen</p></li></ul><ol><li><p>Opdracht</p></li></ol>'+
  '<blockquote><p><em>Kunnen we afspreken?</em></p></blockquote>'+
  '<p><a href="https://example.test/agenda?a=1&amp;b=2">Agenda</a></p>';

test('Personal mail keeps the original markup and adds a single left-aligned letter and signature',()=>{
  const html = renderLetter(message,signature);
  assert.match(html,/max-width:600px;text-align:left;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1\.6;color:#203f38/);
  assert.match(html,/<h2 style="[^"]*font-size:20px/);
  assert.match(html,/<ul style="[^"]*padding-left:24px/);
  assert.match(html,/<ol style="[^"]*padding-left:24px/);
  assert.match(html,/<li style="margin:0 0 4px;"><p style="margin:0;">Je agenda/);
  assert.match(html,/<blockquote style="[^"]*18px;color:#4d645e/);
  assert.match(html,/<a style="[^"]*text-decoration:underline;" href="https:\/\/example\.test\/agenda\?a=1&amp;b=2">Agenda/);
  assert.match(html,/<p style="margin:22px 0 0;">Hartelijke groeten,<br>Virginie van MyGrowise<\/p>/);
  assert.equal(cleanHtml(html),cleanHtml(message+'<p>Hartelijke groeten,<br>Virginie van MyGrowise</p>'));
  assert.doesNotMatch(html,/<img|<style|<link|@import/);
});

test('Pasted styles, scripts, trackers and signature markup cannot change the letter',()=>{
  const input = '<style>p{display:none}</style><script>hiddenCode()</script>'+
    '<p style="display:none" onclick="hiddenCode()">Zichtbaar</p><img src="https://tracker.test/pixel">'+
    '<a href="javascript:alert(1)" style="background:red">Geen link</a>'+
    '<a href="https://example.test/&lt;li&gt;" onmouseover="evil()">Veilig</a>';
  const html = renderLetter(input,'A & B\r\n</p><img src=x>');
  assert.doesNotMatch(html,/<style|hiddenCode|<script|<img|tracker\.test|javascript:|display:none|onclick|background:red|onmouseover/);
  assert.match(html,/A &amp; B<br>&lt;\/p&gt;&lt;img src=x&gt;/);
  assert.equal(html.match(/ href=/g).length,1);
  assert.match(html,/href="https:\/\/example\.test\/&lt;li&gt;"/);
  assert.match(html,/<p style="margin:0 0 14px;">Zichtbaar<\/p>/);
});

test('The styled MIME alternative leaves plain text, reply headers and attachments intact',async()=>{
  const text = asText(message)+'\n\n'+signature;
  const pdf = Buffer.from('%PDF-1.6\nTest\n%%EOF');
  const raw = await compileLetter({
    from:'team@example.test',to:'lea@example.test',replyTo:'team@example.test',subject:'Dag Lea',
    messageId:'<reply@example.test>',inReplyTo:'<question@example.test>',text,html:renderLetter(message,signature),
    attachments:[{content:pdf,filename:'agenda.pdf',contentType:'application/pdf'}],
  });
  const mail = await simpleParser(raw);
  assert.equal(mail.text.trimEnd(),text);
  assert.equal(mail.inReplyTo,'<question@example.test>');
  assert.equal(mail.to.value[0].address,'lea@example.test');
  assert.equal(mail.attachments.length,1);
  assert.deepEqual(mail.attachments[0].content,pdf);
  assert.equal(mail.html.match(/Virginie van MyGrowise/g).length,1);
  assert.match(mail.html,/max-width:600px/);
});
