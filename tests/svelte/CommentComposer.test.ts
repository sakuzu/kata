import { render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { describe, expect, it } from 'vitest';
import CommentComposer from '../../src/svelte/components/CommentComposer.svelte';

describe('CommentComposer', () => {
  it('takes the focus with the caret at the end', async () => {
    const { container } = render(CommentComposer, {
      autofocus: true,
      value: 'Hello',
      onpost: () => undefined,
    });
    await tick();
    const field = container.querySelector('textarea') as HTMLTextAreaElement;
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(5);
  });

  it('does not take the focus back when what a focus listener read changes', async () => {
    const read = new SvelteSet<number>();
    const listen = () => void read.has(1);
    document.addEventListener('focusin', listen);
    const other = document.body.appendChild(document.createElement('button'));
    try {
      const { container } = render(CommentComposer, { autofocus: true, onpost: () => undefined });
      await tick();
      expect(document.activeElement).toBe(container.querySelector('textarea'));
      other.focus();
      read.add(1);
      await tick();
      expect(document.activeElement).toBe(other);
    } finally {
      document.removeEventListener('focusin', listen);
      other.remove();
    }
  });
});
