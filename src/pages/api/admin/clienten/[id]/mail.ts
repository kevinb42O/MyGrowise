import type { APIRoute } from 'astro';
import { hasPermission, isTrustedFormOrigin } from '../../../../../lib/adminAuth';
import { getPatientReference } from '../../../../../lib/clientRecords';
import type { WebsiteMailAttachment } from '../../../../../lib/commerce/websiteMail';
import { renderMessage } from '../../../../../lib/emailTemplate';
import { deliverPracticeMail, practiceSender, statusOf } from '../../../../../lib/practiceMail';
import { attachmentType, maxMailBytes, recordFilesError, recordMessageError, validAttachmentBytes } from '../../../../../lib/recordMail';
import { getSupabaseAdmin } from '../../../../../lib/supabase/server';

export const prerender = false;
const response = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { 'cache-control': 'private, no-store' } });
const problem = (error: string, status = 422) => response({ error }, status);
const unavailable = () => problem('Dit dossier is niet beschikbaar om te mailen.', 404);
const tooLarge = () => problem('De mail is te groot. Kies samen maximaal 3 MB aan bijlagen.', 413);
const maxRequestBytes = maxMailBytes + 64_000; // Message plus multipart boundaries and headers.
const allowedFields = new Set(['requestKey', 'expectedEmail', 'subject', 'body', 'attachments', 'operation']);
const requestKeyPattern = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;

export const POST: APIRoute = async ({ request, locals, params }) => {
  const user = locals.currentUser;
  if (!user || !hasPermission(user, 'client_records.write') || !isTrustedFormOrigin(request)) {
    return problem('Je hebt geen toegang om te mailen vanuit dit dossier.', 403);
  }
  const type = request.headers.get('content-type') || '';
  if (!request.body || !/^multipart\/form-data\s*;/i.test(type)) return problem('Ongeldig mailformulier.', 400);
  if (Number(request.headers.get('content-length')) > maxRequestBytes) return tooLarge();

  let form: FormData;
  let received = 0;
  try {
    // Limit streamed requests too, before asking the multipart parser to buffer the body.
    const capped = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > maxRequestBytes) return controller.error(new Error('mail_too_large'));
        controller.enqueue(chunk);
      },
    }));
    form = await new Response(capped, { headers: { 'content-type': type } }).formData();
  } catch {
    return received > maxRequestBytes ? tooLarge() : problem('De mail kon niet worden ingelezen. Controleer je bijlagen.', 400);
  }
  if ([...form.keys()].some(field => !allowedFields.has(field))) return problem('Ongeldig mailformulier.', 400);
  const field = (name: string) => {
    const values = form.getAll(name);
    return values.length === 1 && typeof values[0] === 'string' ? values[0] : '';
  };
  const requestKey = field('requestKey');
  if (!requestKeyPattern.test(requestKey)) return problem('Ongeldig mailformulier.', 400);
  if (form.has('operation')) {
    // A check must never claim a delivery, even if the original send never reached the server.
    if (field('operation') !== 'status' || [...form.keys()].length !== 2) return problem('Ongeldig mailformulier.', 400);
    try {
      const patient = await getPatientReference(user, params.id || '', locals.requestId);
      if (patient?.status !== 'active') return unavailable();
      const { data, error } = await getSupabaseAdmin().from('practice_mail_receipts')
        .select('status,changed_at').eq('kind', 'record').eq('target_id', patient.id)
        .eq('actor_id', user.sub).eq('request_key', requestKey).maybeSingle();
      if (error) throw error;
      return response(data ? statusOf(data) : { status: 'missing' });
    } catch {
      return problem('We konden de status niet ophalen. Controleer de status later opnieuw.', 503);
    }
  }
  const sender = practiceSender(user);
  if (!sender) return problem('Je kunt momenteel geen dossiermail versturen. Controleer je afzendergegevens.', 403);
  const expectedEmail = field('expectedEmail');
  if (!expectedEmail) return problem('Open het dossier opnieuw en controleer de ontvanger.', 400);
  const subject = field('subject');
  const body = field('body').replace(/\r\n/g, '\n');
  const messageError = recordMessageError(subject, body);
  if (messageError) return problem(messageError);

  const files = form.getAll('attachments');
  if (files.some(file => typeof file === 'string')) return problem('Kies geldige bestanden om mee te sturen.');
  const filesError = recordFilesError(files as File[]);
  if (filesError) return problem(filesError);
  const attachments: WebsiteMailAttachment[] = [];
  for (const file of files as File[]) {
    const contentType = attachmentType(file)!;
    const content = Buffer.from(await file.arrayBuffer());
    if (!validAttachmentBytes(contentType, content)) {
      return problem(`Het bestand ‘${file.name}’ komt niet overeen met het bestandstype of is beschadigd. Kies een ander bestand.`);
    }
    attachments.push({ filename: file.name, contentType, content });
  }

  try {
    // Re-check the active assignment and address after uploading. Never trust a browser-supplied recipient.
    const patient = await getPatientReference(user, params.id || '', locals.requestId);
    if (patient?.status !== 'active') return unavailable();
    const { data, error } = await getSupabaseAdmin().from('patients').select('email')
      .eq('id', patient.id).eq('status', 'active').maybeSingle();
    if (error) throw error;
    if (!data) return unavailable();
    const to = data.email?.trim();
    if (!to || to !== expectedEmail || !/^[^\s@,;<>:"\\]+@[^\s@,;<>:"\\]+\.[^\s@,;<>:"\\]+$/u.test(to)) {
      return problem('Het e-mailadres is gewijzigd of ongeldig. Controleer het dossier in een nieuw tabblad. Je bericht blijft hier staan.', 409);
    }
    const mail = renderMessage(subject.trim(), {
      title: subject.trim(), preheader: 'Je hebt een bericht van MyGrowise.',
      paragraphs: [body.trim()], signature: sender.signature,
    });
    const receipt = await deliverPracticeMail({
      kind: 'record', targetId: patient.id, requestKey, user, to,
      subject: mail.subject, text: mail.text, html: mail.html, attachments,
    });
    return response(receipt);
  } catch {
    return problem('We konden de verzending niet bevestigen. Je bericht en bijlagen blijven hier staan.', 503);
  }
};
