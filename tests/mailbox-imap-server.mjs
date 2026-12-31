// Small loopback-only IMAP fixture. No env files, real accounts, mail delivery or external services.
import { createServer } from 'node:net';
import { once } from 'node:events';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { createMailbox } from '../src/lib/mailbox/imap.ts';

export async function fixture(t, options = {}) {
  const commands = [];
  const inbox = 'INBOX';
  const boxes = new Map([
    [inbox, new Map()], ['INBOX.Sent', new Map()], ['INBOX.Drafts', new Map()],
    ['INBOX.Trash', new Map()], ['INBOX.Spam', new Map()],
  ]);
  const caps = 'IMAP4rev1 NAMESPACE SPECIAL-USE' + (options.noMove ? '' : ' MOVE') + (options.noUidPlus ? '' : ' UIDPLUS');
  let serial = 0;
  function put(path, raw, extra = {}) {
    const uid = ++serial;
    boxes.get(path).set(uid, { uid, raw, flags: new Set(), ...extra });
    return uid;
  }
  const sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.setEncoding('latin1');
    const write = line => socket.write(line + '\r\n', 'latin1');
    write('* OK fixture');
    let pending = '', literal, selected;
    socket.on('data', async chunk => {
      pending += chunk;
      while (pending) {
        if (literal) {
          if (pending.length < literal.length + 2) return;
          const raw = Buffer.from(pending.slice(0, literal.length), 'latin1');
          pending = pending.slice(literal.length + 2);
          const extra = { flags: literal.flags };
          if (options.parseAppends) {
            const parsed = await simpleParser(raw, { skipHtmlToText: true, skipTextToHtml: true });
            extra.from = parsed.from?.value[0]?.address?.split('@')[0] || 'info';
            extra.to = parsed.to?.value[0]?.address?.split('@')[0] || '';
            extra.reply = parsed.replyTo?.value[0]?.address?.split('@')[0];
            extra.subject = parsed.subject || '';
          }
          const uid = put(literal.path, raw, extra);
          write(`${literal.tag} OK [APPENDUID 71 ${uid}] done`);
          literal = undefined;
          continue;
        }
        const end = pending.indexOf('\r\n');
        if (end < 0) return;
        const line = pending.slice(0, end);
        pending = pending.slice(end + 2);
        const [tag, ...parts] = line.split(' ');
        const cmd = parts.join(' ');
        commands.push(cmd);
        const path = parts[1]?.replaceAll('"', '');
        const box = boxes.get(selected);
        if (cmd === 'CAPABILITY') write('* CAPABILITY ' + caps);
        else if (cmd.startsWith('LOGIN ')) { /* synthetic credentials only */ }
        else if (cmd === 'NAMESPACE') write('* NAMESPACE (("INBOX." ".")) NIL NIL');
        else if (/^(LIST|LSUB) /.test(cmd)) {
          for (const key of boxes.keys()) {
            const special = key === inbox || key === 'INBOX.Archive' ? '' : '\\' + key.split('.')[1].replace('Spam', 'Junk');
            write(`* ${parts[0]} (${special}) "." "${key}"`);
          }
        } else if (cmd.startsWith('STATUS ')) {
          const unseen = [...boxes.get(inbox).values()].filter(mail => !mail.flags.has('\\Seen')).length;
          write(`* STATUS INBOX (UNSEEN ${unseen})`);
        } else if (/^(EXAMINE|SELECT) /.test(cmd)) {
          selected = path;
          write('* FLAGS (\\Seen \\Flagged \\Deleted \\Draft)');
          write(`* ${boxes.get(selected).size} EXISTS`);
          write('* OK [UIDVALIDITY 71] stable');
          write(`${tag} OK [${parts[0] === 'EXAMINE' ? 'READ-ONLY' : 'READ-WRITE'}] done`);
          continue;
        } else if (cmd.startsWith('UID SEARCH ')) {
          const anchors = [...cmd.matchAll(/HEADER "?(?:MESSAGE-ID|IN-REPLY-TO|REFERENCES)"? "?(<[^<>\s]+>)/ig)].map(m=>m[1]);
          const since = cmd.match(/SINCE "?(\d+)-Jan-2026/i)?.[1];
          const matches = [...box.values()].filter(item => !item.flags.has('\\Deleted')
            && (!anchors.length || anchors.some(id => item.raw.toString('latin1').split(/\r?\n\r?\n/,1)[0].includes(id)))
            && (!since || (item.day || 1) >= Number(since))
            && (!cmd.includes('UNSEEN') || !item.flags.has('\\Seen'))
            && (!cmd.includes('FLAGGED') || item.flags.has('\\Flagged')));
          write('* SEARCH ' + matches.map(i => i.uid).join(' '));
        } else if (cmd.startsWith('UID FETCH ')) {
          const ranges = parts[2].split(',').map(set => set.split(':').map(Number));
          for (const [uid, message] of box.entries()) {
            if (!ranges.some(([a, b = a]) => a <= uid && uid <= b)) continue;
            const attrs = ['UID ' + uid, 'FLAGS (' + [...message.flags].join(' ') + ')'];
            if (cmd.includes('RFC822.SIZE')) attrs.push('RFC822.SIZE ' + (message.size ?? message.raw.length));
            if (cmd.includes('ENVELOPE')) {
              const from = `(("Test" NIL "${message.from || 'lea'}" "example.test"))`;
              const to = message.to === '' ? 'NIL' : `((NIL NIL "${message.to || 'info'}" "example.test"))`;
              const reply = message.reply ? `((NIL NIL "${message.reply}" "example.test"))` : from;
              const cc = message.cc ? `((NIL NIL "${message.cc}" "example.test"))` : 'NIL';
              const label = message.subject ?? `Sample ${uid}`;
              const subject = JSON.stringify(/[^ -~]/.test(label) ? `=?UTF-8?B?${Buffer.from(label).toString('base64')}?=` : label);
              const source = message.raw.subarray(0,8192).toString('latin1');
              const fields = source.split(/\r?\n\r?\n/,1)[0];
              const messageId = fields.match(/^Message-ID:[ \t]*(<[^<>\s]+>)/im)?.[1];
              const date = fields.match(/^Date:[ \t]*(.+)$/im)?.[1];
              attrs.push(`ENVELOPE (${JSON.stringify(date) || 'NIL'} ${subject} ${from} NIL ${reply} ${to} ${cc} NIL NIL ${JSON.stringify(messageId) || 'NIL'})`);
              attrs.push(`INTERNALDATE "${String(message.day || 1).padStart(2,'0')}-Jan-2026 10:00:00 +0000"`);
              const text = '("TEXT" "PLAIN" NIL NIL NIL "7BIT" 3 1)';
              const pdf = '("APPLICATION" "PDF" ("NAME" "document.pdf") NIL NIL "BASE64" 12 NIL ("ATTACHMENT" ("FILENAME" "document.pdf")))';
              const structure = /^Content-Type: application\/pdf/im.test(source) ? '('+text+pdf+' "MIXED")' : text;
              attrs.push('BODYSTRUCTURE '+(message.structure || structure));
            }
            const requested = cmd.match(/BODY\.PEEK\[(HEADER\.FIELDS \(([^)]+)\))\]/i);
            if (requested) {
              const fields = requested[2].toLowerCase().split(' ');
              const values = message.raw.toString('latin1').split(/\r?\n\r?\n/,1)[0].split(/\r?\n(?![ \t])/)
                .filter(line => fields.includes(line.split(':',1)[0].toLowerCase()));
              const headers = values.join('\r\n')+'\r\n\r\n';
              attrs.push(`BODY[${requested[1]}] {${headers.length}}\r\n${headers}`);
            }
            if (cmd.includes('BODY.PEEK[]')) attrs.push(`BODY[] {${message.raw.length}}\r\n${message.raw.toString('latin1')}`);
            write(`* ${[...box.keys()].indexOf(uid) + 1} FETCH (${attrs.join(' ')})`);
          }
        } else if (cmd.startsWith('UID STORE ')) {
          const item = box.get(Number(parts[2]));
          const flag = parts[4].replace(/[()]/g, '');
          if (parts[3].startsWith('+')) item.flags.add(flag);
          else item.flags.delete(flag);
        } else if (cmd.startsWith('APPEND ')) {
          literal = { tag, path, length: Number(cmd.match(/\{(\d+)\}$/)[1]), flags: new Set(cmd.match(/\\\w+/g)) };
          write('+ ready');
          continue;
        } else if (cmd.startsWith('CREATE ')) boxes.set(path, new Map());
        else if (cmd.startsWith('SUBSCRIBE ')) { /* created */ }
        else if (cmd.startsWith('UID MOVE ')) {
          const uid = Number(parts[2]);
          const dst = parts[3].replaceAll('"', '');
          const {uid: previousUid, ...previous} = box.get(uid);
          box.delete(uid);
          const next = put(dst, previous.raw, previous);
          write(`* OK [COPYUID 71 ${uid} ${next}] moved`);
        } else if (cmd.startsWith('UID EXPUNGE ')) {
          const uid = Number(parts[2]);
          if (box.get(uid).flags.has('\\Deleted')) box.delete(uid);
        } else if (cmd === 'LOGOUT') write('* BYE closing');
        else {
          write(tag + ' BAD unknown fixture command');
          continue;
        }
        write(tag + ' OK done');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    for (const socket of sockets) socket.destroy();
    server.close();
  });
  const mail = createMailbox(() => new ImapFlow({
    host: '127.0.0.1', port: server.address().port, secure: false, doSTARTTLS: false,
    auth: { user: 'info@example.test', pass: 'fixture' }, logger: false, socketTimeout: 2000, disableAutoIdle: true,
  }));
  return { mail, put, boxes, commands, port: server.address().port };
}
