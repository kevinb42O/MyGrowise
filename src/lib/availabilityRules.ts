export type AvailabilityRule = { weekday: number; startTime: string; endTime: string };

const weekdays = ['maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag', 'zondag'];
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// Postgres returns HH:MM:SS. Only remove zero seconds, never round a time.
export const minuteTime = (time: string) => time.replace(/^(\d\d:\d\d):00(?:\.0+)?$/, '$1');

export class AvailabilityInputError extends Error {}

export function normalizeAvailability(rules: AvailabilityRule[]): AvailabilityRule[] {
  const normalized: AvailabilityRule[] = [];
  for (const rule of rules) {
    const { weekday } = rule;
    const day = weekdays[weekday - 1];
    if (!day || !Number.isInteger(weekday)) throw new AvailabilityInputError('Kies een geldige weekdag.');
    const startTime = minuteTime(rule.startTime);
    const endTime = minuteTime(rule.endTime);
    if (!timePattern.test(startTime) || !timePattern.test(endTime)) {
      throw new AvailabilityInputError(`Vul voor ${day} beide tijden in uren en minuten in.`);
    }
    if (startTime >= endTime) {
      throw new AvailabilityInputError(`Kies voor ${day} een eindtijd na de begintijd (${startTime}).`);
    }
    const periods = normalized.filter(period => period.weekday === weekday);
    if (periods.length >= 4) throw new AvailabilityInputError(`Kies maximaal vier tijdsblokken voor ${day}.`);
    const overlap = periods.find(period => startTime < period.endTime && endTime > period.startTime);
    if (overlap) {
      throw new AvailabilityInputError(`Op ${day} overlappen de tijdsblokken ${overlap.startTime}–${overlap.endTime} en ${startTime}–${endTime}. Pas een van beide aan.`);
    }
    normalized.push({ weekday, startTime, endTime });
  }
  return normalized;
}

export function availabilityFromForm(form: FormData): AvailabilityRule[] {
  const rules: AvailabilityRule[] = [];
  weekdays.forEach((day, index) => {
    const weekday = index + 1;
    if (form.get(`enabled_${weekday}`) !== 'on') return;
    const starts = form.getAll(`start_${weekday}`).map(String);
    const ends = form.getAll(`end_${weekday}`).map(String);
    if (!starts.length || starts.length !== ends.length) {
      throw new AvailabilityInputError(`Vul voor ${day} elk tijdsblok volledig in.`);
    }
    starts.forEach((startTime, i) => rules.push({ weekday, startTime, endTime: ends[i] }));
  });
  return rules;
}

// The administrative profile uses four individually named rows per day.
// Retain partial entries for redisplay before validating the entire draft.
export function practitionerAvailabilityDraft(form: FormData) {
  const rules = [];
  for (let weekday = 1; weekday <= 7; weekday++) {
    for (let row = 0; row < 4; row++) {
      const start_time = String(form.get(`start_${weekday}_${row}`) || '');
      const end_time = String(form.get(`end_${weekday}_${row}`) || '');
      if (start_time || end_time) rules.push({ weekday, start_time, end_time });
    }
  }
  return rules;
}

export function practitionerAvailability(rules: ReturnType<typeof practitionerAvailabilityDraft>) {
  return normalizeAvailability(rules.map(({ weekday, start_time, end_time }) => ({
    weekday, startTime: start_time, endTime: end_time,
  }))).map(({ weekday, startTime, endTime }) => ({
    weekday, start_time: startTime, end_time: endTime,
  }));
}

export function availabilityRuleFromRow(row: Record<string, unknown>): AvailabilityRule {
  return {
    weekday: Number(row.weekday),
    startTime: minuteTime(String(row.start_time)),
    endTime: minuteTime(String(row.end_time)),
  };
}

// A profile edit also replaces the schedule. Compare the actual hours so that
// saving unchanged hours through another view doesn't invalidate an open form.
export function scheduleSnapshot(rules: AvailabilityRule[]) {
  return JSON.stringify(rules.map(r => [r.weekday, r.startTime, r.endTime]).sort());
}
