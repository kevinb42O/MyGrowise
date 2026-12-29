// Run the isolated 4323 dev instance with an intentionally unreachable DB API.
import assert from 'node:assert/strict';
const pages = [
  ['/begeleiding', 'We kunnen de profielen nu niet tonen.'],
  ['/begeleiding/virginie', 'Het profiel is tijdelijk niet bereikbaar.'],
  ['/afspraak', 'De agenda is tijdelijk niet bereikbaar.'],
  ['/afspraak/00000000-0000-4000-8000-000000000001', 'De agenda is tijdelijk niet bereikbaar.'],
];

async function unavailable(path) {
  const response = await fetch('http://localhost:4323' + path, {redirect:'manual'});
  assert.equal(response.status, 503, path);
  const body = await response.text();
  assert.doesNotMatch(body, /astro-error|Stack trace|at getSupabaseAdmin|TypeError/, path);
  return body;
}

await Promise.all(pages.map(async ([path, message]) => {
  const body = await unavailable(path);
  assert.ok(body.includes(message), path);
  assert.match(body, /role="alert"/, path);
  assert.match(body, /href="\/contact"/, path);
}));
const api = JSON.parse(await unavailable('/api/availability/virginie'));
assert.equal(api.error, 'De agenda is tijdelijk niet bereikbaar. Probeer later opnieuw.');
console.log('5 outage checks passed: public guidance, therapist, appointment list, booking page and availability API show a recoverable error without a stack trace.');
