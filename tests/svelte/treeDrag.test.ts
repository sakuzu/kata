import { describe, expect, it, vi } from 'vitest';
import {
  type DragRow,
  type DragRows,
  dropAt,
  rowAtY,
  SCROLL_BASE,
  SCROLL_EDGE,
  scrollStep,
  staysPut,
  TreeDrag,
} from '../../src/svelte/lib/treeDrag.js';

// A tree written as lines of "depth id", with + on a container that is open and - on one that is
// closed; each row is 20px high
const H = 20;
function rowsOf(text: string): DragRows & { reads: number[] } {
  const lines = text.trim().split('\n');
  const list: DragRow[] = [];
  const stack: DragRow[] = [];
  for (const line of lines) {
    const [d, name] = line.trim().split(' ');
    const depth = Number(d);
    const expandable = name.endsWith('+') || name.endsWith('-');
    const id = expandable ? name.slice(0, -1) : name;
    stack.length = depth;
    const parent = stack[depth - 1];
    const row: DragRow = {
      id,
      depth,
      parentId: parent?.id ?? null,
      index: 0,
      siblings: 0,
      expandable,
      expanded: name.endsWith('+'),
    };
    stack[depth] = row;
    list.push(row);
  }
  for (const row of list) {
    const sibs = list.filter((r) => r.parentId === row.parentId);
    row.index = sibs.indexOf(row);
    row.siblings = sibs.length;
  }
  const reads: number[] = [];
  return {
    reads,
    count: list.length,
    row: (i) => {
      reads.push(i);
      return list[i];
    },
    indexOf: (id) => list.findIndex((r) => r.id === id),
    top: (i) => i * H,
    height: () => H,
  };
}
// The left of the content of a row at a depth: 12px a step
const indent = (depth: number) => 12 * (depth + 1);
const y = (i: number, share: number) => i * H + share * H;
const row = (rows: DragRows, id: string) => rows.row(rows.indexOf(id)) as DragRow;

const TREE = `
0 l1+
1 g1+
2 a
2 b
1 c
1 d
0 l2-
`;
// A leaf goes anywhere but the root; a container keeps its depth
const leafRule = (parentId: string | null) => parentId !== null;

describe('rowAtY', () => {
  it('finds the row at y, and tells above the first and below the last', () => {
    const rows = rowsOf(TREE);
    expect(rowAtY(rows, -1)).toBe(-1);
    expect(rowAtY(rows, 0)).toBe(0);
    expect(rowAtY(rows, 59)).toBe(2);
    expect(rowAtY(rows, 60)).toBe(3);
    expect(rowAtY(rows, 139)).toBe(6);
    expect(rowAtY(rows, 140)).toBe(7);
  });
});

describe('dropAt', () => {
  it('takes the top and the bottom quarter of a row as its boundaries', () => {
    const rows = rowsOf(TREE);
    const drag = row(rows, 'd');
    // The top quarter of c: between b and c, in l1 (the pointer right of l1's children, left of
    // g1's)
    expect(dropAt(rows, drag, 30, y(4, 0.2), leafRule, indent)).toMatchObject({
      kind: 'line',
      at: 4,
      parentId: 'l1',
      ref: 'c',
      side: 'above',
      index: 1,
    });
    // The bottom quarter of c: between c and d, which is where d is: it stays put
    const there = dropAt(rows, drag, 200, y(4, 0.8), leafRule, indent);
    expect(there).toMatchObject({ at: 5, parentId: 'l1', ref: 'd', side: 'above', index: 2 });
    expect(there && staysPut(drag, there)).toBe(true);
  });

  it('puts a row into a container on its middle, and beside a leaf by the half', () => {
    const rows = rowsOf(TREE);
    const drag = row(rows, 'a');
    // The middle of the closed l2: into it, at its front
    expect(dropAt(rows, drag, 200, y(6, 0.5), leafRule, indent)).toEqual({
      kind: 'into',
      at: 6,
      parentId: 'l2',
      depth: 1,
      ref: null,
      side: 'above',
      index: 0,
    });
    // The middle of the leaf c: by its upper and lower half
    expect(dropAt(rows, drag, 200, y(4, 0.4), leafRule, indent)).toMatchObject({ at: 4 });
    expect(dropAt(rows, drag, 200, y(4, 0.6), leafRule, indent)).toMatchObject({ at: 5 });
    // A container that may not take the row is a leaf to it
    const layer = row(rows, 'l1');
    const rootOnly = (p: string | null) => p === null;
    expect(dropAt(rows, layer, 200, y(6, 0.6), rootOnly, indent)).toMatchObject({
      kind: 'line',
      at: 7,
      parentId: null,
      ref: 'l2',
      side: 'below',
      index: 1,
    });
  });

  it('puts a row at the front of an open container from the line under it', () => {
    const rows = rowsOf(TREE);
    // The bottom quarter of g1: before a, in g1
    expect(dropAt(rows, row(rows, 'd'), 200, y(1, 0.9), leafRule, indent)).toMatchObject({
      at: 2,
      parentId: 'g1',
      depth: 2,
      ref: 'a',
      side: 'above',
      index: 0,
    });
  });

  it('chooses the parent by the pointer across rows of different depths', () => {
    const rows = rowsOf(TREE);
    const drag = row(rows, 'd');
    const below = y(3, 0.9); // between b (in g1) and c (in l1)
    // Right of g1's children: the end of g1
    expect(dropAt(rows, drag, 40, below, leafRule, indent)).toMatchObject({
      parentId: 'g1',
      ref: 'b',
      side: 'below',
      index: 2,
    });
    // Left of them, right of l1's: before c in l1
    expect(dropAt(rows, drag, 30, below, leafRule, indent)).toMatchObject({
      parentId: 'l1',
      ref: 'c',
      side: 'above',
      index: 1,
    });
    // Left of every one: the shallowest that may take it
    expect(dropAt(rows, drag, 0, below, leafRule, indent)).toMatchObject({ parentId: 'l1' });
    expect(dropAt(rows, drag, 0, below, () => true, indent)).toMatchObject({
      parentId: null,
      ref: 'l1',
      side: 'below',
      index: 1,
    });
  });

  it('drops a group at the end of its layer when the layer ends with an open group', () => {
    const rows = rowsOf(`
0 l1+
1 g1-
1 x
1 g2+
2 y
0 l2+
1 z
`);
    // The line under y, in g2; a group keeps its depth (1), so only a layer takes it
    const groupRule = (p: string | null) => p === 'l1' || p === 'l2';
    for (const x of [0, 30, 200]) {
      expect(dropAt(rows, row(rows, 'g1'), x, y(4, 0.9), groupRule, indent)).toMatchObject({
        parentId: 'l1',
        ref: 'g2',
        side: 'below',
        index: 2,
      });
    }
  });

  it('reads the parent of a row through the rows, though it is far above', () => {
    const lines = ['0 l1+', ...Array.from({ length: 9999 }, (_, i) => `1 f${i}`), '0 l2+'];
    const rows = rowsOf(lines.join('\n'));
    rows.reads.length = 0;
    const target = dropAt(rows, row(rows, 'f0'), 200, y(9000, 0.1), leafRule, indent);
    expect(target).toMatchObject({ parentId: 'l1', ref: 'f8999', side: 'above', index: 8998 });
    // The rows at the line and the parent, not every row
    expect(rows.reads).toContain(0);
    expect(rows.reads.length).toBeLessThan(40);
  });

  it('gives a ref that is always a child of the parent, or null at its front', () => {
    const rows = rowsOf(`
0 l1+
1 g1+
2 a
2 g3+
1 b
0 l2+
0 l3-
0 l4+
1 c
`);
    const all = Array.from({ length: rows.count }, (_, i) => rows.row(i) as DragRow);
    for (const drag of all) {
      for (let py = -5; py <= rows.count * H + 5; py += 3) {
        for (const px of [0, 20, 30, 40, 200]) {
          const t = dropAt(rows, drag, px, py, () => true, indent);
          if (!t) continue;
          if (t.ref === null) {
            expect(t.index).toBe(0);
            continue;
          }
          expect(row(rows, t.ref).parentId).toBe(t.parentId);
        }
      }
    }
  });

  it('puts a row after an open empty container from the line under it, not into it', () => {
    const rows = rowsOf(`
0 l1+
1 g1+
1 b
`);
    // g1 is open and has no children: the line under it is in l1, after g1 (before b)
    expect(dropAt(rows, row(rows, 'b'), 200, y(1, 0.9), leafRule, indent)).toMatchObject({
      parentId: 'l1',
      ref: 'b',
      side: 'above',
    });
  });

  it('lands nowhere when no parent may take the row', () => {
    const rows = rowsOf(TREE);
    expect(dropAt(rows, row(rows, 'a'), 200, y(0, 0.1), leafRule, indent)).toBeNull();
  });
});

describe('scrollStep', () => {
  it('scrolls near the edges, faster nearer and longer', () => {
    expect(scrollStep(300, 0, 600, 0, 16)).toBe(0);
    expect(scrollStep(0, 0, 600, 0, 16)).toBeCloseTo(-SCROLL_BASE * 16);
    expect(scrollStep(600, 0, 600, 0, 16)).toBeCloseTo(SCROLL_BASE * 16);
    // Beyond the edge it is as fast as at the edge
    expect(scrollStep(900, 0, 600, 0, 16)).toBeCloseTo(SCROLL_BASE * 16);
    const half = scrollStep(600 - SCROLL_EDGE / 2, 0, 600, 0, 16);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(SCROLL_BASE * 16);
    expect(scrollStep(600, 0, 600, 2000, 16)).toBeGreaterThan(scrollStep(600, 0, 600, 1000, 16));
  });
});

describe('TreeDrag', () => {
  it('stops scrolling when the dragged row goes during the scrolling', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    try {
      let rows = rowsOf(TREE);
      const scroller = document.createElement('div');
      scroller.getBoundingClientRect = () => new DOMRect(0, 0, 300, 100);
      let top = 0;
      Object.defineProperty(scroller, 'scrollTop', {
        get: () => top,
        set: (v: number) => {
          top = v;
        },
      });
      const end = vi.fn();
      const drag = new TreeDrag({
        pick: () => 'd',
        rows: () => rows,
        origin: () => ({ left: 0, top: 0 }),
        allowed: () => true,
        indent,
        scroller: () => scroller,
        capture: () => null,
        expand: () => {},
        start: () => {},
        move: () => {},
        end,
      });
      const at = (y: number) =>
        new PointerEvent('pointermove', { pointerId: 1, buttons: 1, clientX: 50, clientY: y });
      drag.down(
        new PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
          button: 0,
          clientX: 50,
          clientY: y(5, 0.5),
        }),
      );
      // To the bottom edge: a frame scrolls, and asks for the next one
      window.dispatchEvent(at(99));
      expect(drag.active).toBe(true);
      frames.shift()?.(performance.now() + 16);
      expect(top).toBeGreaterThan(0);
      expect(frames).toHaveLength(1);
      // The dragged row goes: the next frame ends the drag and asks for no more
      rows = rowsOf(TREE.replace('1 d\n', ''));
      frames.shift()?.(performance.now() + 32);
      expect(drag.active).toBe(false);
      expect(end).toHaveBeenCalledWith('d', null);
      expect(frames).toHaveLength(0);
      drag.destroy();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
