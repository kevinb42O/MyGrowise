import {useEffect, useRef, useState} from 'react';
import {mailApi, MailValidationError, type Compose, type SendResult} from '../../lib/mailbox/types';
import {messageError} from './ComposerContent';
import {imageCids} from '../../lib/mailbox/inlineImages';
import type {ImageActions} from './ComposerImages';

type Fields = {
  to:string; subject:string; html:string; text:string; contactId?:string; files:File[]; images:ImageActions;
};
type Save = {revision:number; data:FormData};
const notConfirmed = 'Bewaren is niet bevestigd. Kies ‘Concept bewaren’ om het opnieuw te controleren.';
const olderCopy = 'Er staat mogelijk nog een oudere versie in Concepten.';

// Every IMAP replacement has a new UID. A manual save, close or send waits for
// the current write, then uses that UID even if the user typed during the write.
export default function useAutoDraft(initial:Compose, fields:Fields, paused:boolean) {
  const {to,subject,html,text,files,contactId} = fields;
  // A reopened IMAP draft still has an addressee even though its template
  // state is gone. A shared address may have more than one matching dossier.
  const [recipient,setRecipient] = useState(() => {
    const address = initial.mode === 'draft' ? initial.message?.to[0]?.trim().toLowerCase() : undefined;
    if (!address) return;
    return {address, contactId: initial.contact?.email.toLowerCase() === address ? initial.contact.id : undefined};
  });
  const recipientChanged = !!recipient && (recipient.address !== to.trim().toLowerCase() || recipient.contactId !== contactId);
  const [revision,setRevision] = useState(0);
  const [saving,setSaving] = useState(false);
  const [failure,setFailure] = useState('');
  const edited = useRef(0);
  const [saved,setSaved] = useState({
    id:initial.mode === 'draft' ? initial.message?.id : undefined,
    revision:0, notice:'Concept bewaard.', warning:'',
  });
  const latest = useRef(saved);
  const writing = useRef<Promise<void> | null>(null);
  const retry = useRef<Save | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dirty = saved.revision !== revision;
  const invalid = messageError(to.trim(),subject.trim(),html,text,true,files.length > 0);

  function changed() {
    window.clearTimeout(timer.current);
    setRevision(++edited.current);
    if (!retry.current) setFailure('');
  }

  function form(action:'send'|'draft', confirmedTo?:string) {
    const data = new FormData();
    data.set('action',action);
    data.set('requestKey',crypto.randomUUID());
    data.set('to',to.trim());
    if (confirmedTo !== undefined) data.set('confirmedTo',confirmedTo);
    data.set('subject',subject.trim());
    data.set('html',html);
    if (contactId) data.set('contactId',contactId);
    const id = latest.current.id;
    if (id) data.set('draftId',id);
    // Each saved copy already carries the original In-Reply-To header.
    if (initial.message && (initial.mode === 'reply' || (initial.mode === 'draft' && initial.message.inReplyTo))) {
      data.set('replyId',id || initial.message.id);
    }
    for (const file of files) data.append('files',file);
    for (const image of fields.images.selected(imageCids(html))) data.append('images',image);
    return data;
  }

  function write(save:Save) {
    // Bind before the IMAP write resolves. A new recipient entered while the
    // write is in flight must not be silently saved on the next timer tick.
    const address = String(save.data.get('to') || '').toLowerCase();
    if (address) setRecipient(current => current || {address,contactId:String(save.data.get('contactId') || '') || undefined});
    setSaving(true);
    setFailure('');
    const task = mailApi<SendResult>(save.data).then(result => {
      if (result.status !== 'draft' || !result.draftId) throw new Error(notConfirmed);
      const warning = result.previousDraftKept ? olderCopy : latest.current.warning;
      latest.current = {id:result.draftId,revision:save.revision,warning,
        notice:warning ? 'Concept bewaard. '+warning : result.notice || 'Concept bewaard.'};
      retry.current = null;
      setSaved(latest.current);
    }).catch(reason => {
      // Only a rejection before dispatch is safe to retry with a new key.
      // Keep ambiguous writes in memory and replay the identical request manually.
      const repeated = !!retry.current;
      if (!(reason instanceof MailValidationError)) retry.current = save;
      const message = reason instanceof MailValidationError ? reason.message : repeated
        ? 'Bewaren blijft onzeker. Kopieer je laatste wijzigingen en controleer de map Concepten in een ander venster.'
        : notConfirmed;
      if (retry.current || edited.current === save.revision) setFailure(message);
      throw new MailValidationError(message);
    }).finally(() => {
      writing.current = null;
      setSaving(false);
    });
    writing.current = task;
    return task;
  }

  useEffect(() => {
    if (!dirty || paused || recipientChanged || saving || invalid || failure) return;
    timer.current = window.setTimeout(() => {
      if (!writing.current && !retry.current && latest.current.revision !== revision) {
        void write({revision,data:form('draft')}).catch(() => { /* shown in the composer */ });
      }
    },2500);
    return () => window.clearTimeout(timer.current);
  },[revision,dirty,paused,recipientChanged,saving,invalid,failure,to,subject,html,text,files,contactId]);

  async function finish(draft:boolean,confirmedTo?:string):Promise<SendResult> {
    window.clearTimeout(timer.current);
    if (writing.current) await writing.current;
    if (retry.current) {
      if (!draft) throw new MailValidationError(notConfirmed);
      await write(retry.current);
    }
    if (!draft) {
      const result = await mailApi<SendResult>(form('send',confirmedTo));
      if (result.status === 'sent' && latest.current.warning && !result.previousDraftKept) result.notice += ' '+olderCopy;
      return result;
    }
    if (!latest.current.id || latest.current.revision !== revision) {
      await write({revision,data:form('draft',confirmedTo)});
    }
    return {status:'draft', draftId:latest.current.id, notice:latest.current.notice};
  }

  return {changed,finish,dirty,recipientChanged,saving,failure,invalid,needsConfirmation:!!retry.current,saved:saved.revision,notice:saved.notice,warning:saved.warning};
}
