// Feed real local snapshots to getPatientDetail through a minimal read adapter.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { rows, patient, author } from './database.mjs';
try {
  const [item] = await rows(
    "select create_patient_note($1,$2,null,'session',now(),'Historiek','Versie 1','draft') id",
    [author, patient],
  );
  for (let v = 1; v < 51; v++)
    await rows("select append_patient_note_version($1,$2,$3,'Historiek',$4,false)", [
      author,
      item.id,
      v,
      'Versie ' + (v + 1),
    ]);
  const tables = {
    patients: await rows('select * from patients'),
    patient_notes: await rows('select * from patient_notes'),
    patient_notes_current: await rows('select * from patient_notes_current'),
    patient_note_versions: await rows('select * from patient_note_versions'),
    patient_assignments: [],
    bookings: [],
  };
  const client = {
    from(name) {
      assert.ok(name in tables, name);
      let data = tables[name].slice();
      return {
        select() {
          return this;
        },
        eq(k, value) {
          data = data.filter((x) => x[k] === value);
          return this;
        },
        order(k, { ascending = true } = {}) {
          data.sort((a, b) => (a[k] - b[k]) * (ascending ? 1 : -1));
          return this;
        },
        range(a, b) {
          data = data.slice(a, b + 1);
          return this;
        },
        limit(n) {
          data = data.slice(0, n);
          return this;
        },
        is() {
          assert.equal(data.length, 0);
          return this;
        },
        in() {
          assert.equal(data.length, 0);
          return this;
        },
        maybeSingle() {
          return { data: data[0] };
        },
        then(resolve) {
          resolve({ data, count: data.length });
        },
      };
    },
  };
  const deps = {
    './noteDocument': {},
    './brusselsTime': {},
    './patientDetails': { patientFields: [] },
    './securityAudit': { writeSecurityAudit: async () => {} },
    './supabase/server': { getSupabaseAdmin: () => client },
  };
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync('src/lib/clientRecords.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  vm.runInNewContext(outputText, {
    exports,
    require: (key) => {
      assert.ok(key in deps, key);
      return deps[key];
    },
  });
  const data = await exports.getPatientDetail({ sub: author, roles: ['super_admin'] }, patient, item.id);
  const [note] = data.notes;
  assert.equal(note.currentVersion, 51);
  assert.equal(tables.patient_note_versions.length, 51);
  const prior = note.versions.filter((v) => v.versionNumber < note.currentVersion);
  console.log('Historiek', {
    stored: tables.patient_note_versions.length,
    shownPrior: prior.length,
    oldestShown: Math.min(...prior.map((v) => v.versionNumber)),
    current: note.currentVersion,
  });
  const append = () =>
    rows("select append_patient_note_version($1,$2,51,'Verslag','Nieuwe versie',false)", [author, item.id]);
  const create = (type, source, booking = null) =>
    rows("select create_patient_note($1,$2,$3,$4,now(),'Verslag','Aanvulling','draft',$5)", [
      author,
      patient,
      booking,
      type,
      source,
    ]);
  await assert.rejects(create('correction', item.id), /invalid_correction/);
  await assert.rejects(create('session', null, '44444444-4444-4444-8444-444444444444'), /booking_not_linked/);
  await rows("update patients set status='archived',archived_at=now() where id=$1", [patient]);
  await assert.rejects(append(), /patient_archived/);
  await assert.rejects(create('session', null), /patient_archived/);
  assert.equal((await rows('select * from patient_notes')).length, 1);
  assert.equal((await rows('select * from patient_note_versions')).length, 51);
  assert.equal((await rows('select * from security_audit_log')).length, 51);
  console.log(
    'OK archived create/edit, draft as correction target, missing booking, snapshot and audit counts',
  );
} finally {
  await (await globalThis.__noteAuditDb)?.close();
}
