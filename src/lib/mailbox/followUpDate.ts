const brusselsDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Brussels'});
const display = new Intl.DateTimeFormat('nl-BE', {timeZone:'UTC',day:'numeric', month:'short',year:'numeric'});

export function dayInBrussels(now = new Date()) {
  return brusselsDay.format(now);
}

export function nextDay(date:string) {
  const d = new Date(date+'T00:00:00Z');
  d.setUTCDate(d.getUTCDate()+1);
  return d.toISOString().slice(0,10);
}

export function validFollowUp(value:unknown, today=dayInBrussels()): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value) || value < today) return false;
  const d = new Date(value+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === value;
}

export function followUpLabel(date:string, today=dayInBrussels()) {
  if (date === today) return 'Vandaag';
  if (date === nextDay(today)) return 'Morgen';
  return (date < today ? 'Te laat · ' : '') + display.format(new Date(date+'T00:00:00Z'));
}
