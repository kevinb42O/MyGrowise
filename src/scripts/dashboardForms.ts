const dirty = new Set<HTMLFormElement>();
const pending = new Map<HTMLFormElement, () => void>();
document.querySelectorAll<HTMLFormElement>('form[data-unsaved-form]').forEach((form) => {
  const mark = () => dirty.add(form);
  if (form.dataset.unsavedPending === 'true') mark();
  form.addEventListener('input', mark);
  form.addEventListener('change', mark);
  form.addEventListener('form-saved', () => dirty.delete(form));
});
window.addEventListener('beforeunload', (event) => {
  if (dirty.size) {
    event.preventDefault();
    event.returnValue = '';
  }
});

// Stop the second event before any inline confirmation or form handlers run.
window.addEventListener(
  'submit',
  (event) => {
    if (event.target instanceof HTMLFormElement && pending.has(event.target)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);

// Enhanced forms that prevent navigation manage their own pending state.
window.addEventListener('submit', (event) => {
  if (!(event.target instanceof HTMLFormElement) || event.defaultPrevented) return;
  const form = event.target;
  const button = event.submitter;
  const method = button?.getAttribute('formmethod') || form.getAttribute('method') || 'get';
  const target = button?.getAttribute('formtarget') || form.getAttribute('target');
  if (method.toLowerCase() !== 'post' || (target && target !== '_self')) return;
  const wasDirty = !form.hasAttribute('data-note-form') && dirty.delete(form);
  const previous = form.getAttribute('aria-busy');
  form.setAttribute('aria-busy', 'true');
  const disabled: HTMLButtonElement[] = [];
  const label = button?.querySelector<HTMLElement>('[data-client-submit-label]');
  const idleText = label?.textContent;
  if (label) label.textContent = 'Opslaan…';
  // A named submitter must be included in the native form data.
  const defer = window.setTimeout(() => {
    if (event.defaultPrevented) {
      release();
      return;
    }
    for (const control of form.elements) {
      if (control instanceof HTMLButtonElement && control.type === 'submit' && !control.disabled) {
        control.disabled = true;
        disabled.push(control);
      }
    }
  }, 0);
  // A cancelled navigation can leave the document open without a pageshow.
  const timeout = window.setTimeout(release, 30000);
  function release() {
    window.clearTimeout(defer);
    window.clearTimeout(timeout);
    pending.delete(form);
    if (label) label.textContent = idleText ?? '';
    if (previous === null) form.removeAttribute('aria-busy');
    else form.setAttribute('aria-busy', previous);
    disabled.forEach((control) => {
      control.disabled = false;
    });
    if (wasDirty) dirty.add(form);
  }
  pending.set(form, release);
});
window.addEventListener('pageshow', () => pending.forEach((release) => release()));
