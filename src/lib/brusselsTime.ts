// Localise instants only. Civil dates (birth dates, due dates) have no UTC offset.
export const brusselsDateTime = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('nl-BE', { ...options, timeZone: 'Europe/Brussels' });

const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export const toBrusselsLocalInput = (value: Date | string) => {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value}T09:00`;
  if (typeof value === 'string' && !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return value.slice(0, 16);
  const parts = Object.fromEntries(formatter.formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
};

export const fromBrusselsLocalInput = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error('invalid_time');
  const wallAsUtc = Date.parse(`${value}Z`);
  if (!Number.isFinite(wallAsUtc) || new Date(wallAsUtc).toISOString().slice(0, 16) !== value) throw new Error('invalid_time');
  const candidates = [60, 120].map((offset) => new Date(wallAsUtc - offset * 60000))
    .filter((date) => toBrusselsLocalInput(date) === value);
  if (!candidates.length) throw new Error('nonexistent_time');
  if (candidates.length > 1) throw new Error('ambiguous_time');
  return candidates[0].toISOString();
};

// FullCalendar's anchor is the selected day, or the start of a navigated week/month.
export function agendaStart(anchor: string | undefined, now = new Date()) {
  const today = toBrusselsLocalInput(now).slice(0, 10);
  if (anchor && anchor !== today) return toBrusselsLocalInput(anchor);
  const next = new Date(Math.ceil((now.getTime() + 300000) / 900000) * 900000);
  return toBrusselsLocalInput(next);
}

// Advance the calendar date before conversion. A Brussels day can last 23 or 25 hours.
export function workdayRange(offset: 0 | 1, now = new Date()) {
  const midnight = Date.parse(toBrusselsLocalInput(now).slice(0, 10) + 'T00:00Z');
  const date = (n: number) => new Date(midnight + n * 86400000).toISOString().slice(0, 10);
  return {
    day: date(offset),
    from: fromBrusselsLocalInput(date(offset) + 'T00:00'),
    until: fromBrusselsLocalInput(date(offset + 1) + 'T00:00'),
  };
}

// Both dates are inclusive in the form. Query up to the next local midnight.
export function sessionDateRange(from: string, to: string) {
  if (from && to && from > to) throw new Error('inverted_period');
  return {
    from: from ? fromBrusselsLocalInput(from + 'T00:00') : undefined,
    until: to ? workdayRange(0, new Date(fromBrusselsLocalInput(to + 'T00:00'))).until : undefined,
  };
}
