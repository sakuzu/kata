import { fireEvent, render } from '@testing-library/svelte';
import { createRawSnippet, tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import LayerTree, { type TreeNode } from '../../src/svelte/components/LayerTree.svelte';
import type { TreeRowData, TreeSource } from '../../src/svelte/lib/treeRows.js';

// What a LayerTree with a scroller reads from the DOM, which jsdom does not lay out: how tall the
// visible part of the scroller is, the heights of the rows (by id, 28px by default), and what is
// told of a change of size. The rows start at the top of the scroller
const dom = vi.hoisted(() => ({
  height: 0,
  apart: 0,
  heights: new Map<string, number>(),
  watchers: [] as { changed: (els: HTMLElement[]) => void; els: Set<Element> }[],
}));
vi.mock('../../src/svelte/lib/virtualRows.js', async (load) => ({
  ...(await load<typeof import('../../src/svelte/lib/virtualRows.js')>()),
  readView: (scroller: HTMLElement, rows: HTMLElement) => {
    // The scale is read from the two: they have to be the same whenever it is
    if (`${rows.getAttribute('data-height')}px` !== rows.style.height) dom.apart++;
    return { top: scroller.scrollTop, height: dom.height, scale: 1 };
  },
  readHeight: (el: HTMLElement) =>
    dom.heights.get(el.querySelector('[data-node]')?.getAttribute('data-node') ?? '') ?? 28,
  watchSizes: (changed: (els: HTMLElement[]) => void) => {
    const els = new Set<Element>();
    dom.watchers.push({ changed, els });
    return {
      observe: (el: Element) => els.add(el),
      unobserve: (el: Element) => els.delete(el),
      disconnect: () => els.clear(),
    };
  },
}));

const settle = async () => {
  await tick();
  await tick();
  await tick();
};

const leaf = (id: string, name = id): TreeNode => ({
  id,
  kind: 'shape',
  name,
  visible: true,
  locked: false,
});
function sample(): TreeNode[] {
  return [
    {
      id: 'l1',
      kind: 'layer',
      name: 'First',
      visible: true,
      locked: false,
      children: [
        {
          id: 'g1',
          kind: 'group',
          name: 'Group',
          visible: true,
          locked: false,
          children: [leaf('a')],
        },
        leaf('b'),
        leaf('c'),
      ],
    },
    {
      id: 'l2',
      kind: 'layer',
      name: 'Second',
      visible: false,
      locked: true,
      children: [leaf('d')],
    },
  ];
}
const open = ['l1', 'g1', 'l2'];

const row = (container: HTMLElement, id: string) => {
  const el = container.querySelector<HTMLElement>(
    `[role="treeitem"][data-node="${id}"] > [data-role="list-item"]`,
  );
  if (!el) throw new Error(`no row ${id}`);
  return el;
};

// jsdom lays nothing out: each row is 28px high, one under the other from the top, 300px wide; an
// element around rows takes their box
const ROW = 28;
function layOut() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const all = [...document.querySelectorAll('[role="treeitem"]')];
    const mine = this.matches('[role="treeitem"]')
      ? [this]
      : [...this.querySelectorAll('[role="treeitem"]')];
    const at = mine.map((e) => all.indexOf(e)).filter((i) => i >= 0);
    if (at.length === 0) return new DOMRect(0, 0, 0, 0);
    const lo = Math.min(...at);
    const hi = Math.max(...at);
    return new DOMRect(0, lo * ROW, 300, (hi - lo + 1) * ROW);
  });
}
// The y of a share of the row at a position (0 its top, 1 its bottom)
const yOf = (i: number, share: number) => i * ROW + share * ROW;

type Pointer = { type?: 'mouse' | 'touch' | 'pen'; id?: number };
const init = (x: number, y: number, { type = 'mouse', id = 1 }: Pointer = {}) => ({
  pointerId: id,
  pointerType: type,
  isPrimary: true,
  button: 0,
  buttons: 1,
  clientX: x,
  clientY: y,
});
/** Presses on an element of a row at its position, and moves the pointer to x and y */
async function press(el: Element, i: number, x: number, y: number, pointer: Pointer = {}) {
  await fireEvent.pointerDown(el, init(100, yOf(i, 0.5), pointer));
  await fireEvent.pointerMove(window, init(x, y, pointer));
}
const release = (x: number, y: number, pointer: Pointer = {}) =>
  fireEvent.pointerUp(window, init(x, y, pointer));
/** Drags the row at position i to x and y, and lets it go */
async function dragTo(container: HTMLElement, id: string, i: number, x: number, y: number) {
  await press(row(container, id), i, x, y);
  await release(x, y);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('LayerTree', () => {
  it('selects a row, toggles with ⌘ or Ctrl and adds the range with Shift', async () => {
    const onselect = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onselect,
    });
    await fireEvent.click(row(container, 'b'));
    expect(onselect).toHaveBeenLastCalledWith(['b'], {
      range: false,
      toggle: false,
      pressed: 'b',
    });
    await fireEvent.click(row(container, 'l2'), { metaKey: true });
    expect(onselect).toHaveBeenLastCalledWith(['b', 'l2'], {
      range: false,
      toggle: true,
      pressed: 'l2',
    });
    await fireEvent.click(row(container, 'b'), { ctrlKey: true });
    expect(onselect).toHaveBeenLastCalledWith(['l2'], { range: false, toggle: true, pressed: 'b' });
    await fireEvent.click(row(container, 'g1'));
    await fireEvent.click(row(container, 'c'), { shiftKey: true });
    expect(onselect).toHaveBeenLastCalledWith(['g1', 'a', 'b', 'c'], {
      range: true,
      toggle: false,
      pressed: 'c',
    });
    await tick();
    expect(row(container, 'a').parentElement?.getAttribute('aria-selected')).toBe('true');
  });

  it('opens and closes a group, and shows its children only when open', async () => {
    const onexpand = vi.fn();
    const { container, getAllByRole } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      onexpand,
    });
    expect(container.querySelector('[data-node="b"]')).toBeNull();
    await fireEvent.click(getAllByRole('button', { name: 'Expand' })[0]);
    expect(onexpand).toHaveBeenCalledWith('l1', true);
    await tick();
    expect(container.querySelector('[data-node="b"]')).not.toBeNull();
    await fireEvent.click(getAllByRole('button', { name: 'Collapse' })[0]);
    expect(onexpand).toHaveBeenLastCalledWith('l1', false);
    await tick();
    expect(container.querySelector('[data-node="b"]')).toBeNull();
  });

  it('reports the eye and the lock without selecting the row', async () => {
    const onvisible = vi.fn();
    const onlock = vi.fn();
    const onselect = vi.fn();
    const { getAllByRole } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      onvisible,
      onlock,
      onselect,
    });
    // The first layer is shown and open to editing, the second hidden and locked
    await fireEvent.click(getAllByRole('button', { name: 'Hide' })[0]);
    expect(onvisible).toHaveBeenCalledWith('l1', false);
    await fireEvent.click(getAllByRole('button', { name: 'Show' })[0]);
    expect(onvisible).toHaveBeenLastCalledWith('l2', true);
    await fireEvent.click(getAllByRole('button', { name: 'Lock' })[0]);
    expect(onlock).toHaveBeenCalledWith('l1', true);
    await fireEvent.click(getAllByRole('button', { name: 'Unlock' })[0]);
    expect(onlock).toHaveBeenLastCalledWith('l2', false);
    expect(onselect).not.toHaveBeenCalled();
  });

  it('keeps a place only for the kept actions, and follows when an action is kept', async () => {
    // jsdom lays nothing out: a kept action is 30px wide, and a frame runs at once
    const original = Element.prototype.getBoundingClientRect;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return this.hasAttribute('data-keep') ? new DOMRect(0, 0, 30, 30) : original.call(this);
    });
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => {
      f(0);
      return 1;
    });
    try {
      const nodes = sample();
      const { container, rerender } = render(LayerTree, {
        nodes,
        label: 'Layers',
        expanded: open,
        onvisible: () => {},
        onlock: () => {},
      });
      await settle();
      const seat = (id: string) => row(container, id).querySelector<HTMLElement>('.keep-seat');
      // The second layer is hidden and locked: its eye and its lock keep their place
      expect(seat('l2')?.style.width).toBe('60px');
      expect(row(container, 'l2').style.gridTemplateColumns).toBe('auto minmax(0, 1fr) auto');
      // The first one keeps nothing: its actions show over the end of the row on hover
      expect(seat('l1')).toBeNull();
      expect(row(container, 'l1').style.gridTemplateColumns).toBe('auto minmax(0, 1fr)');
      // Hiding the first layer keeps its eye
      await rerender({ nodes: [{ ...nodes[0], visible: false }, nodes[1]] });
      await settle();
      expect(seat('l1')?.style.width).toBe('30px');
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });

  it('renames in place with F2 and with a double click', async () => {
    const onrename = vi.fn();
    const onselect = vi.fn();
    const { container, getByRole, queryByRole } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onrename,
      onselect,
    });
    await fireEvent.keyDown(row(container, 'b'), { key: 'F2' });
    await settle();
    const input = getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    expect(input.value).toBe('b');
    expect(document.activeElement).toBe(input);
    // Space types into the input and does not press the row
    await fireEvent.keyDown(input, { key: ' ' });
    expect(onselect).not.toHaveBeenCalled();
    await fireEvent.input(input, { target: { value: 'Bridge ' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onrename).toHaveBeenCalledWith('b', 'Bridge');
    await settle();
    expect(queryByRole('textbox')).toBeNull();

    await fireEvent.dblClick(row(container, 'c'));
    await settle();
    const again = getByRole('textbox', { name: 'Name' });
    await fireEvent.keyDown(again, { key: 'Escape' });
    await settle();
    expect(queryByRole('textbox')).toBeNull();
    expect(onrename).toHaveBeenCalledOnce();
  });

  it('keeps the box of a name until the press that ends the edit is over', async () => {
    const onrename = vi.fn();
    const { container, getByRole, queryByRole } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onrename,
    });
    await fireEvent.keyDown(row(container, 'b'), { key: 'F2' });
    await settle();
    const input = getByRole('textbox', { name: 'Name' });
    await fireEvent.input(input, { target: { value: 'Bridge' } });
    // A press on another row: the rows do not move before its click
    await fireEvent.mouseDown(row(container, 'c'));
    await fireEvent.blur(input);
    await settle();
    expect(onrename).toHaveBeenCalledExactlyOnceWith('b', 'Bridge');
    expect(queryByRole('textbox')).toBe(input);
    await fireEvent.mouseUp(row(container, 'c'));
    await fireEvent.click(row(container, 'c'));
    await vi.waitFor(() => expect(queryByRole('textbox')).toBeNull());
    expect(onrename).toHaveBeenCalledOnce();
    // It can be changed again
    await fireEvent.keyDown(row(container, 'b'), { key: 'F2' });
    await settle();
    expect(document.activeElement).toBe(getByRole('textbox', { name: 'Name' }));
  });

  it('ends the edit of a name whose row leaves with the press that ends it', async () => {
    const { container, getByRole, queryByRole } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onrename: vi.fn(),
    });
    await fireEvent.keyDown(row(container, 'a'), { key: 'F2' });
    await settle();
    const input = getByRole('textbox', { name: 'Name' });
    // The chevron of its group: the row goes in the click, before the press is over for the box
    const chevron = row(container, 'g1').querySelector('button') as HTMLButtonElement;
    await fireEvent.mouseDown(chevron);
    await fireEvent.blur(input);
    await fireEvent.mouseUp(chevron);
    await fireEvent.click(chevron);
    await settle();
    expect(container.querySelector('[data-id="a"]')).toBeNull();
    // Opened again, it is a row like the others: its name is text, not a box or its button
    await fireEvent.click(chevron);
    await settle();
    expect(queryByRole('textbox')).toBeNull();
    expect(row(container, 'a').querySelector('.rename')).toBeNull();
  });

  it('starts the edit of another name while the box of the first still stands', async () => {
    const { container, getAllByRole } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onrename: vi.fn(),
    });
    await fireEvent.keyDown(row(container, 'a'), { key: 'F2' });
    await settle();
    const [input] = getAllByRole('textbox');
    // The button is still down on the other row when the key comes
    await fireEvent.mouseDown(row(container, 'b'));
    await fireEvent.blur(input);
    await fireEvent.keyDown(row(container, 'b'), { key: 'F2' });
    await settle();
    await fireEvent.mouseUp(row(container, 'b'));
    await new Promise((r) => setTimeout(r, 5));
    await settle();
    const boxes = getAllByRole('textbox');
    expect(boxes).toHaveLength(1);
    expect(row(container, 'b').contains(boxes[0])).toBe(true);
  });

  it('goes without a word while a name is edited', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { container, unmount } = render(LayerTree, {
        nodes: sample(),
        label: 'Layers',
        expanded: open,
        onrename: vi.fn(),
      });
      await fireEvent.keyDown(row(container, 'a'), { key: 'F2' });
      await settle();
      unmount();
      await settle();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });

  it('moves the focus with the arrow keys, Home and End', async () => {
    const { container } = render(LayerTree, { nodes: sample(), label: 'Layers', expanded: open });
    const b = row(container, 'b');
    b.focus();
    await fireEvent.keyDown(b, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row(container, 'c'));
    await fireEvent.keyDown(row(container, 'c'), { key: 'ArrowUp' });
    await fireEvent.keyDown(b, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(row(container, 'a'));
    // Left goes to the parent; right goes into an open group
    await fireEvent.keyDown(row(container, 'a'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(row(container, 'g1'));
    await fireEvent.keyDown(row(container, 'g1'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(row(container, 'a'));
    await fireEvent.keyDown(row(container, 'a'), { key: 'End' });
    expect(document.activeElement).toBe(row(container, 'd'));
    await fireEvent.keyDown(row(container, 'd'), { key: 'Home' });
    expect(document.activeElement).toBe(row(container, 'l1'));
  });

  it('reports a drop as the new parent, the index and the row next to it', async () => {
    layOut();
    const onmove = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove,
    });
    // The rows: l1 0, g1 1, a 2, b 3, c 4, l2 5, d 6. c onto the top of a: the front of g1
    await dragTo(container, 'c', 4, 200, yOf(2, 0.1));
    expect(onmove).toHaveBeenLastCalledWith({
      id: 'c',
      parentId: 'g1',
      index: 0,
      ref: 'a',
      side: 'above',
    });
    // A layer to the top
    await dragTo(container, 'l2', 5, 200, yOf(0, 0.1));
    expect(onmove).toHaveBeenLastCalledWith({
      id: 'l2',
      parentId: null,
      index: 0,
      ref: 'l1',
      side: 'above',
    });
    // b under c, in the same layer: its index leaves b itself out
    await dragTo(container, 'b', 3, 200, yOf(4, 0.9));
    expect(onmove).toHaveBeenLastCalledWith({
      id: 'b',
      parentId: 'l1',
      index: 2,
      ref: 'c',
      side: 'below',
    });
    // The same line with the pointer left of the layer's children: after the layer, at the root
    await dragTo(container, 'b', 3, 5, yOf(4, 0.9));
    expect(onmove).toHaveBeenLastCalledWith({
      id: 'b',
      parentId: null,
      index: 1,
      ref: 'l2',
      side: 'above',
    });
    // The middle of a container: into it, at its front
    await dragTo(container, 'b', 3, 200, yOf(5, 0.5));
    expect(onmove).toHaveBeenLastCalledWith({
      id: 'b',
      parentId: 'l2',
      index: 0,
      ref: null,
      side: 'above',
    });
    // Where it was: nothing moves
    onmove.mockClear();
    await dragTo(container, 'b', 3, 200, yOf(3, 0.9));
    expect(onmove).not.toHaveBeenCalled();
  });

  it('keeps a group at its depth unless allowNesting, and never drops a node into itself', async () => {
    layOut();
    const onmove = vi.fn();
    const kept = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove,
    });
    // A group into another layer: the same depth
    await dragTo(kept.container, 'g1', 1, 200, yOf(6, 0.1));
    expect(onmove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'g1', parentId: 'l2' }));
    // A group out to the root: nowhere to land, and no line
    onmove.mockClear();
    await press(row(kept.container, 'g1'), 1, 200, yOf(0, 0.1));
    expect(kept.container.querySelector('[data-role="rule"]')).toBeNull();
    await release(200, yOf(0, 0.1));
    expect(onmove).not.toHaveBeenCalled();
    // A layer on the middle of another layer does not go in: it lands beside it
    await dragTo(kept.container, 'l1', 0, 200, yOf(5, 0.5));
    expect(onmove).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'l1', parentId: null, index: 1, ref: 'l2', side: 'below' }),
    );
    kept.unmount();

    onmove.mockClear();
    const nested = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove,
      allowNesting: true,
      canDrop: (node, parent) => !(node.kind === 'shape' && parent === null),
    });
    await dragTo(nested.container, 'l2', 5, 200, yOf(0, 0.5));
    expect(onmove).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'l2', parentId: 'l1' }));
    // Into itself: l1 on its own group lands nowhere inside itself
    onmove.mockClear();
    await dragTo(nested.container, 'l1', 0, 200, yOf(1, 0.5));
    expect(onmove).not.toHaveBeenCalled();
    // The application's rule: a shape stays out of the root
    await dragTo(nested.container, 'd', 6, 5, yOf(0, 0.1));
    expect(onmove).not.toHaveBeenCalled();
  });

  it('shows the line of a drop and the container it goes into, and a copy of the row', async () => {
    layOut();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove: () => {},
    });
    await press(row(container, 'c'), 4, 200, yOf(2, 0.1));
    const line = container.querySelector<HTMLElement>('[data-role="rule"]');
    expect(line?.style.getPropertyValue('--kata-tree-depth')).toBe('2');
    expect(line?.parentElement?.style.top).toContain(` ${yOf(2, 0)}px,`);
    // The row stays, dimmed; the copy is not a row
    expect(row(container, 'c').parentElement?.hasAttribute('data-dragging')).toBe(true);
    expect(container.querySelectorAll('[data-node="c"]')).toHaveLength(1);
    expect(container.querySelector('[data-drag-copy]')?.textContent).toContain('c');
    await fireEvent.pointerMove(window, init(200, yOf(5, 0.5)));
    expect(container.querySelector('[data-role="rule"]')).toBeNull();
    expect(row(container, 'l2').parentElement?.hasAttribute('data-drop-into')).toBe(true);
    await release(200, yOf(5, 0.5));
    expect(container.querySelector('[data-drag-copy]')).toBeNull();
    expect(container.querySelector('[data-drop-into], [data-dragging]')).toBeNull();
  });

  it('opens a closed container after a moment under the dragged row', async () => {
    layOut();
    vi.useFakeTimers();
    const onexpand = vi.fn();
    const onmove = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: ['l2'],
      onexpand,
      onmove,
    });
    // The rows: l1 0 (closed), l2 1, d 2
    await press(row(container, 'd'), 2, 200, yOf(0, 0.5));
    vi.advanceTimersByTime(500);
    expect(onexpand).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(onexpand).toHaveBeenCalledExactlyOnceWith('l1', true);
    await release(200, yOf(0, 0.5));
    expect(onmove).toHaveBeenCalledWith({
      id: 'd',
      parentId: 'l1',
      index: 0,
      ref: null,
      side: 'above',
    });
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['pointercancel', () => fireEvent.pointerCancel(window, init(200, 10))],
    ['the window losing the focus', () => fireEvent.blur(window)],
  ])('stops a drag with %s, without a drop', async (_name, stop) => {
    layOut();
    const onmove = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove,
    });
    await press(row(container, 'c'), 4, 200, yOf(2, 0.1));
    await stop();
    expect(container.querySelector('[data-drag-copy], [data-role="rule"]')).toBeNull();
    await release(200, yOf(2, 0.1));
    expect(onmove).not.toHaveBeenCalled();
  });

  it('selects nothing with the click after a drag, and selects after a smaller move', async () => {
    layOut();
    const onselect = vi.fn();
    const onmove = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onselect,
      onmove,
    });
    await dragTo(container, 'c', 4, 200, yOf(2, 0.1));
    await fireEvent.click(row(container, 'c'));
    expect(onmove).toHaveBeenCalledOnce();
    expect(onselect).not.toHaveBeenCalled();
    // 10px is not a drag yet: the press stays a click
    await new Promise((r) => setTimeout(r, 0));
    await press(row(container, 'b'), 3, 100, yOf(3, 0.5) + 10);
    await release(100, yOf(3, 0.5) + 10);
    await fireEvent.click(row(container, 'b'));
    expect(onmove).toHaveBeenCalledOnce();
    expect(onselect).toHaveBeenCalledWith(['b'], expect.objectContaining({ pressed: 'b' }));
  });

  it('starts no drag from the eye, the lock or the chevron, which stay pressable', async () => {
    layOut();
    const onmove = vi.fn();
    const onvisible = vi.fn();
    const onlock = vi.fn();
    const onexpand = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove,
      onvisible,
      onlock,
      onexpand,
    });
    for (const name of ['Hide', 'Lock', 'Collapse']) {
      const button = row(container, 'l1').querySelector<HTMLElement>(`[aria-label="${name}"]`);
      if (!button) throw new Error(`no ${name}`);
      await press(button, 0, 200, yOf(5, 0.9));
      await release(200, yOf(5, 0.9));
      expect(container.querySelector('[data-drag-copy]')).toBeNull();
      await fireEvent.click(button);
    }
    expect(onmove).not.toHaveBeenCalled();
    expect(onvisible).toHaveBeenCalledWith('l1', false);
    expect(onlock).toHaveBeenCalledWith('l1', true);
    expect(onexpand).toHaveBeenCalledWith('l1', false);
  });

  it('picks a row up by its grip only with touch, a pen or gripOnly', async () => {
    layOut();
    const onmove = vi.fn();
    const props = { nodes: sample(), label: 'Layers', expanded: open, onmove };
    const { container, rerender } = render(LayerTree, props);
    const grip = (id: string) => row(container, id).querySelector('[data-grip]') as Element;
    // A finger on the row scrolls: no drag
    await press(row(container, 'c'), 4, 100, yOf(2, 0.1), { type: 'touch' });
    await release(100, yOf(2, 0.1), { type: 'touch' });
    expect(onmove).not.toHaveBeenCalled();
    // On the grip, 5px is a drag
    await press(grip('c'), 4, 100, yOf(4, 0.5) + 5, { type: 'touch' });
    expect(container.querySelector('[data-drag-copy]')).not.toBeNull();
    await fireEvent.pointerMove(window, init(200, yOf(2, 0.1), { type: 'touch' }));
    await release(200, yOf(2, 0.1), { type: 'touch' });
    expect(onmove).toHaveBeenCalledOnce();
    await press(grip('b'), 3, 200, yOf(2, 0.1), { type: 'pen' });
    await release(200, yOf(2, 0.1), { type: 'pen' });
    expect(onmove).toHaveBeenCalledTimes(2);
    // gripOnly: the mouse too
    await rerender({ ...props, gripOnly: true });
    await dragTo(container, 'c', 4, 200, yOf(2, 0.1));
    expect(onmove).toHaveBeenCalledTimes(2);
    await press(grip('c'), 4, 200, yOf(2, 0.1));
    await release(200, yOf(2, 0.1));
    expect(onmove).toHaveBeenCalledTimes(3);
  });

  it('forgets a press whose release was lost, and lets the next press drag', async () => {
    layOut();
    const onmove = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove,
    });
    // The menu of the system took the release: the mouse moves with its button up
    await fireEvent.pointerDown(row(container, 'c'), init(100, yOf(4, 0.5)));
    await fireEvent.pointerMove(window, { ...init(200, yOf(2, 0.1)), buttons: 0 });
    expect(container.querySelector('[data-drag-copy]')).toBeNull();
    await release(200, yOf(2, 0.1));
    expect(onmove).not.toHaveBeenCalled();
    // A press that the window lost while it was down is forgotten too
    await fireEvent.pointerDown(row(container, 'c'), init(100, yOf(4, 0.5)));
    await fireEvent.blur(window);
    await fireEvent.pointerMove(window, init(200, yOf(2, 0.1)));
    expect(container.querySelector('[data-drag-copy]')).toBeNull();
    // The next press drags
    await dragTo(container, 'b', 3, 200, yOf(2, 0.1));
    expect(onmove).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'b' }));
  });

  it('selects nothing with the release of a drag stopped by Escape', async () => {
    layOut();
    const onselect = vi.fn();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onselect,
      onmove: () => {},
    });
    await press(row(container, 'c'), 4, 200, yOf(2, 0.1));
    await fireEvent.keyDown(window, { key: 'Escape' });
    // Later, back over the row, the button comes up: that click is not a press of the row
    await new Promise((r) => setTimeout(r, 10));
    await release(100, yOf(4, 0.5));
    await fireEvent.click(row(container, 'c'));
    expect(onselect).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 0));
    await fireEvent.click(row(container, 'c'));
    expect(onselect).toHaveBeenCalledOnce();
  });

  it('counts the place of the dragged row as it is now, after a row before it went', async () => {
    layOut();
    const onmove = vi.fn();
    const props = { nodes: sample(), label: 'Layers', expanded: open, onmove };
    const { container, rerender } = render(LayerTree, props);
    await press(row(container, 'c'), 4, 200, yOf(4, 0.5));
    // Someone removes b: c is now the second of its siblings
    const nodes = sample();
    nodes[0].children?.splice(1, 1);
    await rerender({ ...props, nodes });
    await settle();
    // The rows: l1 0, g1 1, a 2, c 3, l2 4. The top of l2, in l1: right after c, where it is
    await fireEvent.pointerMove(window, init(30, yOf(4, 0.1)));
    await release(30, yOf(4, 0.1));
    expect(onmove).not.toHaveBeenCalled();
    // a, from g1 onto the same line: after c, in l1
    await dragTo(container, 'a', 2, 30, yOf(4, 0.1));
    expect(onmove).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'a', parentId: 'l1', index: 2, ref: 'c', side: 'below' }),
    );
  });

  it('selects no text while a row is pressed, and fixes the copy to the window', async () => {
    layOut();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove: () => {},
    });
    await fireEvent.pointerDown(row(container, 'c'), init(100, yOf(4, 0.5)));
    const select = new Event('selectstart', { bubbles: true, cancelable: true });
    row(container, 'b').dispatchEvent(select);
    expect(select.defaultPrevented).toBe(true);
    // Nor an image or a link of the row dragged by the browser
    const native = new Event('dragstart', { bubbles: true, cancelable: true });
    row(container, 'c').dispatchEvent(native);
    expect(native.defaultPrevented).toBe(true);
    await fireEvent.pointerMove(window, init(200, yOf(2, 0.1)));
    const copy = container.querySelector<HTMLElement>('[data-drag-copy]');
    expect(copy && getComputedStyle(copy).position).toBe('fixed');
    await release(200, yOf(2, 0.1));
    const after = new Event('selectstart', { bubbles: true, cancelable: true });
    row(container, 'b').dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    const free = new Event('dragstart', { bubbles: true, cancelable: true });
    row(container, 'c').dispatchEvent(free);
    expect(free.defaultPrevented).toBe(false);
  });

  it.each(['touch', 'pen'] as const)(
    'keeps the menu of a long press by %s shut on the grip, before and during a drag',
    async (type) => {
      layOut();
      const onmove = vi.fn();
      const { container } = render(LayerTree, {
        nodes: sample(),
        label: 'Layers',
        expanded: open,
        onmove,
      });
      const grip = row(container, 'c').querySelector('[data-grip]') as Element;
      const by = { type };
      const menu = () => {
        const e = new PointerEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          pointerId: 1,
        });
        grip.dispatchEvent(e);
        return e.defaultPrevented;
      };
      await fireEvent.pointerDown(grip, init(100, yOf(4, 0.5), by));
      // Held still: the menu stays shut, and the press goes on
      expect(menu()).toBe(true);
      await fireEvent.pointerMove(window, init(200, yOf(2, 0.4), by));
      expect(container.querySelector('[data-drag-copy]')).not.toBeNull();
      // Held still again, in the drag: it goes on
      expect(menu()).toBe(true);
      await fireEvent.pointerMove(window, init(200, yOf(2, 0.1), by));
      await release(200, yOf(2, 0.1), by);
      expect(onmove).toHaveBeenCalledOnce();
      // The menu of another pointer is left alone
      await fireEvent.pointerDown(grip, init(100, yOf(4, 0.5), by));
      const other = new PointerEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        pointerId: 9,
      });
      grip.dispatchEvent(other);
      expect(other.defaultPrevented).toBe(false);
      await release(100, yOf(4, 0.5), by);
    },
  );

  it('forgets a mouse press when its menu opens', async () => {
    layOut();
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: open,
      onmove: () => {},
    });
    await fireEvent.pointerDown(row(container, 'b'), init(100, yOf(3, 0.5)));
    const menu = new PointerEvent('contextmenu', { bubbles: true, cancelable: true, pointerId: 1 });
    row(container, 'b').dispatchEvent(menu);
    expect(menu.defaultPrevented).toBe(false);
    await fireEvent.pointerMove(window, init(200, yOf(0, 0.1)));
    expect(container.querySelector('[data-drag-copy]')).toBeNull();
  });

  it('lays the rows flat, with their level, their place and the number of their siblings', () => {
    const { container } = render(LayerTree, { nodes: sample(), label: 'Layers', expanded: open });
    expect(container.querySelector('[role="group"]')).toBeNull();
    const items = [...container.querySelectorAll('[role="treeitem"]')];
    expect(items.map((e) => e.getAttribute('data-id'))).toEqual([
      'l1',
      'g1',
      'a',
      'b',
      'c',
      'l2',
      'd',
    ]);
    expect(items.map((e) => e.getAttribute('aria-level'))).toEqual([
      '1',
      '2',
      '3',
      '2',
      '2',
      '1',
      '2',
    ]);
    expect(items.map((e) => e.getAttribute('aria-posinset'))).toEqual([
      '1',
      '1',
      '1',
      '2',
      '3',
      '2',
      '1',
    ]);
    expect(items.map((e) => e.getAttribute('aria-setsize'))).toEqual([
      '2',
      '3',
      '1',
      '3',
      '3',
      '2',
      '1',
    ]);
    // What the core's UI reads from a pressed row
    expect(items[3].hasAttribute('data-sortable-item')).toBe(true);
    expect(items[3].getAttribute('data-kind')).toBe('shape');
  });

  it('opens the add menu in its head and draws a kind through row', async () => {
    const onadd = vi.fn();
    const custom = createRawSnippet((node: () => TreeNode) => ({
      render: () => `<span>${node().kind}: ${node().name}</span>`,
    }));
    const { getByRole, container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      addMenu: [
        { id: 'layer', label: 'Layer' },
        { id: 'group', label: 'Group' },
      ],
      onadd,
      row: custom as never,
    });
    expect(container.textContent).toContain('layer: First');
    await fireEvent.click(getByRole('button', { name: 'Add' }));
    await settle();
    await fireEvent.click(getByRole('menuitem', { name: 'Group' }));
    expect(onadd).toHaveBeenCalledWith('group');
  });

  it('shows no eye or lock on a row with eye or lock false', () => {
    const nodes = [
      { ...leaf('a'), eye: false },
      { ...leaf('b'), lock: false },
    ];
    const { container } = render(LayerTree, {
      nodes,
      label: 'Layers',
      onvisible: () => {},
      onlock: () => {},
    });
    const names = (id: string) =>
      [...row(container, id).querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
    expect(names('a')).toEqual(['Lock']);
    expect(names('b')).toEqual(['Hide']);
  });

  it('does not pick up a row with draggable false, and shows no grip on it', async () => {
    layOut();
    const onmove = vi.fn();
    const { container } = render(LayerTree, {
      nodes: [{ ...leaf('a'), draggable: false }, leaf('b')],
      label: 'Layers',
      gripOnly: true,
      onmove,
    });
    expect(row(container, 'a').querySelector('[data-grip]')).toBeNull();
    expect(row(container, 'b').querySelector('[data-grip]')).not.toBeNull();
    // A press on it never starts a drag
    await press(row(container, 'a'), 0, 200, yOf(1, 0.9), { type: 'touch' });
    await release(200, yOf(1, 0.9));
    await fireEvent.pointerDown(row(container, 'a'), init(100, yOf(0, 0.5)));
    await fireEvent.pointerMove(window, init(200, yOf(1, 0.9)));
    await release(200, yOf(1, 0.9));
    expect(onmove).not.toHaveBeenCalled();
  });

  it('does not select a row with selectable false, but moves the focus through it', async () => {
    const onselect = vi.fn();
    const { container } = render(LayerTree, {
      nodes: [leaf('a'), { ...leaf('b'), selectable: false }, leaf('c')],
      label: 'Layers',
      onselect,
    });
    await fireEvent.click(row(container, 'b'));
    expect(onselect).not.toHaveBeenCalled();
    expect(row(container, 'b').parentElement?.hasAttribute('aria-selected')).toBe(false);
    expect(row(container, 'a').parentElement?.getAttribute('aria-selected')).toBe('false');
    // A range does not take it either
    await fireEvent.click(row(container, 'a'));
    await fireEvent.click(row(container, 'c'), { shiftKey: true });
    expect(onselect).toHaveBeenLastCalledWith(['a', 'c'], {
      range: true,
      toggle: false,
      pressed: 'c',
    });
    row(container, 'a').focus();
    await fireEvent.keyDown(row(container, 'a'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(row(container, 'b'));
  });

  it('tells onpress of a pressed row with selectable false, and only of it', async () => {
    const onselect = vi.fn();
    const onpress = vi.fn();
    const { container } = render(LayerTree, {
      nodes: [leaf('a'), { ...leaf('b'), selectable: false }],
      label: 'Layers',
      onselect,
      onpress,
    });
    await fireEvent.click(row(container, 'b'));
    expect(onpress).toHaveBeenCalledExactlyOnceWith('b');
    expect(onselect).not.toHaveBeenCalled();
    await fireEvent.keyDown(row(container, 'b'), { key: 'Enter' });
    expect(onpress).toHaveBeenCalledTimes(2);
    await fireEvent.click(row(container, 'a'));
    expect(onpress).toHaveBeenCalledTimes(2);
    expect(onselect).toHaveBeenCalledOnce();
  });

  it('disables the eye of a row with eyeDisabled and shows the reason in its tooltip', async () => {
    const { container } = render(LayerTree, {
      nodes: [{ ...leaf('a'), eyeDisabled: 'The layer is hidden' }],
      label: 'Layers',
      onvisible: () => {},
    });
    const eye = row(container, 'a').querySelector<HTMLButtonElement>('button[aria-label="Hide"]');
    expect(eye?.disabled).toBe(true);
    vi.useFakeTimers();
    try {
      await fireEvent.pointerEnter(eye?.parentElement as HTMLElement);
      vi.advanceTimersByTime(2000);
      await tick();
    } finally {
      vi.useRealTimers();
    }
    expect(document.body.textContent).toContain('The layer is hidden');
  });

  it('marks the current row with aria-current and a strong name', () => {
    const { container } = render(LayerTree, {
      nodes: [{ ...leaf('a', 'Sketch'), current: true }, leaf('b', 'Notes')],
      label: 'Layers',
    });
    expect(row(container, 'a').parentElement?.getAttribute('aria-current')).toBe('true');
    expect(row(container, 'b').parentElement?.hasAttribute('aria-current')).toBe(false);
    expect(row(container, 'a').querySelector('[data-role="label"]')?.textContent).toBe('Sketch');
    expect(row(container, 'b').querySelector('[data-role="label"]')).toBeNull();
  });

  it('puts the actions after the eye and the lock with actionsAfter', () => {
    const more = createRawSnippet(() => ({
      render: () => '<button type="button" aria-label="More">⋯</button>',
    }));
    const names = (after: boolean) => {
      const { container, unmount } = render(LayerTree, {
        nodes: [leaf('a')],
        label: 'Layers',
        onvisible: () => {},
        onlock: () => {},
        actions: more as never,
        actionsAfter: after,
      });
      const out = [...row(container, 'a').querySelectorAll('button')].map((b) =>
        b.getAttribute('aria-label'),
      );
      unmount();
      return out;
    };
    expect(names(false)).toEqual(['More', 'Hide', 'Lock']);
    expect(names(true)).toEqual(['Hide', 'Lock', 'More']);
  });

  it('draws subrows after a row and before its children, outside the rows', async () => {
    const onselect = vi.fn();
    const subrows = createRawSnippet((node: () => TreeNode) => ({
      render: () => `<p class="sub">Under ${node().name}</p>`,
    }));
    const { container } = render(LayerTree, {
      nodes: sample(),
      label: 'Layers',
      expanded: ['l1'],
      onselect,
      onmove: () => {},
      subrows: subrows as never,
    });
    const item = container.querySelector('[data-sortable-item][data-id="l1"]')
      ?.parentElement as HTMLElement;
    const parts = [...item.children];
    expect(parts[0].getAttribute('role')).toBe('treeitem');
    expect(parts[1].textContent?.trim()).toBe('Under First');
    // The children come after, as rows of their own, one level down
    expect(parts).toHaveLength(2);
    const next = item.nextElementSibling?.querySelector('[role="treeitem"]');
    expect(next?.getAttribute('data-id')).toBe('g1');
    expect(next?.getAttribute('aria-level')).toBe('2');
    // Not a row: no treeitem, no grip, and a press selects nothing
    expect(parts[1].querySelector('[role="treeitem"], [data-grip]')).toBeNull();
    await fireEvent.click(parts[1].querySelector('.sub') as HTMLElement);
    expect(onselect).not.toHaveBeenCalled();
  });

  it('does not read the children of a closed group', () => {
    let reads = 0;
    // A child that counts the reads of its fields
    const watched = (id: string) =>
      new Proxy(leaf(id), {
        get(target, key, receiver) {
          reads++;
          return Reflect.get(target, key, receiver);
        },
      });
    const nodes: TreeNode[] = [
      {
        id: 'g',
        kind: 'group',
        name: 'Closed',
        visible: true,
        locked: false,
        children: [watched('x'), watched('y')],
      },
    ];
    const { container } = render(LayerTree, { nodes, label: 'Layers', onmove: () => {} });
    row(container, 'g').focus();
    fireEvent.keyDown(row(container, 'g'), { key: 'ArrowDown' });
    fireEvent.click(row(container, 'g'));
    expect(reads).toBe(0);
  });
});

describe('LayerTree with a source', () => {
  // An open layer of n shapes: the row 0 is the layer, r1 the first shape
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `r${i + 1}`);
  interface Options {
    selected?: string[];
    /** The rows that are there now, when fewer than count */
    there?: number;
    row?: (id: string) => Partial<TreeRowData>;
  }
  function sourceOf(items: string[], { selected = [], there, row }: Options = {}): TreeSource {
    const count = items.length + 1;
    const places = new Map(items.map((id, i) => [id, i + 1]));
    const make = (i: number): TreeRowData => {
      const id = i === 0 ? 'layer' : items[i - 1];
      return {
        ...leaf(id),
        kind: i === 0 ? 'layer' : 'shape',
        depth: i === 0 ? 0 : 1,
        parentId: i === 0 ? null : 'layer',
        expandable: i === 0,
        expanded: i === 0,
        selected: selected.includes(id),
        index: i === 0 ? 0 : i - 1,
        siblings: i === 0 ? 1 : items.length,
        dimmed: false,
        ...row?.(id),
      };
    };
    return {
      count,
      rows: (start, end) =>
        Array.from({ length: Math.max(0, Math.min(end, there ?? count) - start) }, (_, i) =>
          make(start + i),
        ),
      indexOf: (id) => (id === 'layer' ? 0 : (places.get(id) ?? -1)),
    };
  }
  const drawn = (container: HTMLElement) =>
    [...container.querySelectorAll('[role="treeitem"]')].map((e) => e.getAttribute('data-id'));
  const topOf = (container: HTMLElement, id: string) =>
    row(container, id).closest<HTMLElement>('[data-row]')?.style.top;
  const frame = async () => {
    await new Promise((r) => requestAnimationFrame(r));
    await settle();
  };
  // As the browser holds a scroller 280px high in the height of the rows, which jsdom does not
  function hold(container: HTMLElement, scroller: HTMLElement) {
    let top = scroller.scrollTop;
    const held = (v: number) => {
      const rows = container.querySelector<HTMLElement>('[data-row]')?.parentElement;
      return Math.max(0, Math.min(v, Number.parseFloat(rows?.style.height ?? '0') - 280));
    };
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => {
        top = held(top);
        return top;
      },
      set: (v: number) => {
        top = held(v);
      },
    });
  }
  // A tree in a scroller 280px high (10 rows)
  function mount(source: TreeSource, props: Record<string, unknown> = {}) {
    const scroller = document.createElement('div');
    document.body.appendChild(scroller);
    const base = { label: 'Layers', scroller, ...props };
    const out = render(LayerTree, { target: scroller, props: { ...base, source } });
    const scroll = async (top: number) => {
      scroller.scrollTop = top;
      await fireEvent.scroll(scroller);
      // The rows in sight, then those around them once a frame has passed after a jump
      await frame();
      await frame();
      await frame();
    };
    // As the browser tells of a change of the height of a row
    const resize = async (id: string, height: number) => {
      // The rows drawn last are watched from the next frame
      await frame();
      dom.heights.set(id, height);
      const el = row(out.container, id).closest<HTMLElement>('[data-row]') as HTMLElement;
      for (const w of dom.watchers) if (w.els.has(el)) w.changed([el]);
      await settle();
    };
    const give = async (next: TreeSource) => {
      await out.rerender({ ...base, source: next });
      await settle();
    };
    return { ...out, scroller, scroll, resize, give };
  }

  afterEach(() => {
    Reflect.deleteProperty(document, 'scrollingElement');
    expect(dom.apart).toBe(0);
  });
  beforeEach(() => {
    dom.height = 280;
    dom.apart = 0;
    dom.heights.clear();
    dom.watchers.length = 0;
  });

  it('draws the rows in sight and four around them, in the height of all the rows', async () => {
    const { container, scroll } = mount(sourceOf(ids(100_000)));
    await settle();
    // 11 in sight (the last one partly) and 4 after them
    expect(drawn(container)).toEqual(['layer', ...ids(14)]);
    const rows = container.querySelector<HTMLElement>('[data-row]')?.parentElement;
    expect(rows?.style.height).toBe(`${100_001 * 28}px`);
    expect(rows?.getAttribute('data-height')).toBe(`${100_001 * 28}`);
    await scroll(28 * 50_000);
    expect(drawn(container)).toHaveLength(19);
    expect(drawn(container)[0]).toBe('r49996');
    expect(topOf(container, 'r50000')).toBe(`${28 * 50_000}px`);
    await scroll(28 * 100_001 - 280);
    expect(drawn(container).at(-1)).toBe('r100000');
  });

  it('draws only the rows in sight after a jump, and those around them later', async () => {
    const { container, scroller } = mount(sourceOf(ids(1000)));
    await settle();
    await frame();
    const scroll = async (top: number) => {
      scroller.scrollTop = top;
      await fireEvent.scroll(scroller);
      await frame();
    };
    await scroll(28 * 500);
    expect(drawn(container)[0]).toBe('r500');
    expect(drawn(container)).toHaveLength(11);
    // Jumps in every frame draw no rows around
    await scroll(28 * 700);
    expect(drawn(container)).toHaveLength(11);
    await scroll(28 * 500);
    expect(drawn(container)).toHaveLength(11);
    await frame();
    expect(drawn(container)).toHaveLength(11);
    await frame();
    expect(drawn(container)[0]).toBe('r496');
    expect(drawn(container)).toHaveLength(19);
    // Not a jump: some of the rows in sight were there
    await scroll(28 * 505);
    expect(drawn(container)[0]).toBe('r501');
    expect(drawn(container)).toHaveLength(19);
  });

  it('draws only the rows in sight when a key jumps', async () => {
    const { container } = mount(sourceOf(ids(1000)));
    await settle();
    await frame();
    row(container, 'layer').focus();
    await fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    await settle();
    expect(drawn(container)).toEqual(ids(1000).slice(-10));
    for (let i = 0; i < 3; i++) await frame();
    expect(drawn(container)).toEqual(ids(1000).slice(-14));
  });

  it('draws the rows in sight at once when the rows end above where the view was', async () => {
    const { container, scroller, scroll, give } = mount(sourceOf(ids(1000)));
    await settle();
    hold(container, scroller);
    await scroll(28 * 991);
    // The row at the top of the view goes too
    await give(sourceOf(ids(1000).filter((_, i) => i < 899 || i > 991)));
    expect(drawn(container)).toEqual(expect.arrayContaining(ids(899).slice(-2)));
  });

  it('asks for no more frames for a source without rows', async () => {
    mount({ count: 0, rows: () => [], indexOf: () => -1 });
    await settle();
    await frame();
    await frame();
    const asked = vi.spyOn(window, 'requestAnimationFrame');
    await frame();
    await frame();
    expect(asked).toHaveBeenCalledTimes(2);
    asked.mockRestore();
  });

  it('asks for no more frames after a jump to where the source has no rows', async () => {
    const { container, scroll } = mount(sourceOf(ids(1000), { there: 510 }));
    await settle();
    await scroll(28 * 900);
    expect(drawn(container)).toEqual([]);
    await frame();
    const asked = vi.spyOn(window, 'requestAnimationFrame');
    await frame();
    await frame();
    // Those of frame() only
    expect(asked).toHaveBeenCalledTimes(2);
    asked.mockRestore();
  });

  it('draws 50 rows and four more while the scroller has no height, and all without one', async () => {
    dom.height = 0;
    const { container, unmount } = mount(sourceOf(ids(1000)));
    await settle();
    expect(drawn(container)).toHaveLength(54);
    unmount();
    const all = render(LayerTree, { source: sourceOf(ids(200)), label: 'Layers' });
    expect(drawn(all.container)).toHaveLength(201);
    expect(topOf(all.container, 'r1')).toBe('');
  });

  it('moves the focus by the position of the rows, to rows that are not in the DOM', async () => {
    const { container, scroller, scroll } = mount(sourceOf(ids(1000)));
    await settle();
    const focused = () => document.activeElement?.parentElement?.getAttribute('data-id');
    const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });
    row(container, 'layer').focus();
    await press('End');
    expect(focused()).toBe('r1000');
    expect(scroller.scrollTop).toBe(28 * 1001 - 280);
    await press('ArrowDown');
    expect(focused()).toBe('r1000');
    // The parent, far above
    await press('ArrowLeft');
    expect(focused()).toBe('layer');
    expect(scroller.scrollTop).toBe(0);
    await press('ArrowRight');
    expect(focused()).toBe('r1');
    // Down past the visible part, one row at a time
    for (let i = 0; i < 30; i++) await press('ArrowDown');
    expect(focused()).toBe('r31');
    expect(scroller.scrollTop).toBe(28 * 32 - 280);
    // The row with the focus stays, though it is out of sight, and the arrows go on from it
    await scroll(28 * 500);
    expect(focused()).toBe('r31');
    expect(drawn(container)[0]).toBe('r31');
    await press('ArrowUp');
    expect(focused()).toBe('r30');
    expect(scroller.scrollTop).toBe(28 * 30);
    // It goes when the focus does
    (document.activeElement as HTMLElement).blur();
    await scroll(28 * 500);
    expect(drawn(container)).not.toContain('r30');
  });

  it('keeps the row being renamed, with what was typed, when it is scrolled away', async () => {
    const onrename = vi.fn();
    const { container, scroll, getByRole } = mount(sourceOf(ids(1000)), { onrename });
    await settle();
    await fireEvent.keyDown(row(container, 'r3'), { key: 'F2' });
    await settle();
    const input = getByRole('textbox') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'Half a na' } });
    await scroll(28 * 500);
    expect(drawn(container)[0]).toBe('r3');
    expect(getByRole('textbox')).toBe(input);
    expect(input.value).toBe('Half a na');
    await fireEvent.keyDown(input, { key: 'Enter' });
    await settle();
    expect(onrename).toHaveBeenCalledWith('r3', 'Half a na');
    expect(document.activeElement).toBe(row(container, 'r3'));
  });

  it('reports the row pressed and the keys, and leaves the selection to the source', async () => {
    const onselect = vi.fn();
    const { container, give } = mount(sourceOf(ids(100), { selected: ['r2'] }), { onselect });
    await settle();
    const sel = (id: string) => row(container, id).parentElement?.getAttribute('aria-selected');
    expect(sel('r2')).toBe('true');
    await fireEvent.click(row(container, 'r5'));
    expect(onselect).toHaveBeenLastCalledWith(['r5'], {
      range: false,
      toggle: false,
      pressed: 'r5',
    });
    await fireEvent.click(row(container, 'r9'), { shiftKey: true });
    expect(onselect).toHaveBeenLastCalledWith(['r9'], {
      range: true,
      toggle: false,
      pressed: 'r9',
    });
    await fireEvent.click(row(container, 'r9'), { metaKey: true });
    expect(onselect).toHaveBeenLastCalledWith(['r9'], expect.objectContaining({ toggle: true }));
    expect([sel('r2'), sel('r5')]).toEqual(['true', 'false']);
    await give(sourceOf(ids(100), { selected: ['r5'] }));
    expect([sel('r2'), sel('r5')]).toEqual(['false', 'true']);
  });

  it('asks for a row to open and close, and shows it as the source says', async () => {
    const onexpand = vi.fn();
    const { container, getByRole, give } = mount(sourceOf(ids(3)), { onexpand });
    await settle();
    const layer = () => row(container, 'layer').parentElement?.getAttribute('aria-expanded');
    await fireEvent.click(getByRole('button', { name: 'Collapse' }));
    expect(onexpand).toHaveBeenLastCalledWith('layer', false);
    // Not yet closed by the application
    expect(layer()).toBe('true');
    await fireEvent.click(getByRole('button', { name: 'Collapse' }));
    expect(onexpand).toHaveBeenCalledTimes(2);
    await give(sourceOf([], { row: () => ({ expanded: false }) }));
    expect(layer()).toBe('false');
    expect(drawn(container)).toEqual(['layer']);
    await fireEvent.click(getByRole('button', { name: 'Expand' }));
    expect(onexpand).toHaveBeenLastCalledWith('layer', true);
  });

  it('shows a dimmed row faded', async () => {
    const { container } = mount(
      sourceOf(ids(3), { row: (id) => ({ dimmed: id === 'r2', visible: id !== 'r3' }) }),
    );
    await settle();
    const dim = ['r1', 'r2', 'r3'].map((id) =>
      row(container, id).parentElement?.hasAttribute('data-dim'),
    );
    expect(dim).toEqual([false, true, true]);
  });

  it('places the rows after a taller one by its height, also once it is out of the DOM', async () => {
    dom.heights.set('r2', 60);
    const { container, scroller, scroll, resize } = mount(sourceOf(ids(1000)));
    await settle();
    expect(topOf(container, 'r2')).toBe('56px');
    expect(topOf(container, 'r3')).toBe('116px');
    await scroll(28 * 500 + 32);
    expect(drawn(container)).not.toContain('r2');
    expect(topOf(container, 'r500')).toBe(`${28 * 500 + 32}px`);
    // A row above the visible part grows: what is seen stays in its place
    await resize('r497', 48);
    expect(topOf(container, 'r500')).toBe(`${28 * 500 + 52}px`);
    expect(scroller.scrollTop).toBe(28 * 500 + 52);
    // One in sight grows: the scroller stays
    await resize('r503', 48);
    expect(scroller.scrollTop).toBe(28 * 500 + 52);
    expect(topOf(container, 'r504')).toBe(`${28 * 504 + 72}px`);
  });

  it('keeps what is seen in its place in a new source, unless it is the front', async () => {
    const { container, scroller, scroll, give } = mount(sourceOf(ids(1000)));
    await settle();
    // At the front, what comes in is seen
    await give(sourceOf(['x', ...ids(1000)]));
    expect(scroller.scrollTop).toBe(0);
    expect(drawn(container)[1]).toBe('x');
    // r100 at the top, 7px of it out of sight
    await scroll(28 * 101 + 7);
    await give(sourceOf(['y', 'z', 'x', ...ids(1000)]));
    expect(scroller.scrollTop).toBe(28 * 103 + 7);
    expect(topOf(container, 'r100')).toBe(`${28 * 103}px`);
    // Gone: the scroller stays
    await give(sourceOf(ids(1000).filter((id) => id !== 'r100')));
    expect(scroller.scrollTop).toBe(28 * 103 + 7);
    expect(drawn(container)).toContain('r104');
  });

  it('leaves a gap where the source has fewer rows than it told', async () => {
    const { container, scroll } = mount(sourceOf(ids(1000), { there: 510 }));
    await settle();
    await scroll(28 * 505);
    expect(drawn(container).at(-1)).toBe('r509');
    expect(topOf(container, 'r509')).toBe(`${28 * 509}px`);
    await scroll(28 * 900);
    expect(drawn(container)).toEqual([]);
  });

  it('drops a row far from where it was, and keeps the dragged row in the DOM', async () => {
    const onmove = vi.fn();
    const onselect = vi.fn();
    const { container, scroller, scroll, give } = mount(sourceOf(ids(1000)), { onmove, onselect });
    await settle();
    // jsdom lays nothing out: the first row is where the scroller put it, and the scroller
    // stays, so that the pointer is not at its edge
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      return new DOMRect(0, this === scroller ? 0 : -scroller.scrollTop, 300, 280);
    });
    await fireEvent.pointerDown(row(container, 'r1'), init(100, 42));
    await fireEvent.pointerMove(window, init(200, 140));
    await scroll(28 * 800);
    expect(drawn(container)[0]).toBe('r1');
    expect(row(container, 'r1').parentElement?.hasAttribute('data-dragging')).toBe(true);
    // The pointer has not moved: the line follows the scrolling. 140 is the top of the row 805
    const line = () =>
      container.querySelector<HTMLElement>('[data-role="rule"]')?.parentElement?.style.top;
    expect(line()).toContain(` ${28 * 805}px,`);
    // Rows come in at the front: the same row is at the pointer, two further down
    await give(sourceOf(['x', 'y', ...ids(1000)]));
    expect(line()).toContain(` ${28 * 807}px,`);
    await fireEvent.pointerUp(window, init(200, 140));
    // x, y and r1 to r804 are before r805: 805 of them without r1 itself
    expect(onmove).toHaveBeenCalledExactlyOnceWith({
      id: 'r1',
      parentId: 'layer',
      index: 805,
      ref: 'r805',
      side: 'above',
    });
    await settle();
    expect(drawn(container)).not.toContain('r1');
  });

  it('keeps the scroller where it is when the row at its top is moved in its layer', async () => {
    const { container, scroller, scroll, give } = mount(sourceOf(ids(1000)));
    await settle();
    await scroll(28 * 100);
    const rest = ids(1000).filter((id) => id !== 'r100');
    await give(sourceOf([...rest, 'r100']));
    expect(scroller.scrollTop).toBe(28 * 100);
    expect(drawn(container)).not.toContain('r100');
  });

  it('gives the focus back to a row that a new source moved', async () => {
    const { container, give } = mount(sourceOf(ids(1000)));
    await settle();
    row(container, 'r3').focus();
    await give(sourceOf([...ids(1000).filter((id) => id !== 'r3'), 'r3']));
    expect(document.activeElement).toBe(row(container, 'r3'));
    expect(topOf(container, 'r3')).toBe(`${28 * 1000}px`);
  });

  it('takes no other row for one the source has moved but not told of', async () => {
    const onrename = vi.fn();
    const live = ids(1000);
    const source = sourceOf(live);
    const { container, scroll, queryByRole } = mount(source, { onrename });
    await settle();
    row(container, 'r3').focus();
    // rows() reads what is there now; indexOf still tells the old places
    live.shift();
    await fireEvent.keyDown(row(container, 'r3'), { key: 'F2' });
    await settle();
    expect(queryByRole('textbox')).toBeNull();
    await scroll(28 * 500);
    expect(drawn(container)[0]).toBe('r497');
  });

  it('draws only the rows in sight of nodes too, with a scroller', async () => {
    const scroller = document.createElement('div');
    document.body.appendChild(scroller);
    const onselect = vi.fn();
    const { container } = render(LayerTree, {
      target: scroller,
      props: { nodes: ids(1000).map((id) => leaf(id)), label: 'Layers', scroller, onselect },
    });
    await settle();
    expect(drawn(container)).toEqual(ids(15));
    await fireEvent.click(row(container, 'r2'));
    scroller.scrollTop = 28 * 500;
    await fireEvent.scroll(scroller);
    await frame();
    // A range from a row that is not in the DOM
    await fireEvent.click(row(container, 'r501'), { shiftKey: true });
    expect(onselect.mock.lastCall?.[0]).toHaveLength(500);
  });

  it('draws more rows when the scroller grows, and watches what is around the rows', async () => {
    const { container, scroller, resize } = mount(sourceOf(ids(1000)));
    await settle();
    const watcher = () => dom.watchers.find((w) => w.els.has(scroller));
    expect(watcher()?.els.has(container.querySelector('[role="tree"]') as Element)).toBe(true);
    // The head of the tree, above the rows
    expect([...(watcher()?.els ?? [])].some((e) => e.textContent?.trim() === 'Layers')).toBe(true);
    dom.height = 560;
    watcher()?.changed([scroller]);
    await frame();
    expect(drawn(container)).toHaveLength(25);
    // Watched again after a row changed its height
    await resize('r2', 60);
    expect(watcher()).toBeUndefined();
    await frame();
    expect(watcher()).toBeDefined();
  });

  it('lets the scroller go when it is taken away and when the tree goes', async () => {
    const { container, scroller, rerender, unmount } = mount(sourceOf(ids(100)));
    await settle();
    await frame();
    const anchor = () => (scroller.style as { overflowAnchor?: string }).overflowAnchor;
    expect(anchor()).toBe('none');
    await rerender({ scroller: undefined });
    await settle();
    expect(drawn(container)).toHaveLength(101);
    expect(anchor()).not.toBe('none');
    await rerender({ scroller });
    await settle();
    await frame();
    expect(drawn(container)).toHaveLength(15);
    const off = vi.spyOn(scroller, 'removeEventListener');
    unmount();
    expect(off).toHaveBeenCalledWith('scroll', expect.any(Function));
    expect(dom.watchers.flatMap((w) => [...w.els])).toEqual([]);
  });

  it('hears the scrolling of the page from the window', async () => {
    const page = document.createElement('div');
    document.body.appendChild(page);
    // jsdom has no scrollingElement
    Object.defineProperty(document, 'scrollingElement', { value: page, configurable: true });
    const { container } = render(LayerTree, {
      target: page,
      props: { source: sourceOf(ids(1000)), label: 'Layers', scroller: page },
    });
    await settle();
    await frame();
    page.scrollTop = 28 * 500;
    await fireEvent.scroll(window);
    await frame();
    await frame();
    await frame();
    expect(drawn(container)[0]).toBe('r496');
  });

  it('leaves the focus where the application put it with a new source', async () => {
    const other = document.createElement('input');
    document.body.appendChild(other);
    // A row that takes the focus away as it comes into the DOM
    const taking = createRawSnippet((node: () => TreeNode) => ({
      render: () => `<span>${node().name}</span>`,
      setup: () => {
        if (node().id === 'new') other.focus();
      },
    }));
    const { container, give } = mount(sourceOf(ids(100)), { row: taking });
    await settle();
    row(container, 'r3').focus();
    await give(sourceOf(['new', ...ids(100).filter((id) => id !== 'r3'), 'r3']));
    expect(drawn(container)).toContain('new');
    expect(document.activeElement).toBe(other);
    other.remove();
  });

  it('keeps the drop into a group that the source cannot give for the moment', async () => {
    const onmove = vi.fn();
    const live = ids(100);
    const source = sourceOf(live);
    // The layer cannot be read once the rows have changed: another row is in its place
    const stale = { on: false };
    const { container, scroller } = mount(
      {
        ...source,
        rows: (start, end) =>
          source
            .rows(start, end)
            .map((r) => (stale.on && r.id === 'layer' ? { ...r, id: '?' } : r)),
      },
      { onmove },
    );
    await settle();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, -scroller.scrollTop, 300, 280),
    );
    await fireEvent.pointerDown(row(container, 'r5'), init(100, 28 * 5 + 14));
    await fireEvent.pointerMove(window, init(200, 28 * 2 + 2));
    stale.on = true;
    await fireEvent.pointerMove(window, init(200, 28 * 2 + 3));
    await fireEvent.pointerUp(window, init(200, 28 * 2 + 3));
    expect(onmove).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'r5', parentId: 'layer', ref: 'r2' }),
    );
  });

  it('goes on dragging the last row while the source has fewer rows than it told', async () => {
    const onmove = vi.fn();
    const live = ids(8);
    const source = sourceOf(live);
    const { container, scroller } = mount(
      { ...source, rows: (start, end) => source.rows(start, Math.min(end, live.length + 1)) },
      { onmove },
    );
    await settle();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, -scroller.scrollTop, 300, 280),
    );
    const last = live.length;
    await fireEvent.pointerDown(row(container, live[last - 1]), init(100, 28 * last + 14));
    await fireEvent.pointerMove(window, init(200, 28 * 3 + 2));
    live.splice(0, 1);
    await fireEvent.pointerMove(window, init(200, 28 * 3 + 3));
    await fireEvent.pointerUp(window, init(200, 28 * 3 + 3));
    expect(onmove).toHaveBeenCalledOnce();
  });

  it('scrolls by itself only: the focus it gives does not', async () => {
    const { container, give } = mount(sourceOf(ids(100)));
    await settle();
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');
    row(container, 'r3').focus({ preventScroll: true });
    await fireEvent.keyDown(row(container, 'r3'), { key: 'ArrowDown' });
    await give(sourceOf([...ids(100).filter((id) => id !== 'r4'), 'r4']));
    expect(document.activeElement).toBe(row(container, 'r4'));
    expect(focus.mock.calls.length).toBeGreaterThan(2);
    for (const [options] of focus.mock.calls) expect(options).toEqual({ preventScroll: true });
  });

  it('keeps the last row whole after End when the rows around, drawn later, are taller', async () => {
    for (let i = 987; i <= 990; i++) dom.heights.set(`r${i}`, 60);
    const { container, scroller } = mount(sourceOf(ids(1000)));
    await settle();
    hold(container, scroller);
    row(container, 'layer').focus();
    await fireEvent.keyDown(row(container, 'layer'), { key: 'End' });
    expect(scroller.scrollTop).toBe(28 * 991);
    for (let i = 0; i < 3; i++) await frame();
    expect(scroller.scrollTop).toBe(28 * 991 + 4 * 32);
    const rows = container.querySelector<HTMLElement>('[data-row]')?.parentElement;
    expect(rows?.style.height).toBe(`${28 * 1001 + 4 * 32}px`);
    expect(rows?.getAttribute('data-height')).toBe(`${28 * 1001 + 4 * 32}`);
    expect(topOf(container, 'r1000')).toBe(`${scroller.scrollTop + 280 - 28}px`);
  });

  it('shows the whole last row with End, when the rows there are taller than thought', async () => {
    for (let i = 990; i <= 1000; i++) dom.heights.set(`r${i}`, 60);
    const { container, scroller } = mount(sourceOf(ids(1000)));
    await settle();
    row(container, 'layer').focus();
    await fireEvent.keyDown(row(container, 'layer'), { key: 'End' });
    // r990 was not in sight on the way, so its height is not known
    expect(scroller.scrollTop).toBe(28 * 1001 + 10 * 32 - 280);
    expect(topOf(container, 'r1000')).toBe(`${scroller.scrollTop + 280 - 60}px`);
  });

  it.each([
    ['at once', false],
    ['after a move of the pointer', true],
  ])('drops a row while the source has changed and not told, %s', async (_name, moves) => {
    const onmove = vi.fn();
    const live = ids(100);
    const { container, scroller } = mount(sourceOf(live), { onmove });
    await settle();
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, -scroller.scrollTop, 300, 280),
    );
    await fireEvent.pointerDown(row(container, 'r5'), init(100, 28 * 5 + 14));
    await fireEvent.pointerMove(window, init(200, 28 * 2 + 2));
    live.unshift('x');
    if (moves) await fireEvent.pointerMove(window, init(200, 28 * 2 + 3));
    await fireEvent.pointerUp(window, init(200, 28 * 2 + 3));
    expect(onmove).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'r5', parentId: 'layer', ref: 'r2', side: 'above' }),
    );
  });
});
