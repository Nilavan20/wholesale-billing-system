/**
 * Stops people typing or pasting negative numbers (or "+", "e") into money / quantity boxes.
 * Applies to every <input type="number"> whose minimum is 0 or higher (or has no minimum),
 * and to numeric-keypad text boxes (inputMode="numeric" / "decimal").
 * To allow negatives in a special box, add the attribute data-allow-negative.
 */
const BLOCKED_CHARS = /[-+eE\u2212]/; // hyphen-minus, plus, e/E, unicode minus

function isGuarded(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.hasAttribute('data-allow-negative')) return false;
  if (el.type === 'number') {
    return el.min === '' || Number(el.min) >= 0;
  }
  const mode = el.inputMode;
  return el.type === 'text' && (mode === 'numeric' || mode === 'decimal');
}

export function installNumberGuard(): void {
  // Desktop keyboards
  document.addEventListener(
    'keydown',
    (e) => {
      if (!isGuarded(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length === 1 && BLOCKED_CHARS.test(e.key)) e.preventDefault();
    },
    true,
  );

  // Phone / on-screen keyboards, drag & drop
  document.addEventListener(
    'beforeinput',
    (e) => {
      if (!isGuarded(e.target)) return;
      const ev = e as InputEvent;
      if (ev.data && BLOCKED_CHARS.test(ev.data)) ev.preventDefault();
      const dropped = ev.dataTransfer?.getData('text');
      if (dropped && BLOCKED_CHARS.test(dropped)) ev.preventDefault();
    },
    true,
  );

  // Copy & paste
  document.addEventListener(
    'paste',
    (e) => {
      if (!isGuarded(e.target)) return;
      const text = e.clipboardData?.getData('text') ?? '';
      if (BLOCKED_CHARS.test(text)) e.preventDefault();
    },
    true,
  );
}
