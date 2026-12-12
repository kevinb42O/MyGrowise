import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initialize, author, patient } from './note-audit/database.mjs';

test('note receipts replay only the same authorized operation and roll back with the write', async () => {
  const db = await initialize();
  try {
    const q = async (sql, args = []) => (await db.query(sql, args)).rows;
    const create = {
      submission_id: randomUUID(),
      actor_user_id: author,
      patient_id: patient,
      title: 'Test',
      body: 'Eén',
      body_document: null,
      finalize: false,
      note_type: 'session',
      occurred_at: '2026-12-12T10:00:00Z',
    };
    const save = async (input) => {
      const args = { ...input, request_id: randomUUID() };
      const keys = Object.keys(args).map((key, i) => 'p_' + key + ' => $' + (i + 1));
      return (await q('select save_patient_note_once(' + keys.join(',') + ') result', Object.values(args)))[0]
        .result;
    };
    const counts = async () =>
      (
        await q(
          'select (select count(*)::int from patient_notes) notes,(select count(*)::int from patient_note_versions) versions,(select count(*)::int from patient_note_receipts) receipts,(select count(*)::int from security_audit_log) audit',
        )
      )[0];
    const first = await save(create);
    assert.deepEqual(await save(create), first);
    for (const changed of [
      { title: 'Andere titel' },
      { body: 'Twee' },
      { finalize: true },
      { note_type: 'other' },
      { occurred_at: '2026-12-12T11:00:00Z' },
      { body_document: '{"type":"doc","content":[]}' },
      { patient_id: randomUUID() },
    ])
      await assert.rejects(save({ ...create, ...changed }), /note_submission_conflict/);
    const other = randomUUID();
    await q('insert into profiles values($1)', [other]);
    await q("insert into user_roles values($1,'super_admin')", [other]);
    await assert.rejects(save({ ...create, actor_user_id: other }), /note_submission_conflict/);
    await q('delete from user_roles where user_id=$1', [author]);
    await assert.rejects(save(create), /not_allowed/);
    await q("insert into user_roles values($1,'super_admin')", [author]);
    assert.deepEqual(await counts(), { notes: 1, versions: 1, receipts: 1, audit: 1 });
    const edit = {
      submission_id: randomUUID(),
      actor_user_id: author,
      patient_id: patient,
      note_id: first.note_id,
      expected_version: 1,
      title: 'Titel',
      body: 'Wijziging',
      body_document: null,
      finalize: false,
    };
    const second = await save(edit);
    assert.deepEqual(await save(edit), second);
    assert.equal(second.version, 2);
    await assert.rejects(save({ ...edit, submission_id: randomUUID() }), /version_conflict/);
    const final = { ...edit, submission_id: randomUUID(), expected_version: 2, finalize: true };
    const locked = await save(final);
    assert.equal(locked.version, 3);
    assert.deepEqual(await save(final), locked);
    assert.deepEqual(await save(create), first);
    assert.deepEqual(await save(edit), second);
    await assert.rejects(save({ ...final, submission_id: randomUUID() }), /note_locked/);
    await assert.rejects(save({ ...edit, expected_version: 2 }), /note_submission_conflict/);
    const correction = {
      ...create,
      submission_id: randomUUID(),
      corrects_note_id: first.note_id,
      note_type: 'correction',
      finalize: true,
    };
    assert.deepEqual(await save(correction), await save(correction));
    const distinct = { ...create, submission_id: randomUUID() };
    await assert.rejects(save({ ...distinct, title: 'x' }), /invalid_note/);
    assert.notEqual((await save(distinct)).note_id, first.note_id);
    assert.deepEqual(await counts(), { notes: 3, versions: 5, receipts: 5, audit: 5 });
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const [rights] = await q(
        "select has_table_privilege($1,'patient_note_receipts','select') as read,has_function_privilege($1,'save_patient_note_once(uuid,uuid,uuid,text,text,jsonb,boolean,uuid,uuid,integer,uuid,text,timestamptz,uuid)','execute') as call",
        [role],
      );
      assert.deepEqual(rights, { read: role === 'service_role', call: role === 'service_role' });
    }
  } finally {
    await db.close();
  }
});
