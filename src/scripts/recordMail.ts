import { maxMailFiles, recordFilesError, recordMailStatus, recordMessageError, type RecordMailReceipt } from '../lib/recordMail';

const fileSize = (size: number) => size >= 1_000_000
  ? `${(size / 1_000_000).toLocaleString('nl-BE', { maximumFractionDigits: 2 })} MB`
  : `${Math.ceil(size / 1000)} kB`;

// Preserve the draft only in this page, including when a practitioner switches back to their notes.
document.querySelectorAll<HTMLDivElement>('[data-record-mail]').forEach(root => {
  const dialog = root.querySelector('dialog');
  if (!dialog) return;
  const form = dialog.querySelector('form')!;
  const find = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const open = find<HTMLButtonElement>('[data-open-mail]');
  const heading = find('h2');
  const error = find('[data-mail-error]');
  const progress = find('[data-mail-progress]');
  const receipt = find('[data-mail-receipt]');
  const write = find('[data-mail-write]');
  const preview = find('[data-mail-preview]');
  const subject = find<HTMLInputElement>('input[name=subject]');
  const body = find<HTMLTextAreaElement>('textarea');
  const upload = find<HTMLInputElement>('input[type=file]');
  const attach = find<HTMLButtonElement>('[data-attach]');
  const list = find('ul');
  const total = find('[data-total]');
  const discard = find<HTMLButtonElement>('[data-discard]');
  const edit = find<HTMLButtonElement>('[data-edit]');
  const review = find<HTMLButtonElement>('[data-review]');
  const send = find<HTMLButtonElement>('[data-send]');
  let files: File[] = [];
  let requestKey = '';
  let busy = false;
  let uncertain = false;

  function showError(text: string) {
    error.textContent = text;
    if (text) error.focus();
  }

  function refreshDraft() {
    const dirty = Boolean(subject.value || body.value || files.length);
    if (dirty) form.dataset.mailDraft = uncertain ? 'uncertain' : 'draft';
    else delete form.dataset.mailDraft;
    discard.hidden = !dirty || (!preview.hidden && !uncertain);
    if (!dirty) form.dispatchEvent(new Event('form-saved'));
  }

  function renderFiles() {
    const reviewing = !preview.hidden;
    find('.record-mail__picker').hidden = reviewing || files.length === maxMailFiles;
    find('.record-mail__files').hidden = reviewing && !files.length;
    total.textContent = files.length
      ? `${files.length} ${files.length === 1 ? 'bijlage' : 'bijlagen'} · ${fileSize(files.reduce((sum, file) => sum + file.size, 0))} van 3 MB`
      : '';
    list.replaceChildren();
    files.forEach((file, i) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = file.name;
      const size = document.createElement('small');
      size.textContent = fileSize(file.size);
      row.append(name, size);
      if (!reviewing) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'Verwijderen';
        remove.setAttribute('aria-label', `${file.name} verwijderen`);
        remove.addEventListener('click', () => {
          files.splice(i, 1);
          renderFiles();
          refreshDraft();
          showError('');
          attach.focus();
        });
        row.append(remove);
      }
      list.append(row);
    });
  }

  function setReview(reviewing: boolean) {
    heading.textContent = reviewing ? 'Controleer je mail' : 'Nieuwe mail';
    write.hidden = review.hidden = reviewing;
    preview.hidden = edit.hidden = send.hidden = !reviewing;
    preview.querySelector('h3')!.textContent = reviewing ? subject.value.trim() : '';
    preview.querySelector('p')!.textContent = reviewing ? body.value.trim() : '';
    renderFiles();
    refreshDraft();
    showError('');
    dialog!.scrollTop = 0;
    find('.record-mail__content').scrollTop = 0;
    heading.focus({preventScroll:true});
  }

  function reset() {
    form.reset();
    files = [];
    requestKey = '';
    uncertain = false;
    send.textContent = 'Mail versturen';
    setReview(false);
    dialog!.close();
    open.focus();
  }

  open.addEventListener('click', () => {
    dialog.showModal();
    if (preview.hidden) subject.focus();
    else heading.focus();
  });
  find('[data-close-mail]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  discard.addEventListener('click', () => {
    const warning = uncertain
      ? 'De mail kan al verstuurd zijn. Wissen haalt de mail niet terug. Wil je de tekst en bijlagen uit dit venster wissen?'
      : 'Wil je deze mail en de gekozen bijlagen wissen?';
    if (window.confirm(warning)) reset();
  });
  edit.addEventListener('click', () => {
    setReview(false);
    subject.focus();
  });
  form.addEventListener('input', () => {
    refreshDraft();
    showError('');
  });
  attach.addEventListener('click', () => upload.click());
  upload.addEventListener('change', () => {
    const next = [...files, ...Array.from(upload.files || [])];
    upload.value = '';
    const reason = recordFilesError(next);
    if (!reason) files = next;
    renderFiles();
    refreshDraft();
    showError(reason);
    if (!reason) {
      total.scrollIntoView({block:'nearest'});
      if (attach.parentElement!.hidden) review.focus();
    }
  });

  // Pressing Enter in a field can only open the preview. Only the explicit button below can send.
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (busy || !preview.hidden) return;
    const message = recordMessageError(subject.value, body.value) || recordFilesError(files);
    if (message) return showError(message);
    setReview(true);
  });

  send.addEventListener('click', async event => {
    if (busy || preview.hidden || event.detail > 1) return;
    const checking = uncertain;
    const data = checking ? new FormData() : new FormData(form);
    requestKey ||= crypto.randomUUID();
    data.set('requestKey', requestKey);
    if (checking) data.set('operation', 'status');
    else for (const file of files) data.append('attachments', file);
    busy = true;
    form.setAttribute('aria-busy', 'true');
    const controls = Array.from(form.querySelectorAll('button'));
    controls.forEach(button => button.disabled = true);
    showError('');
    progress.textContent = checking ? 'We controleren de verzending…' : 'Je mail wordt verstuurd…';
    try {
      const response = await fetch(form.action, {
        method: 'POST', credentials: 'same-origin', headers: {Accept:'application/json'},
        redirect: 'error', body: data, signal: AbortSignal.timeout(45_000),
      });
      const result = await response.json();
      if (!response.ok && result.error) {
        if (response.status >= 500) uncertain = true;
        showError(result.error);
        return;
      }
      if (checking && response.ok && result.status === 'missing') {
        // Keep the original key in case the interrupted request is still in flight.
        uncertain = false;
        showError('We vinden nog geen verzending. Je mail en bijlagen staan hier nog. Je kunt je mail aanpassen of opnieuw versturen.');
        return;
      }
      if (!response.ok || !['sent', 'sending', 'failed', 'unknown'].includes(result.status) || !Number.isFinite(Date.parse(result.at))) {
        throw new Error('unconfirmed');
      }
      const delivery: RecordMailReceipt = result;
      receipt.textContent = recordMailStatus(delivery);
      receipt.dataset.status = delivery.status;
      if (delivery.status === 'sent') {
        reset();
      } else if (delivery.status === 'failed') {
        requestKey = '';
        uncertain = false;
        showError('Verzenden is mislukt. Je mail en bijlagen staan hier nog. Probeer het later opnieuw.');
      } else {
        uncertain = true;
        showError(delivery.status === 'sending'
          ? 'De mail wordt nog verwerkt. Wacht even en controleer daarna de status. Je verstuurt daarmee niets opnieuw.'
          : 'We konden de verzending niet bevestigen. Vraag de ontvanger of de mail is aangekomen. De status controleren verstuurt niets opnieuw.');
      }
    } catch {
      uncertain = true;
      showError('Je verbinding is onderbroken. Je mail en bijlagen staan hier nog. Controleer de status zodra je weer verbinding hebt.');
    } finally {
      busy = false;
      progress.textContent = '';
      controls.forEach(button => button.disabled = false);
      edit.hidden = preview.hidden || uncertain;
      refreshDraft();
      send.textContent = uncertain ? 'Status controleren' : 'Mail versturen';
      form.removeAttribute('aria-busy');
    }
  });
});
