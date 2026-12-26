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
});
