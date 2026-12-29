import type { PracticeMailStatus } from './practiceMail';

// Validation shared by the composer and POST route. Always check the files again on the server.
export type RecordMailReceipt = PracticeMailStatus;
export const maxMailBytes = 3_000_000;
export const maxMailFiles = 3;
export const maxSubjectLength = 150;
export const maxBodyLength = 6000;

export function recordMailStatus(receipt: RecordMailReceipt) {
  const labels = {
    sending: 'Mail wordt verstuurd', sent: 'Mail verstuurd',
    failed: 'Verzending mislukt', unknown: 'Verzending niet bevestigd',
  };
  const time = new Intl.DateTimeFormat('nl-BE', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Brussels',
  }).format(new Date(receipt.at));
  return `${labels[receipt.status]} · ${time}`;
}

export function recordMessageError(subject: string, body: string) {
  if (!subject.trim() || subject.length > maxSubjectLength || /[\p{Cc}\u2028\u2029]/u.test(subject)) {
    return `Vul een onderwerp van maximaal ${maxSubjectLength} tekens in op één regel.`;
  }
  if (!body.trim() || body.length > maxBodyLength || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(body)) {
    return `Schrijf een bericht van maximaal ${maxBodyLength} tekens.`;
  }
  return '';
}

const fileTypes = new Map([
  ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['png', 'image/png'], ['pdf', 'application/pdf'],
]);

export function attachmentType(file: File) {
  const ext = file.name.split('.').at(-1)?.toLowerCase() || '';
  return fileTypes.get(ext);
}

export function recordFilesError(files: File[]) {
  if (files.length > maxMailFiles) return 'Voeg maximaal drie bestanden toe.';
  if (files.reduce((sum, file) => sum + file.size, 0) > maxMailBytes) {
    return 'Je bijlagen zijn samen groter dan 3 MB. Kies een kleiner bestand of verwijder een bijlage.';
  }
  for (const file of files) {
    if (!file.size) return 'Een van de bestanden is leeg. Kies een ander bestand.';
    const name = file.name;
    if (name.length > 150 || name.trim() !== name || name.startsWith('.') || name.includes('..')
        || /%(?:0[ad]|22|2f|5c)/i.test(name)
        || /[\p{Cc}\p{Cf}<>:"/\\|?*]/u.test(name) || /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name)) {
      return 'Geef het bestand een korte, gewone naam zonder speciale tekens en kies het opnieuw.';
    }
    const type = attachmentType(file);
    if (!name.includes('.') || !type || (file.type && file.type !== 'application/octet-stream' && file.type !== type)) {
      return 'Kies een pdf, een JPG of een PNG met de juiste bestandsextensie.';
    }
  }
  return '';
}

// A renamed file can carry any MIME type. Check the signature and trailer in the bytes as well.
export function validAttachmentBytes(type: string, bytes: Uint8Array) {
  const has = (at: number, tag: number[]) => at >= 0 && tag.every((value, i) => bytes[at + i] === value);
  const end = bytes.length;
  if (type === 'application/pdf') {
    const decoder = new TextDecoder('latin1');
    return /^%PDF-(?:1\.\d|2\.0)\s/.test(decoder.decode(bytes.subarray(0, 10)))
      && /%%EOF[\r\n\t ]*$/.test(decoder.decode(bytes.subarray(-1024)));
  }
  if (type === 'image/png') {
    return end >= 57 && has(0, [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
      && has(end - 12, [0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]);
  }
  if (type === 'image/jpeg') {
    return end >= 20 && has(0, [0xff, 0xd8, 0xff]) && bytes[3] >= 0xc0 && has(end - 2, [0xff, 0xd9]);
  }
  return false;
}
