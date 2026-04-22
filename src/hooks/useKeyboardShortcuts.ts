import { useEffect, useEffectEvent } from 'react';

type ShortcutBindings = Record<string, () => void>;

const normalizeKey = (key: string) => {
  if (key.length === 1) {
    return key.toLowerCase();
  }

  return key;
};

const isXtermHelperTextarea = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement && target.classList.contains('xterm-helper-textarea');

const isEditableTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  !isXtermHelperTextarea(target) &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

const toShortcutKey = (event: KeyboardEvent) => {
  const ctrl = event.ctrlKey || event.metaKey ? 'Ctrl+' : '';
  const shift = event.shiftKey ? 'Shift+' : '';

  return `${ctrl}${shift}${normalizeKey(event.key)}`;
};

export function useKeyboardShortcuts(bindings: ShortcutBindings, enabled = true) {
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!enabled) {
      return;
    }

    if (event.defaultPrevented || isEditableTarget(event.target)) {
      return;
    }

    const handler = bindings[toShortcutKey(event)];
    if (!handler) {
      return;
    }

    event.preventDefault();
    handler();
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      handleKeyDown(event);
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled]);
}
