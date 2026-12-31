import { createHash } from 'node:crypto';
import { ImapFlow, type FetchMessageObject, type MessageStructureObject, type SearchObject } from 'imapflow';
import { simpleParser, type Attachment as MimeAttachment } from 'mailparser';
import { verifiedExtension } from './attachmentValidation.ts';
import { imageCids } from './inlineImages.ts';
import { asText, cleanHtml } from './validation.ts';
import { conversationPeer, linkedMessages, threadIds, threadFields, type ConversationResult } from './conversation.ts';
import { folders, reminderKey, type Detail, type Folder, type Header, type ListQuery, type ListResult } from './types.ts';

const PAGE_SIZE = 25;
const MAX_MESSAGE = 20_000_000;
const byUid = { uid: true } as const;
const headerQuery = { uid: true, flags: true, envelope: true, internalDate: true, bodyStructure: true };

class MailboxError extends Error {}

function webnode() {
  if (import.meta.env.DEV) throw new MailboxError('mailbox_unavailable');
  const user = import.meta.env.SUPPORT_SMTP_USER;
  const pass = import.meta.env.SUPPORT_SMTP_PASSWORD;
  if (!user || !pass || user.toLowerCase() !== 'info@mygrowise.be') throw new MailboxError('mailbox_unavailable');
  return new ImapFlow({
    host: 'imap.mail.webnode.com', port: 993, secure: true, auth: { user, pass },
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    logger: false, disableAutoIdle: true, connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 12000,
    maxLineLength: 2_000_000, maxLiteralSize: MAX_MESSAGE, maxResponseSize: MAX_MESSAGE + 2_000_000,
  });
}

function parseId(id: string) {
  const match = /^([a-z]+):([1-9]\d{0,19}):([1-9]\d{0,9})$/.exec(id);
  if (!match || !folders.includes(match[1] as Folder) || Number(match[3]) > 4294967295) {
    throw new MailboxError('mailbox_invalid');
  }
  return { folder: match[1] as Folder, validity: match[2], uid: Number(match[3]) };
}

type Paths = Partial<Record<Folder, string>>;
const archivePath = (client: ImapFlow) => (client.namespace?.prefix || '') + 'Archive';

async function paths(client: ImapFlow) {
  const result: Paths = { inbox: 'INBOX' };
  const list = await client.list();
  for (const folder of folders) {
    if (folder === 'inbox') continue;
    const match = list.find(entry => entry.specialUse?.toLowerCase() === '\\' + folder && !entry.flags.has('\\Noselect'));
    if (match) result[folder] = match.path;
  }
  // An ordinary CREATE need not assign the Archive special-use flag.
  result.archive ??= list.find(entry => entry.path === archivePath(client)
    && !entry.flags.has('\\Noselect') && !entry.flags.has('\\NonExistent'))?.path;
  return result;
}

async function unread(client: ImapFlow) {
  const count = await client.status('INBOX', { unseen: true });
  if (!count || count.unseen == null) throw new MailboxError('mailbox_unavailable');
  return count.unseen;
}

function hasFile(part?: MessageStructureObject): boolean {
  if (!part) return false;
  const type = part.type.toLowerCase();
  if (type.startsWith('multipart/')) return !!part.childNodes?.some(hasFile);
  // Match mailparser: a non-text leaf is also a file when the sender supplied
  // neither a filename nor a Content-Disposition, e.g. an unnamed PDF.
  return !['text/plain', 'text/html', 'message/delivery-status'].includes(type)
    || (!!part.disposition && part.disposition.toLowerCase() !== 'inline');
}

function label(value?: string) {
  return (value || '').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 512);
}

function address(value?: string) {
  // Never "fix" a malformed address in a way that could route a reply to someone else.
  return value && value.length <= 254 && !/[\p{Cc}\p{Cf}\s]/u.test(value) ? value : '';
}

// MOVEs change the folder and UID. Use only a digest of stable envelope fields.
// A message without an ID can still be recognised by its delivery metadata.
function identity(message: FetchMessageObject) {
  const env = message.envelope;
  if (!env) throw new MailboxError('message_missing');
  return createHash('sha256').update(JSON.stringify([
    env.messageId, env.from?.[0]?.address, env.to?.[0]?.address, env.date, env.subject, message.internalDate,
  ])).digest('hex');
}

function header(folder: Folder, validity: bigint, message: FetchMessageObject): Header {
  const envelope = message.envelope;
  const date = new Date(message.internalDate ?? envelope?.date ?? 0);
  return {
    [reminderKey]: identity(message),
    id: `${folder}:${validity}:${message.uid}`, folder,
    date: Number.isFinite(date.valueOf()) ? date.toISOString() : new Date(0).toISOString(),
    subject: label(envelope?.subject), from: address(envelope?.from?.[0]?.address),
    fromName: label(envelope?.from?.[0]?.name),
    to: (envelope?.to ?? []).map(item => address(item.address)).filter(Boolean),
    replyTo: address(envelope?.replyTo?.[0]?.address) || undefined,
    read: !!message.flags?.has('\\Seen'), flagged: !!message.flags?.has('\\Flagged'),
    isDraft: !!message.flags?.has('\\Draft'), attachments: hasFile(message.bodyStructure),
  };
}

// A server-side address search is a substring search. Never link to a dossier on that alone.
function corresponds(mail: Header, address: string) {
  return [mail.from, mail.replyTo, ...mail.to].some(item => item?.toLowerCase() === address.toLowerCase());
}

type LoadDates = (items:Header[]) => Promise<void>;
async function list(client: ImapFlow, q: ListQuery, loadDates?:LoadDates): Promise<ListResult> {
  const { page, contact, filter, search } = q;
  if (!Number.isSafeInteger(page) || page < 1 || !folders.includes(q.folder) || !['all', 'flagged', 'unread'].includes(filter)
      || typeof search !== 'string' || search.length > 256 || /[\p{Cc}]/u.test(search)
      || (contact !== undefined && (!contact || contact.length > 254 || /[\p{Cc}\s]/u.test(contact)))) {
    throw new MailboxError('mailbox_invalid');
  }
  const query: SearchObject = { deleted: false };
  if (filter === 'unread') query.seen = false;
  if (filter === 'flagged') query.flagged = true;
  if (search.trim()) query.text = search.trim();
  if (contact) query.or = [{ from: contact }, { to: contact }, { header: { 'Reply-To': contact } }];

  const offset = (page - 1) * PAGE_SIZE;
  const locations = await paths(client);
  const unreadCount = await unread(client);
  const items: Header[] = [];
  const follow = filter === 'flagged' && ['inbox','sent','archive'].includes(q.folder);
  const merged = contact || follow;
  const sources: Folder[] = merged ? ['inbox', 'sent', 'archive'] : [q.folder];
  for (const folder of sources) {
    const path = locations[folder];
    if (!path) {
      if (folder === 'archive') continue; // Webnode creates no archive by default.
      throw new MailboxError('mailbox_unavailable');
    }
    const box = await client.mailboxOpen(path, { readOnly: true });
    if (!box.exists) continue;
    const matches = await client.search(query, byUid);
    if (!matches) throw new MailboxError('mailbox_unavailable');
    matches.sort((a, b) => b - a);
    // Never load message bodies for search or history. Merge history by date before paginating,
    // since an older message can have a newer UID when moved to the archive.
    const ids = merged ? matches : matches.slice(offset, offset + PAGE_SIZE + 1);
    for (let start = 0; start < ids.length; start += 75) {
      const batch = ids.slice(start, start + 75);
      const rows = await client.fetchAll(batch, headerQuery, byUid);
      for (const row of rows.sort((a, b) => b.uid - a.uid)) {
        if (!batch.includes(row.uid) || !row.envelope || row.flags?.has('\\Deleted')) continue;
        const mail = header(folder, box.uidValidity, row);
        if (!contact || corresponds(mail, contact)) items.push(mail);
      }
    }
  }
  let datesUnavailable = false;
  if (loadDates && items.some(mail => mail.flagged)) {
    try { await loadDates(items); }
    catch { datesUnavailable = true; }
  }
  if (merged) items.sort((a,b) => (follow ? (a.followUp || 'z').localeCompare(b.followUp || 'z') : 0)
    || b.date.localeCompare(a.date));
  const first = merged ? offset : 0;
  return { ...(datesUnavailable && {datesUnavailable}), unread: unreadCount, items: items.slice(first, first + PAGE_SIZE), page, hasMore: items.length > first + PAGE_SIZE };
}

// One connection per operation. An IMAP UID is meaningful only in its original folder and UIDVALIDITY.
async function select(client: ImapFlow, id: string, mode: 'read' | 'write' | 'conversation' | 'flag') {
  const parsed = parseId(id);
  const write = mode === 'write' || mode === 'flag';
  const locations = await paths(client);
  const path = locations[parsed.folder];
  if (!path) throw new MailboxError('message_missing');
  const box = await client.mailboxOpen(path, { readOnly: !write });
  if (String(box.uidValidity) !== parsed.validity) throw new MailboxError('message_missing');
  if (write && box.readOnly) throw new MailboxError('mailbox_changed');
  const fields = mode === 'flag' ? { uid:true,flags:true,envelope:true,internalDate:true }
    : write ? { uid: true, flags: true }
    : mode === 'conversation' ? { ...headerQuery, headers: threadFields } : { ...headerQuery, size: true };
  const row = await client.fetchOne(parsed.uid, fields, byUid);
  if (!row || row.uid !== parsed.uid || row.flags?.has('\\Deleted')) throw new MailboxError('message_missing');
  return { ...parsed, locations, box, row };
}

const THREAD_SCAN_PER_FOLDER = 500;

// For unusually large correspondences, prioritise direct links and then nearby
// UIDs. UIDs from another folder are unrelated, so use the date there instead.
async function nearby(client: ImapFlow, others: number[], query: SearchObject, ids: string[], date: string, uid?: number) {
  const anchors = [...new Set([ids[0], ids[1], ids.at(-1)].filter((id): id is string => !!id))];
  const direct = await client.search({
    deleted: false,
    or: anchors.flatMap(id => threadFields.map(field => ({header: {[field]: id}}))),
  }, byUid);
  if (!direct) throw new MailboxError('mailbox_unavailable');
  const directIds = new Set(direct);
  if (!uid) {
    const later = await client.search({ ...query, since: new Date(date) }, byUid);
    if (!later) throw new MailboxError('mailbox_unavailable');
    uid = later.reduce((first, value) => Math.min(first, value), Infinity);
  }
  const pivot = uid;
  const distance = (value: number) => Number.isFinite(pivot) ? Math.abs(value - pivot) : -value;
  return others.sort((a,b) => Number(directIds.has(b)) - Number(directIds.has(a)) || distance(a) - distance(b))
    .slice(0, THREAD_SCAN_PER_FOLDER);
}

function timelineHeader(folder: Folder, validity: bigint, row: FetchMessageObject) {
  const mail = header(folder, validity, row);
  // Imported and moved mail can have a much later INTERNALDATE than its Date header.
  const sent = row.envelope?.date && new Date(row.envelope.date);
  if (sent && Number.isFinite(sent.getTime())) mail.date = sent.toISOString();
  return mail;
}

// The IMAP search is approximate, so addresses and thread identifiers must also
// agree locally. Never fetch message bodies or mark a related mail as read.
async function conversation(client: ImapFlow, id: string): Promise<ConversationResult> {
  const sources: Folder[] = ['inbox', 'sent', 'archive'];
  if (!sources.includes(parseId(id).folder)) throw new MailboxError('mailbox_invalid');
  const seed = await select(client, id, 'conversation');
  const own = (import.meta.env?.SUPPORT_FROM_EMAIL || client.options.auth?.user || '').trim().toLowerCase();
  const peer = conversationPeer(seed.row, own);
  const ids = threadIds(seed.row.headers);
  const mail = timelineHeader(seed.folder, seed.box.uidValidity, seed.row);
  if (!peer || !ids.length) return { items: [mail], limited: false };
  const query: SearchObject = {
    deleted: false, or: [{ from: peer }, { to: peer }, { header: { 'Reply-To': peer } }],
  };
  const candidates = [];
  let limited = false;
  // Start with the already examined folder to avoid opening it twice.
  for (const folder of [seed.folder, ...sources.filter(source => source !== seed.folder)]) {
    const path = seed.locations[folder];
    if (!path) {
      if (folder === 'archive') continue;
      throw new MailboxError('mailbox_unavailable');
    }
    const box = folder === seed.folder ? seed.box : await client.mailboxOpen(path, { readOnly: true });
    if (!box.exists) continue;
    const matches = await client.search(query, byUid);
    if (!matches) throw new MailboxError('mailbox_unavailable');
    let others = matches.filter(uid => folder !== seed.folder || uid !== seed.uid);
    if (others.length > THREAD_SCAN_PER_FOLDER) {
      limited = true;
      others = await nearby(client, others, query, ids, mail.date, folder === seed.folder ? seed.uid : undefined);
    }
    for (let start = 0; start < others.length; start += 75) {
      const batch = others.slice(start, start + 75);
      const rows = await client.fetchAll(batch, { ...headerQuery, headers: threadFields }, byUid);
      for (const row of rows) {
        if (!batch.includes(row.uid) || conversationPeer(row, own) !== peer) continue;
        const links = threadIds(row.headers);
        if (links.length) candidates.push({ mail: timelineHeader(folder, box.uidValidity, row), ids: links });
      }
    }
  }
  return { items: linkedMessages({ mail, ids }, candidates), limited };
}

async function read(client: ImapFlow, id: string) {
  const { folder, box, row } = await select(client, id, 'read');
  if (row.size == null || row.size > MAX_MESSAGE) throw new MailboxError('message_large');
  const result = await client.fetchOne(row.uid, { source: true }, byUid);
  if (!result || !result.source) throw new MailboxError('message_missing');
  const parsed = await simpleParser(result.source, {
    skipImageLinks: true, skipTextToHtml: true, skipHtmlToText: true, skipTextLinks: true, ignoreEmbedded: true,
    maxChildNodes: 500,
  });
  return { mail: header(folder, box.uidValidity, row), parsed };
}

async function fileInfo(file: MimeAttachment, index: number) {
  const supplied = label(file.filename).replace(/[<>:"/\\|?*]/g, '_').replace(/^\.+/, '').slice(0, 180);
  const contentType = /^[\w+.-]+\/[\w+.-]+$/.test(file.contentType) ? file.contentType : 'application/octet-stream';
  const filename = supplied || `bijlage-${index + 1}` + await verifiedExtension(contentType,file.content);
  return { index, filename, contentType, size: file.content.length };
}

function messageId(value?: string) {
  return value && /^<[^<>\s\p{Cc}]{1,250}>$/u.test(value) ? value : undefined;
}

export function createMailbox(connect: () => ImapFlow) {
  async function run<T>(action: (client: ImapFlow) => Promise<T>): Promise<T> {
    let client: ImapFlow | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      client = connect();
      client.on('error', () => client?.close());
      timer = setTimeout(() => client?.close(), 30_000);
      await client.connect();
      return await action(client);
    } catch (error) {
      // Upstream errors can contain mail headers, server commands or credentials.
      if (error instanceof MailboxError) throw error;
      throw new MailboxError('mailbox_unavailable');
    } finally {
      if (client?.usable) await client.logout().catch(() => {});
      clearTimeout(timer);
      client?.close();
    }
  }

  return {
    list: (query: ListQuery, dates?:LoadDates) => run(client => list(client, query, dates)),
    conversation: (id: string) => run(client => conversation(client, id)),
    unread: () => run(unread),
    open: (id: string) => run(async (client): Promise<Detail> => {
      const { mail, parsed } = await read(client, id);
      let text = parsed.text || '';
      // Some senders put a lone HTML part inside multipart/mixed, which has no text alternative.
      // Strip images and tracking pixels, but keep the link targets visible in plain text.
      let draftHtml: string | undefined;
      if (parsed.html && (!text.trim() || mail.folder === 'drafts')) {
        if (parsed.html.length > 1_000_000) throw new MailboxError('message_large');
        const html = cleanHtml(parsed.html.replace(/<\/(?:div|tr|section|h[13-6])>/gi, '$&<br>')
          .replace(/<\/(?:td|th)>/gi, '$& '));
        if (!text.trim()) text = asText(html);
        if (mail.folder === 'drafts') draftHtml = html;
      }
      const inline = new Set(imageCids(draftHtml || ''));
      const files: Detail['files'] = [];
      for (const [index,file] of parsed.attachments.entries()) {
        const info = await fileInfo(file,index);
        const cid = file.cid;
        if (cid && inline.has(cid) && ['image/jpeg','image/png'].includes(info.contentType)) {
          inline.delete(cid);
          files.push({...info,cid});
        } else files.push(info);
      }
      if (Buffer.byteLength(text) > 1_000_000) throw new MailboxError('message_large');
      const recipients = [parsed.to || []].flat().flatMap(item => item.value);
      return {
        ...mail, text, files, attachments: !!files.length,
        multiRecipient: !!(parsed.cc || parsed.bcc || mail.to.length > 1 || recipients.length > 1
          || recipients.some(item => item.group)),
        messageId: messageId(parsed.messageId), inReplyTo: messageId(parsed.inReplyTo),
        draftHtml,
      };
    }),
    file: (id: string, index: number) => run(async client => {
      if (!Number.isSafeInteger(index) || index < 0) throw new MailboxError('attachment_missing');
      const { parsed } = await read(client, id);
      const file = parsed.attachments[index];
      if (!file) throw new MailboxError('attachment_missing');
      const { filename, contentType } = await fileInfo(file, index);
      return { content: file.content, filename, contentType };
    }),
    mark: (id: string, flag: 'read' | 'flagged', value: boolean) => run(async client => {
      if (!['read', 'flagged'].includes(flag) || typeof value !== 'boolean') throw new MailboxError('mailbox_invalid');
      const { uid, row } = await select(client, id, flag === 'flagged' ? 'flag' : 'write');
      const key = flag === 'flagged' ? identity(row) : undefined;
      const flags = [flag === 'read' ? '\\Seen' : '\\Flagged'];
      const ok = value ? await client.messageFlagsAdd(uid, flags, byUid) : await client.messageFlagsRemove(uid, flags, byUid);
      if (!ok) throw new MailboxError('mailbox_changed');
      return key;
    }),
    move: (id: string, target: Folder) => run(async client => {
      if (!folders.includes(target) || (target === 'drafts' && parseId(id).folder !== 'trash')) {
        throw new MailboxError('mailbox_invalid');
      }
      const { uid, locations, folder, row } = await select(client, id, 'write');
      if (target === folder) return;
      // Recheck the server flag in case another mail client changed it since the reader opened.
      if (folder === 'trash' && !!row.flags?.has('\\Draft') !== (target === 'drafts')) {
        throw new MailboxError('mailbox_changed');
      }
      if (!client.capabilities.has('MOVE')) throw new MailboxError('mailbox_changed');
      let path = locations[target];
      if (!path && target === 'archive') {
        // Only an explicit archive action may create the missing folder.
        path = archivePath(client);
        try { await client.mailboxCreate(path); }
        catch {
          path = (await paths(client)).archive;
        }
      }
      if (!path || !await client.messageMove(uid, path, byUid)) throw new MailboxError('mailbox_changed');
    }),
    append: (folder: 'sent' | 'drafts', raw: Buffer) => run(async client => {
      if (!['drafts', 'sent'].includes(folder) || !raw.length || raw.length > MAX_MESSAGE) throw new MailboxError('mailbox_invalid');
      const path = (await paths(client))[folder];
      if (!path || !client.capabilities.has('UIDPLUS')) throw new MailboxError('mailbox_unavailable');
      const flags = folder === 'drafts' ? ['\\Seen', '\\Draft'] : ['\\Seen'];
      const result = await client.append(path, raw, flags);
      if (!result || !result.uidValidity || !result.uid) throw new MailboxError('mailbox_changed');
      return `${folder}:${result.uidValidity}:${result.uid}`;
    }),
    removeDraft: (id: string) => run(async client => {
      if (parseId(id).folder !== 'drafts') throw new MailboxError('mailbox_invalid');
      const { uid, row } = await select(client, id, 'write');
      // Without UIDPLUS, EXPUNGE would also delete unrelated messages marked by other clients.
      if (!row.flags?.has('\\Draft') || !client.capabilities.has('UIDPLUS') || !await client.messageDelete(uid, byUid)) {
        throw new MailboxError('mailbox_changed');
      }
    }),
  };
}

export const imap = createMailbox(webnode);
