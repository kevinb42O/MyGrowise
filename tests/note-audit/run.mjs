// Local audit. All fixture routes and the database adapter exist only in a temporary archive.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const tests = fileURLToPath(new URL('.', import.meta.url));
const root = join(tests, '../..');
const require = createRequire(import.meta.url);
const pw = require.resolve(process.env.PLAYWRIGHT_MODULE || 'playwright');
const sha = execFileSync(
  'git',
  ['rev-parse', '--verify', '--end-of-options', (process.argv[2] || 'HEAD') + '^{commit}'],
  { cwd: root, encoding: 'utf8' },
).trim();
console.log('Auditing', sha);
const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = String(socket.address().port);
socket.close();
const dir = mkdtempSync(join(tmpdir(), 'mygrowise-note-check-'));
const env = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  ASTRO_TELEMETRY_DISABLED: '1',
  PLAYWRIGHT_MODULE: pw,
  NOTE_PORT: port,
};
if (process.env.CHROME_EXECUTABLE) env.CHROME_EXECUTABLE = process.env.CHROME_EXECUTABLE;
const execute = (cmd, args) => execFileSync(cmd, args, { cwd: dir, env, stdio: 'inherit' });
const node = (...args) => execute(process.execPath, args);
const astro = 'node_modules/astro/bin/astro.mjs';
let started = false;
try {
  execFileSync('git', ['archive', '-o', join(dir, 'source.tar'), sha], { cwd: root });
  execute('tar', ['-xf', 'source.tar']);
  execute('npm', ['ci', '--prefer-offline', '--no-fund', '--no-audit']);
  mkdirSync(join(dir, 'tests/note-audit'), { recursive: true });
  for (const name of ['browser.mjs', 'database.mjs', 'matrix.mjs', 'history.mjs'])
    copyFileSync(join(tests, name), join(dir, 'tests/note-audit', name));
  node(
    '--experimental-strip-types',
    '--test',
    'tests/note-document.test.ts',
    'tests/note-form.test.mjs',
    'tests/note-record-storage.test.mjs',
  );
  node('tests/note-formatting-isolated-db.mjs');
  node('--experimental-strip-types', 'tests/note-audit/matrix.mjs');
  node('tests/note-audit/history.mjs');
  const file = join(dir, 'src/lib/clientRecords.ts');
  const code = readFileSync(file, 'utf8');
  const old = "import { getSupabaseAdmin } from './supabase/server';";
  assert.equal(code.split(old).length, 2, 'Unexpected adapter. Recheck isolation before proceeding.');
  writeFileSync(
    file,
    code.replace(old, "import { getSupabaseAdmin } from '../../tests/note-audit/database.mjs';"),
  );
  for (const path of ['record-workspace-fixture', 'record-practice-fixture']) {
    const folder = join(dir, 'src/pages', path);
    mkdirSync(folder);
    copyFileSync(join(tests, 'page.astro.txt'), join(folder, '[id].astro'));
  }
  node(astro, 'dev', '--background', '--host', '127.0.0.1', '--port', port);
  started = true;
  const state = JSON.parse(readFileSync(join(dir, '.astro/dev.json'), 'utf8'));
  assert.equal(state.port, Number(port));
  const warm = await fetch(
    state.url + '/record-workspace-fixture/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?check=1',
  );
  assert.deepEqual(await warm.json(), []);
  try {
    node('tests/note-audit/browser.mjs');
  } catch (error) {
    if (error.status !== 2) throw error;
    process.exitCode = 2;
  }
} finally {
  if (started) node(astro, 'dev', 'stop');
  rmSync(dir, { recursive: true });
}
