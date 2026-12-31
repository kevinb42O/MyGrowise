import {test} from 'node:test';
import assert from 'node:assert/strict';
import {formats} from '../src/lib/mailbox/formatting.ts';
import {asText,cleanHtml} from '../src/lib/mailbox/validation.ts';
import {renderLetter} from '../src/lib/mailbox/letter.ts';
import {compileLetter} from '../src/lib/mailbox/mime.ts';
import {fillTemplate} from '../src/components/mailbox/ComposerContent.ts';
import {fixture} from './mailbox-imap-server.mjs';

test('Only predefined formatting survives. Pasted attributes and arbitrary styles never reach the letter.',()=>{
  const hostile = '<p style="display:none" data-mail-align="right;background:red" onclick="steal()">'+
    '<span data-mail-color="constructor">A</span><span data-mail-size="500px">B</span>'+
    '<span data-mail-highlight="yes;background:red">C</span><span data-mail-color="__proto__">D</span>'+
    '<span style="font-size:999px" data-mail-size="large" data-malicious="evil">E</span></p>';
  assert.equal(cleanHtml(hostile),'<p>ABCD<span data-mail-size="large">E</span></p>');
  assert.doesNotMatch(renderLetter(hostile,'Test'),/display:none|background:red|onclick|999px|evil|constructor|__proto__/);
  for (const [attribute,choices] of Object.entries(formats)) {
    for (const [value,choice] of Object.entries(choices)) {
      const tag = attribute === 'data-mail-align' ? 'h2' : 'span';
      const html = '<'+tag+' '+attribute+'="'+value+'">Welkom</'+tag+'>';
      assert.equal(cleanHtml(html),html);
      assert.equal(asText(html),'Welkom');
      assert.ok(renderLetter(html,'Groeten').includes(choice.style),choice.label);
    }
  }
});

test('A formatted template keeps placeholders, URL parameters, nested marks and alignment through IMAP',async t=>{
  const {mail} = await fixture(t,{parseAppends:true});
  const template = {id:'1',name:'Welkom',subject:'Dag {{voornaam}}',
    html:'<h2 data-mail-align="center">Welkom</h2><p data-mail-align="right">'+
      '<a href="https://example.test/agenda?a=1&amp;b=2"><strong><span data-mail-size="larger">'+
      '<span data-mail-color="rose"><span data-mail-highlight="yes">{{naam}}</span></span>'+
      '</span></strong></a></p>'};
  const filled = fillTemplate({...template,html:cleanHtml(template.html)},{name:'Lea <Test>'},{});
  assert.match(filled.html,/Lea &lt;Test&gt;/);
  assert.equal(asText(filled.html),'Welkom\nLea <Test> (https://example.test/agenda?a=1&b=2)');
  const raw = await compileLetter({
    from:'info@example.test',to:'lea@example.test',replyTo:'info@example.test',
    subject:filled.subject,html:cleanHtml(filled.html),text:asText(filled.html),
    messageId:'<draft@example.test>',attachments:[],
  });
  const saved = await mail.open(await mail.append('drafts',raw));
  assert.equal(saved.draftHtml.trim(),filled.html);
  const sent = renderLetter(saved.draftHtml,'Groeten');
  for (const style of ['font-size:22px','color:#823f49','background-color:#fff0ad','text-align:center','text-align:right']) {
    assert.ok(sent.includes(style),style);
  }
  assert.equal(cleanHtml(sent).trim(),filled.html+'<p>Groeten</p>');
});

test('Image references only survive when they are exact MyGrowise content IDs',()=>{
  const source = 'cid:mg-11111111-2222-3333-4444-555555555555@mygrowise.be';
  const html = cleanHtml('<img src="'+source+'" style="position:fixed" srcset="evil" onerror="evil">');
  assert.equal(html,'<img src="'+source+'" />');
  assert.equal(asText(html),'[Afbeelding]');
  assert.match(renderLetter(html,'Groeten'),/alt="Afbeelding" style="display:block;max-width:100%;height:auto;margin:12px 0;"/);
  for (const src of ['https://tracker.test','//example.org/pixel','data:image/png;base64,abc',source+'?cache=1',source+'x','cid:other']) {
    assert.equal(cleanHtml('<img src="'+src+'">'),'');
  }
});
