import { render } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PanelHarness from './PanelHarness.svelte';

// jsdom has no ResizeObserver, which Panel's measured height needs
beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => vi.unstubAllGlobals());

it('gives the element that scrolls its content as scroller', () => {
  const onscroller = vi.fn();
  const { getByText, getByRole } = render(PanelHarness, { onscroller });
  const el = onscroller.mock.lastCall?.[0] as HTMLElement;
  expect(el).toBe(getByText('Inside').parentElement);
  expect(el.parentElement).toBe(getByRole('region', { name: 'Contents' }));
});
