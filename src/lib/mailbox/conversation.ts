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
  const parents = lines.filter(line => /^(in-reply-to|references):/i.test(line))
    .flatMap(line => line.slice(line.indexOf(':') + 1).split(/\s+/)).filter(valid);
  return [id, ...parents.slice(-32)];
}

type Candidate = { mail: Header; ids: string[] };

export function linkedMessages(seed: string[], candidates: Candidate[]) {
  // A reply may only refer to the direct parent. Follow links in either direction,
  // independent of folder or arrival order, and collapse copies of the same mail.
  const byId = new Map<string, Candidate[]>();
  for (const candidate of candidates) {
    for (const id of candidate.ids) {
      const bucket = byId.get(id) || [];
      bucket.push(candidate);
      byId.set(id, bucket);
    }
  }
  const pending = new Set(seed);
  const seen = new Set([seed[0]]);
  const items: Header[] = [];
  for (const key of pending) {
    for (const { mail, ids } of byId.get(key) || []) {
      if (seen.has(ids[0])) continue;
      seen.add(ids[0]);
      items.push(mail);
      for (const id of ids) pending.add(id);
    }
  }
  return items.sort((a,b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}
