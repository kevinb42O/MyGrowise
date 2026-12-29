// Clinical text stays in the open form; never persist it in browser storage.
document.querySelectorAll<HTMLFormElement>('form[data-note-form]').forEach(form => {
  const status = form.querySelector<HTMLElement>('[data-note-status]');
  let saving = false;
  const draft = form.querySelector<HTMLButtonElement>('button[value="draft"]');
  draft?.setAttribute('aria-keyshortcuts', 'Meta+S Control+S');
  draft?.setAttribute('title', 'Concept opslaan (⌘S of Ctrl+S)');
  form.addEventListener('keydown', event => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    if (!event.repeat && !event.isComposing && !saving && draft && !draft.disabled) form.requestSubmit(draft);
  });
  form.addEventListener('input', () => {
    if (status && !saving) status.textContent = 'Niet opgeslagen. Bewaar je wijzigingen als concept.';
  });
  form.addEventListener('submit', async event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (saving) return;
    const button = (event as SubmitEvent).submitter as HTMLButtonElement | null;
    const workspace = form.closest('[data-record-workspace]');
    const mail = workspace?.querySelector<HTMLFormElement>('[data-record-mail] form');
    const openMail = workspace?.querySelector<HTMLButtonElement>('[data-open-mail]');
    const final = button?.value === 'final';
    const prompt = final
      ? 'Dit verslag definitief opslaan? Daarna kun je de tekst alleen met een afzonderlijke aanvulling corrigeren.'
      : 'Dit verslag als concept opslaan?';
    const warning = mail?.dataset.mailDraft === 'uncertain'
      ? 'De mail kan al verstuurd zijn. Bij het opslaan verdwijnen de tekst en bijlagen uit dit venster. Annuleer om eerst de verzending te controleren.'
      : mail?.dataset.mailDraft
        ? 'Je hebt nog een mail klaarstaan. Bij het opslaan worden de tekst en bijlagen van die mail gewist. Annuleer om eerst je mail af te werken.'
        : '';
    if ((final || warning) && !window.confirm([prompt, warning].filter(Boolean).join('\n\n'))) return;
    const body = new FormData(form);
    if (button?.name) body.set(button.name, button.value);
    saving = true;
    status?.setAttribute('role', 'status');
    form.dispatchEvent(new Event('note-saving'));
    const controls = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement>('input, textarea, select, button')].filter(item=>!item.disabled);
    // No new mail draft can be started between confirming the save and leaving the page.
    if (openMail && !openMail.disabled) controls.push(openMail);
    controls.forEach(item => item.disabled = true);
    form.setAttribute('aria-busy', 'true');
    if (status) status.textContent = 'Verslag opslaan…';
    try {
      const response = await fetch(form.action, {method: 'POST', body, headers: {Accept: 'application/json'}, credentials: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(30000)});
      const result = await response.json();
      if (!response.ok || !result.location) throw new Error(result.error || 'Opslaan is niet bevestigd. Je tekst blijft hier staan. Controleer je verbinding en of je nog bent aangemeld.');
      form.dispatchEvent(new Event('form-saved'));
      // Only release the navigation guard after a successful save. On error both drafts remain editable.
      mail?.dispatchEvent(new Event('form-saved'));
      window.location.replace(result.location);
    } catch (cause) {
      if (status) {
        status.textContent = cause instanceof Error && !['TypeError','SyntaxError','TimeoutError','AbortError'].includes(cause.name) ? cause.message : 'Je tekst staat hier nog. We weten niet zeker of het verslag is opgeslagen. Kijk dat eerst na in een tweede tabblad voor je opnieuw probeert.';
        status.setAttribute('role', 'alert');
      }
      saving = false;
      controls.forEach(item => item.disabled = false);
      form.removeAttribute('aria-busy');
      form.dispatchEvent(new Event('note-save-failed'));
    }
  });
});
