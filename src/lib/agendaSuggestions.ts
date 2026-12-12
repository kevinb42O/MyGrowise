export type AgendaSlot = { startsAt: string; endsAt: string };
export type SlotFilters = { from: string; weekday: string; period: string };
export type SlotChoice = AgendaSlot & { local: string; end: string };
const parts = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const local = (ms: number) => parts.format(ms).replace(' ', 'T');

export function weeksFrom(after: number, weeks: number) {
  // Add calendar days to the Brussels date, even in a 23- or 25-hour day.
  const date = new Date(local(after).slice(0, 10));
  date.setUTCDate(date.getUTCDate() + 7 * weeks);
  return date.toISOString().slice(0, 10);
}

export function validSlots(slots: AgendaSlot[], duration: number, after: number) {
  const unique = new Map<number, SlotChoice>();
  for (const slot of slots) {
    const start = Date.parse(slot.startsAt), end = Date.parse(slot.endsAt);
    if (start < after || end - start !== duration * 60000) continue;
    const wall = local(start);
    // datetime-local cannot represent the repeated hour at the autumn clock change.
    if (wall === local(start - 3600000) || wall === local(start + 3600000)) continue;
    unique.set(start, { ...slot, local: wall, end: local(end) });
  }
  return [...unique.values()].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

export function matchingSlots(slots: SlotChoice[], filters: SlotFilters) {
  const first: SlotChoice[] = [], remaining: SlotChoice[] = [];
  const days = new Set<string>();
  for (const slot of slots) {
    const day = slot.local.slice(0, 10);
    if (day < filters.from) continue;
    if (filters.weekday && String(new Date(day).getUTCDay()) !== filters.weekday) continue;
    const hour = Number(slot.local.slice(11, 13));
    if (filters.period && (hour < 12 ? 'am' : hour < 17 ? 'pm' : 'evening') !== filters.period) continue;
    if (!days.has(day) && first.length < 3) {
      days.add(day);
      first.push(slot);
    } else remaining.push(slot);
  }
  // Lead with a choice of dates instead of three consecutive quarter-hour starts.
  return [...first, ...remaining];
}
