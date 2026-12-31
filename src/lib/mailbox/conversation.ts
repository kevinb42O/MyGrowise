import type { FetchMessageObject } from 'imapflow';
import type { Header } from './types.ts';
import { validAddress } from './validation.ts';

export type ConversationResult = { items: Header[]; limited: boolean };
export const threadFields = ['Message-ID', 'In-Reply-To', 'References'];

// Never join two different correspondents on a quoted identifier alone.
// Web forms are sent by the practice to itself with the visitor in Reply-To.
export function conversationPeer(row: FetchMessageObject, own: string) {
  const env = row.envelope;
  if (!own || row.flags?.has('\\Deleted') || row.flags?.has('\\Draft') || env?.from?.length !== 1
      || env.to?.length !== 1 || env.cc?.length || env.bcc?.length || (env.replyTo?.length ?? 0) > 1) return;
  const from = env.from[0].address?.toLowerCase();
  const to = env.to[0].address?.toLowerCase();
  const reply = env.replyTo?.[0]?.address?.toLowerCase();
  if (from !== own && to !== own) return;
  const form = from === own && to === own;
  if (!form && reply && reply !== from) return;
  const peer = form ? reply : from === own ? to : from;
  if (peer && peer !== own && validAddress(peer)) return peer;
}

// Only the three requested header fields are fetched. Ignore malformed identifiers,
// duplicate Message-ID fields, free text, and unusably long references.
export function threadIds(headers?: Buffer): string[] {
  if (!headers || headers.length > 16_384) return [];
  const lines = headers.toString('latin1').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/);
  const own = lines.filter(line => /^message-id:/i.test(line));
  if (own.length !== 1) return [];
  const id = own[0].slice('message-id:'.length).trim();
  const valid = (value: string) => value.length <= 252 && /^<[^<>@\s\x00-\x1f\x7f]+@[^<>@\s\x00-\x1f\x7f]+>$/.test(value);
  if (!valid(id)) return [];
  const field = (name: string) => lines.filter(line => line.toLowerCase().startsWith(name + ':'))
    .flatMap(line => line.slice(name.length + 1).split(/\s+/))
    .flatMap(token => {
      // Some senders omit the space between IDs. Never extract an ID from
      // inside a word or an otherwise malformed token.
      const ids = token.split(/(?<=>)(?=<)/);
      return ids.every(valid) ? ids : [];
    });
  const ancestors = field('references');
  // Keep the root and the immediate parent even if a long References list is abbreviated.
  return [...new Set([id, ...ancestors.slice(0, 1), ...ancestors.slice(-32), ...field('in-reply-to').slice(-1)])];
}

type Candidate = { mail: Header; ids: string[] };

function nextMessage(waiting: Map<string, Set<string>>) {
  for (const [id, parents] of waiting) if (!parents.size) return id;
  // Every remaining mail depends on another. Follow the links into a cycle
  // and break it there, so descendants outside the cycle still follow it.
  const path = new Set<string>();
  let id = waiting.keys().next().value!;
  while (!path.has(id)) {
    path.add(id);
    id = waiting.get(id)!.values().next().value!;
  }
  return id;
}

export function linkedMessages(seed: Candidate, candidates: Candidate[]) {
  // A reply may only refer to the direct parent. Follow links in either direction,
  // independent of folder or arrival order, and collapse copies of the same mail.
  const byId = new Map<string, Candidate[]>();
  for (const candidate of [seed, ...candidates]) {
    for (const id of candidate.ids) {
      const bucket = byId.get(id) || [];
      bucket.push(candidate);
      byId.set(id, bucket);
    }
  }
  const pending = new Set(seed.ids);
  const connected = new Map([[seed.ids[0], seed]]);
  for (const key of pending) {
    for (const candidate of byId.get(key) || []) {
      const [id] = candidate.ids;
      const copy = connected.get(id);
      // Some copies lose the References field. Keep the chosen UID but recover
      // missing links from a copy with the exact same correspondent and ID.
      if (copy && (copy.ids.length > 1 || candidate.ids.length === 1)) continue;
      connected.set(id, copy ? { mail: copy.mail, ids: candidate.ids } : candidate);
      for (const link of candidate.ids) pending.add(link);
    }
  }

  // Sender clocks can disagree. Pick the earliest mail whose known parents
  // have already appeared, retaining chronological order on independent branches.
  const ordered = [...connected.values()].sort((a,b) =>
    a.mail.date.localeCompare(b.mail.date) || a.ids[0].localeCompare(b.ids[0]));
  const waiting = new Map<string, Set<string>>();
  for (const { ids } of ordered) {
    waiting.set(ids[0], new Set(ids.slice(1).filter(id => connected.has(id))));
  }
  const items: Header[] = [];
  while (waiting.size) {
    const id = nextMessage(waiting);
    waiting.delete(id);
    items.push(connected.get(id)!.mail);
    for (const child of byId.get(id) || []) waiting.get(child.ids[0])?.delete(id);
  }
  return items;
}
