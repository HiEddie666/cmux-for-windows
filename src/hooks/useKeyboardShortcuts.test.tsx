import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

function ShortcutHarness({ onShortcut }: { onShortcut: () => void }) {
  useKeyboardShortcuts({ 'Ctrl+]': onShortcut });
  return null;
}

describe('useKeyboardShortcuts', () => {
  it('dispatches shortcuts from xterm helper textareas', () => {
    const onShortcut = vi.fn();
    render(<ShortcutHarness onShortcut={onShortcut} />);

    const target = document.createElement('textarea');
    target.className = 'xterm-helper-textarea';
    document.body.appendChild(target);

    target.dispatchEvent(new KeyboardEvent('keydown', { key: ']', ctrlKey: true, bubbles: true }));

    expect(onShortcut).toHaveBeenCalledTimes(1);
  });

  it('ignores shortcuts from regular form fields', () => {
    const onShortcut = vi.fn();
    render(<ShortcutHarness onShortcut={onShortcut} />);

    const target = document.createElement('textarea');
    document.body.appendChild(target);

    target.dispatchEvent(new KeyboardEvent('keydown', { key: ']', ctrlKey: true, bubbles: true }));

    expect(onShortcut).not.toHaveBeenCalled();
  });
});
