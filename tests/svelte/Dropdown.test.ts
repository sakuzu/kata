import { render } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { describe, expect, it, vi } from 'vitest';
import Dropdown from '../../src/svelte/components/Dropdown.svelte';

const html = (markup: string) => createRawSnippet(() => ({ render: () => markup }));

describe('Dropdown', () => {
  it('does not report again when what onOpenChange read changes', async () => {
    const read = new SvelteSet<number>();
    const onOpenChange = vi.fn(() => void read.has(1));
    render(Dropdown, {
      trigger: html('<button>Open</button>'),
      panel: html('<p>Body</p>'),
      onOpenChange,
    });
    await tick();
    expect(onOpenChange).toHaveBeenCalledOnce();
    read.add(1);
    await tick();
    expect(onOpenChange).toHaveBeenCalledOnce();
  });

  it('calls a listener that replaced another from the next change on', async () => {
    const [first, second] = [vi.fn(), vi.fn()];
    const props = { trigger: html('<button>Open</button>'), panel: html('<p>Body</p>') };
    const { rerender } = render(Dropdown, { ...props, openInitially: true, onOpenChange: first });
    await tick();
    expect(first.mock.calls).toEqual([[true]]);
    await rerender({ onOpenChange: second });
    expect(second).not.toHaveBeenCalled();
    await rerender({ disabled: true });
    expect(second.mock.calls).toEqual([[false]]);
    expect(first).toHaveBeenCalledOnce();
  });
});
