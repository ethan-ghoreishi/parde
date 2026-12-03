/** App-wide UI state: toasts and the add dialog. */
export const ui = $state({
  toast: null as null | { text: string; tone: 'ok' | 'error'; action?: { label: string; run: () => void } },
  searchOpen: false,
  searchQuery: '',
  /** The collection cannot be read (storage closed or blocked): say so rather than show an empty page */
  storageError: '',
});

/** The time pages compute "today" and "out yet" from; App moves it on (and on return to the app). */
export const clock = $state({ now: Date.now() });

let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(text: string, tone: 'ok' | 'error' = 'ok', action?: { label: string; run: () => void }) {
  ui.toast = { text, tone, action };
  clearTimeout(timer);
  timer = setTimeout(() => (ui.toast = null), action ? 10000 : 4000);
}

/** An Undo in a toast: says so if it could not. */
export const undoable = (text: string, undo: () => Promise<void | string>) =>
  toast(text, 'ok', { label: 'Undo', run: () => undo().then((message) => toast(message || 'Undone'), (e) => toast(`Not undone: ${errorText(e)}`, 'error')) });

export function errorText(e: unknown) {
  const err = e as { name?: string; inner?: { name?: string }; message?: string } | undefined;
  if (err?.name === 'QuotaExceededError' || err?.inner?.name === 'QuotaExceededError') return 'This device has no space left for Parde. Free some space, then try again.';
  return e instanceof Error ? e.message : 'Something went wrong.';
}

export async function copy(text: string, done = 'Copied', onFailure?: () => void) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    // Older or locked-down browsers: the old way. Failing that, show it, so it can be selected by hand.
    const area = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    area.style.cssText = 'position: fixed; top: 0; opacity: 0';
    const focus = document.activeElement as HTMLElement | null;
    (document.querySelector('dialog[open]') ?? document.body).append(area);
    area.select();
    const ok = (() => { try { return document.execCommand('copy'); } catch { return false; } })();
    area.remove();
    focus?.focus({ preventScroll: true });
    if (ok) toast(done);
    else {
      if (onFailure) onFailure();
      else toast(`Could not copy. Select it and copy it yourself: ${text}`, 'error');
    }
  }
}
