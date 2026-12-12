import assert from 'node:assert/strict';
import {
  plainNoteDocument,
  validatedNoteContent,
  noteDocumentText,
  parseNoteDocument,
  noteDocumentHtml,
} from '../../src/lib/noteDocument.ts';
let count = 0;
const texts = ['a', 'Zoë', 'e\u0301', '☕️🎵', '<b>&"', 'x\u00a0y', 'z  z', '漢字'];
for (const left of texts)
  for (const right of texts)
    for (const n of [1, 2, 3, 4, 8]) {
      const body = left + '\n'.repeat(n) + right;
      const doc = plainNoteDocument(body);
      doc.content[0].content[0].marks = [{ type: 'italic' }, { type: 'bold' }];
      const expected = parseNoteDocument(doc);
      for (const type of [FormData, URLSearchParams]) {
        for (const eol of ['\n', '\r\n']) {
          const form = new type();
          form.set('body', body.replaceAll('\n', eol));
          form.set('body_document', JSON.stringify(doc));
          const request = new Request('http://localhost/', { method: 'POST', body: form });
          const data = await request.formData();
          const saved = validatedNoteContent(data.get('body'), data.get('body_document'));
          assert.equal(saved.body, body);
          assert.deepEqual(saved.document, expected);
          assert.equal(noteDocumentText(saved.document), body);
          assert.ok(noteDocumentHtml(saved.document, saved.body).includes('<strong>'));
          assert.throws(() => validatedNoteContent(saved.body + '!', saved.document), /mismatch/);
          count++;
        }
      }
    }
console.log('OK', count, 'transportcombinaties, inclusief controle op inhoudelijk verschil');
const list = (n) => ({
  type: 'doc',
  content: [
    {
      type: 'bulletList',
      content: Array.from({ length: n }, () => ({
        type: 'listItem',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }],
      })),
    },
  ],
});
const rich = (n) => ({
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: Array.from({ length: n }, (_, i) => ({
        type: 'text',
        text: 'ab',
        marks: i % 2 ? [{ type: 'bold' }, { type: 'italic' }] : [{ type: 'italic' }],
      })),
    },
  ],
});
for (const [key, doc] of Object.entries({
  lines1499: plainNoteDocument(Array(1499).fill('x').join('\n')),
  lines1500: plainNoteDocument(Array(1500).fill('x').join('\n')),
  list999: list(999),
  list1000: list(1000),
  rich2998: rich(2998),
})) {
  let outcome = 'accepted';
  try {
    parseNoteDocument(doc);
  } catch (e) {
    outcome = e.message;
  }
  console.log(key, {
    length: noteDocumentText(doc).length,
    bytes: Buffer.byteLength(JSON.stringify(doc)),
    outcome,
  });
}
