import { afterEach, describe, expect, it } from 'vitest';
import type { TreeRowData, TreeSource } from '../../src/svelte/lib/treeRows.js';
import {
  type DrawnRow,
  type Heights,
  keepPlace,
  layoutOf,
  OVERSCAN,
  ROWS_UNSEEN,
  RowHeights,
  rangeOf,
  readView,
} from '../../src/svelte/lib/virtualRows.js';

// A source of rows given by their ids; "parent/id" puts a row under a parent
function sourceOf(ids: string[]): TreeSource {
  const list = ids.map((s) => {
    const [parent, id] = s.includes('/') ? s.split('/') : [null, s];
    return { id, parentId: parent } as TreeRowData;
  });
  return {
    count: list.length,
    rows: (a, b) => list.slice(a, b),
    indexOf: (id) => list.findIndex((r) => r.id === id),
  };
}
const many = (n: number) => sourceOf(Array.from({ length: n }, (_, i) => `r${i}`));
const heights = (others: [string, number][] = []): Heights => ({
  normal: 20,
  others: new Map(others),
});
const drawn = (source: TreeSource, start: number, end: number): DrawnRow[] =>
  source.rows(start, end).map((r, i) => ({ at: start + i, id: r.id, parentId: r.parentId }));

describe('layoutOf', () => {
  it('places the rows by the normal height, and adds what the others have more', () => {
    const l = layoutOf(
      many(100),
      heights([
        ['r10', 50],
        ['r2', 30],
        ['gone', 99],
      ]),
    );
    expect([l.top(0), l.top(2), l.top(3), l.top(10), l.top(11)]).toEqual([0, 40, 70, 210, 260]);
    expect([l.height(2), l.height(3), l.height(10)]).toEqual([30, 20, 50]);
    expect(l.total).toBe(100 * 20 + 10 + 30);
    expect(l.top(100)).toBe(l.total);
  });

  it('finds the row at a height, the first above the rows and the last below', () => {
    const l = layoutOf(many(100), heights([['r2', 30]]));
    expect([l.at(-5), l.at(0), l.at(19), l.at(20)]).toEqual([0, 0, 0, 1]);
    expect([l.at(40), l.at(69), l.at(70), l.at(1e9)]).toEqual([2, 2, 3, 99]);
    for (let i = 0; i < 100; i++) expect(l.at(l.top(i))).toBe(i);
  });
});

describe('rangeOf', () => {
  it('takes the visible rows and some before and after', () => {
    const l = layoutOf(many(1000), heights());
    expect(rangeOf(l, 2000, 200)).toEqual([100 - OVERSCAN, 111 + OVERSCAN]);
    expect(rangeOf(l, 0, 200)).toEqual([0, 11 + OVERSCAN]);
    expect(rangeOf(l, 19900, 200)).toEqual([995 - OVERSCAN, 1000]);
    expect(rangeOf(layoutOf(many(0), heights()), 0, 200)).toEqual([0, 0]);
  });

  it('takes a set number of rows while the scroller has no height', () => {
    const l = layoutOf(many(1000), heights());
    expect(rangeOf(l, 0, 0)).toEqual([0, ROWS_UNSEEN + OVERSCAN]);
  });
});

describe('RowHeights', () => {
  it('takes the height most rows had as the normal one, and keeps the others by id', () => {
    const h = new RowHeights();
    expect(
      h.measure([
        ['a', 46],
        ['b', 46],
        ['c', 28],
      ]),
    ).toBe(true);
    expect(h.now.normal).toBe(46);
    expect(
      h.measure([
        ['d', 28],
        ['e', 28],
      ]),
    ).toBe(true);
    expect(h.now.normal).toBe(28);
    expect([...h.now.others]).toEqual([
      ['a', 46],
      ['b', 46],
    ]);
    // Nothing new
    expect(
      h.measure([
        ['f', 28],
        ['a', 46],
      ]),
    ).toBe(false);
    // Many tall rows in sight do not change what is normal
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) h.leave(id);
    h.measure([
      ['t1', 46],
      ['t2', 46],
    ]);
    expect(h.now.normal).toBe(28);
    // A tall row that got the normal height
    expect(h.measure([['t1', 28]])).toBe(true);
    expect([...h.now.others.keys()]).toEqual(['a', 'b', 't2']);
  });

  it('takes a new normal height when all the rows of the old one changed', () => {
    const h = new RowHeights();
    for (let i = 0; i < 100; i++) {
      h.measure([[`r${i}`, 28]]);
      if (i < 95) h.leave(`r${i}`);
    }
    h.measure([
      ['r95', 36],
      ['r96', 36],
    ]);
    expect(h.now.normal).toBe(28);
    h.measure([
      ['r97', 36],
      ['r98', 36],
      ['r99', 36],
    ]);
    expect(h.now).toEqual({ normal: 36, others: new Map() });
  });

  it('finds a new normal height that came while only taller rows were drawn', () => {
    const h = new RowHeights();
    const see = (name: string, n: number, height: number) => {
      for (let i = 0; i < n; i++) {
        h.measure([[`${name}${i}`, height]]);
        h.leave(`${name}${i}`);
      }
    };
    see('a', 5000, 28);
    expect(h.now.normal).toBe(28);
    see('b', 400, 36);
    expect(h.now).toEqual({ normal: 36, others: new Map() });
  });

  it('counts a row once, however often it is drawn', () => {
    const h = new RowHeights();
    const see = (name: string, n: number, height: number) => {
      for (let i = 0; i < n; i++) {
        h.measure([[`${name}${i}`, height]]);
        h.leave(`${name}${i}`);
      }
    };
    see('a', 5000, 28);
    for (let pass = 0; pass < 20; pass++) see('tall', 30, 46);
    expect(h.now.normal).toBe(28);
    expect(h.now.others.size).toBe(30);
  });

  it('leaves a row without a height out', () => {
    const h = new RowHeights();
    expect(h.measure([['a', 0]])).toBe(false);
    expect(h.has('a')).toBe(false);
  });
});

describe('keepPlace', () => {
  // The height of the visible part: 20 rows
  const SEEN = 400;
  const ids = Array.from({ length: 50 }, (_, i) => `l/r${i}`);
  const before = sourceOf(ids);
  const old = { layout: layoutOf(before, heights()), drawn: drawn(before, 0, 40) };
  const keep = (after: string[], top: number, h = heights()) => {
    const source = sourceOf(after);
    return keepPlace(old, layoutOf(source, h), source, top, SEEN);
  };

  it('follows the row at the top when rows come or go before it', () => {
    expect(keep(['l/n1', 'l/n2', ...ids], 205)).toBe(245);
    expect(keep(ids.slice(3), 205)).toBe(145);
  });

  it('follows it when a row above it changes its height', () => {
    expect(keep(ids, 205, heights([['r3', 50]]))).toBe(235);
    // Its own height, and one below it, move nothing above
    expect(
      keep(
        ids,
        205,
        heights([
          ['r10', 50],
          ['r12', 50],
        ]),
      ),
    ).toBe(205);
  });

  it('stays when that row is gone or has another parent, and at the front of the list', () => {
    expect(keep(['l/n', ...ids.filter((s) => s !== 'l/r10')], 205)).toBeNull();
    expect(keep([...ids.filter((s) => s !== 'l/r10'), 'm/r10'], 205)).toBeNull();
    expect(keep(['l/n', ...ids], 0)).toBeNull();
    expect(keep(['l/n', ...ids], -30)).toBeNull();
  });

  it('stays when that row was moved in its parent, and follows it past rows that came in', () => {
    const rest = ids.filter((s) => s !== 'l/r10');
    const put = (at: number) => rest.toSpliced(at, 0, 'l/r10');
    for (const at of [0, 5, 11, 15, 49]) expect(keep(put(at), 205)).toBeNull();
    // Another row moved over it
    expect(keep(ids.filter((s) => s !== 'l/r30').toSpliced(2, 0, 'l/r30'), 205)).toBe(225);
    // A row right after it, and one right before it
    expect(keep(ids.toSpliced(11, 0, 'l/n'), 205)).toBe(205);
    expect(keep(ids.toSpliced(10, 0, 'l/n'), 205)).toBe(225);
  });

  it('stays when an open group at the top was moved, whatever it holds', () => {
    // The group r10 with its children, and the rows drawn around it
    const tree = (children: number, at: number) => {
      const group = ['l/r10', ...Array.from({ length: children }, (_, i) => `r10/c${i}`)];
      const rest = Array.from({ length: 200 }, (_, i) => `l/r${i}`).filter((s) => s !== 'l/r10');
      return sourceOf(rest.toSpliced(at, 0, ...group));
    };
    for (const children of [2, 5, 18])
      for (const to of [0, 9, 11, 12, 199]) {
        const was = tree(children, 10);
        const from = { layout: layoutOf(was, heights()), drawn: drawn(was, 0, 40) };
        const now = tree(children, to);
        expect(keepPlace(from, layoutOf(now, heights()), now, 205, SEEN)).toBeNull();
      }
  });

  // An open group and its children
  const open = (id: string, n: number) => [
    `l/${id}`,
    ...Array.from({ length: n }, (_, i) => `${id}/${id}c${i}`),
  ];
  // Where the visible part starts, in rows, when a row was at its top (null: the scroller stays)
  const topAfter = (was: string[], after: string[], id: string) => {
    const a = sourceOf(was);
    const b = sourceOf(after);
    const at = a.indexOf(id);
    const from = { layout: layoutOf(a, heights()), drawn: drawn(a, at - OVERSCAN, at + 31) };
    const top = keepPlace(from, layoutOf(b, heights()), b, at * 20 + 5, SEEN);
    return top === null ? null : (top - 5) / 20;
  };
  const r = (from: number, to: number) => ids.slice(from, to);

  it('follows an open group that fills the visible part, whichever one was moved', () => {
    const long = open('g', 60);
    const block = open('b', 20);
    const was = [...r(0, 10), ...block, ...r(10, 13), ...long, ...r(13, 50)];
    // The group before it goes to the end, and so does the row right before it
    expect(topAfter(was, [...r(0, 13), ...long, ...r(13, 50), ...block], 'g')).toBe(13);
    const one = [...r(0, 10), ...block, ...r(10, 12), ...long, ...r(13, 50), 'l/r12'];
    expect(topAfter(was, one, 'g')).toBe(33);
    // It goes itself: what is seen stays in its place
    expect(topAfter(was, [...r(0, 10), ...block, ...r(10, 50), ...long], 'g')).toBe(71);
    // A row from above goes into it
    const into = ['l/g', 'g/r9', ...long.slice(1)];
    expect(topAfter([...r(0, 13), ...long], [...r(0, 9), ...r(10, 13), ...into], 'g')).toBe(12);
    // It ends right below the visible part, within the rows drawn there
    const fits = open('g', 24);
    expect(topAfter([...r(0, 13), ...fits, ...r(13, 30)], [...r(0, 30), ...fits], 'g')).toBe(30);
  });

  it('stays when an open group was moved, and what comes after the list is in sight', () => {
    for (const n of [3, 8, 15]) {
      const g = open('g', n);
      for (const at of [2, 45])
        expect(topAfter([...ids, ...g], [...r(0, at), ...g, ...r(at, 50)], 'g')).toBeNull();
    }
    // A row without children, the last one
    expect(topAfter(ids, ['l/r49', ...r(0, 49)], 'r49')).toBeNull();
  });

  it('counts an open group that was moved past the row at the top once', () => {
    for (const n of [5, 10, 20, 40]) {
      const b = open('b', n);
      const above = [...r(0, 15), ...b, ...r(15, 50)];
      for (const past of [2, 5, 10]) {
        const below = [...r(0, 15 + past), ...b, ...r(15 + past, 50)];
        expect(topAfter(above, below, 'r15')).toBe(15);
        expect(topAfter(below, above, 'r15')).toBe(16 + n);
      }
    }
  });

  it('follows an open group at the top when what was above it goes into it', () => {
    const g = open('g', 3);
    const was = (...rows: string[]) => [...r(0, 13), ...rows, ...g, ...r(13, 50)];
    expect(
      topAfter(was('l/x'), [...r(0, 13), 'l/g', 'g/x', ...g.slice(1), ...r(13, 50)], 'g'),
    ).toBe(13);
    for (const n of [5, 20]) {
      const [, ...inside] = open('b', n);
      const into = ['l/g', 'g/b', ...inside, ...g.slice(1)];
      expect(topAfter(was(...open('b', n)), [...r(0, 13), ...into, ...r(13, 50)], 'g')).toBe(13);
    }
  });

  it('follows the row at the top when a long group comes in right above it', () => {
    const block = open('b', 60);
    const was = [...r(0, 50), ...block];
    expect(topAfter(was, [...r(0, 15), ...block, ...r(15, 50)], 'r15')).toBe(76);
  });

  it('stays when the row at the top was moved and other rows came in with it', () => {
    const rest = ids.filter((s) => s !== 'l/r20');
    for (const at of [2, 12, 35])
      expect(topAfter(ids, ['l/n', ...rest.toSpliced(at, 0, 'l/r20')], 'r20')).toBeNull();
  });

  it('follows the row at the top when a long group above it goes into a row next to it', () => {
    const g = open('g', 3);
    for (const n of [10, 20, 40]) {
      const b = open('b', n);
      const into = ['l/g', 'g/b', ...b.slice(1), ...g.slice(1)];
      // Into the row at the top, from two rows above it
      const was = [...r(0, 20), ...b, ...r(20, 22), ...g, ...r(22, 50)];
      expect(topAfter(was, [...r(0, 22), ...into, ...r(22, 50)], 'g')).toBe(22);
      // Into the group right below it
      const below = [...r(0, 20), ...b, 'l/r20', ...g, ...r(21, 50)];
      expect(topAfter(below, [...r(0, 21), ...into, ...r(21, 50)], 'r20')).toBe(20);
    }
  });

  it('ends when two groups change places in depth, with the one around not drawn', () => {
    const inside = (id: string, n: number) =>
      Array.from({ length: n }, (_, i) => `${id}/${id}c${i}`);
    const [p, q] = [inside('p', 5), inside('q', 15)];
    const was = [...r(0, 20), 'l/q', ...q, 'q/p', ...p, ...r(20, 50)];
    const after = [...r(0, 20), 'l/p', ...p, 'p/q', ...q, ...r(20, 50)];
    // The row p is drawn, and its parent q is not
    expect(topAfter(was, after, 'r20')).toBe(42);
  });

  it('ends while the source tells the place a row had before', () => {
    const rows = [...r(0, 20), ...open('g', 20), ...r(20, 50)];
    const was = sourceOf(rows);
    const live = sourceOf(rows.toSpliced(3, 1));
    const at = was.indexOf('r20');
    const from = { layout: layoutOf(was, heights()), drawn: drawn(was, at - 10, at + 31) };
    const behind = { ...was, rows: live.rows };
    // A row inside a group whose own row is not drawn; the row after the group is at the top
    expect(keepPlace(from, layoutOf(behind, heights()), behind, at * 20 + 5, SEEN)).toBeOneOf([
      null,
      at * 20 + 5,
    ]);
  });

  it('stays when the nearest row drawn was moved, and the visible part is past the rows drawn', () => {
    const long = Array.from({ length: 500 }, (_, i) => `l/r${i}`);
    const was = sourceOf(long);
    const from = { layout: layoutOf(was, heights()), drawn: drawn(was, 90, 131) };
    const keptAt = (id: string, to: number, top: number) => {
      const now = sourceOf(long.filter((s) => s !== id).toSpliced(to, 0, id));
      return keepPlace(from, layoutOf(now, heights()), now, top * 20, SEEN);
    };
    expect(keptAt('l/r90', 400, 40)).toBeNull();
    expect(keptAt('l/r130', 20, 180)).toBeNull();
    expect(keptAt('l/r130', 20, 130)).toBeNull();
  });

  it('keeps what comes after the list when the list is above the visible part', () => {
    expect(keep(['l/n1', 'l/n2', ...ids], 1100)).toBe(1140);
  });
});

describe('readView', () => {
  afterEach(() => Reflect.deleteProperty(document, 'scrollingElement'));
  const put = (el: HTMLElement, box: DOMRect, clientHeight: number, clientTop = 0) => {
    el.getBoundingClientRect = () => box;
    Object.defineProperties(el, {
      clientHeight: { value: clientHeight },
      clientTop: { value: clientTop },
    });
    return el;
  };

  it('tells where the scroller is in the px of the rows, also when all is scaled', () => {
    const rows = document.createElement('div');
    rows.style.height = '1000px';
    // At half its size: 1px of border, and 100px of the rows above the visible part
    put(rows, new DOMRect(0, 0.5, 100, 500), 1000);
    const scroller = put(document.createElement('div'), new DOMRect(0, 50, 100, 100), 198, 1);
    expect(readView(scroller, rows)).toEqual({ top: 100, height: 198, scale: 0.5 });
  });

  it('takes the height of the rows it is given, as a browser tells a long one in six digits', () => {
    const rows = put(document.createElement('div'), new DOMRect(0, -2_800_000, 100, 2_800_028), 0);
    rows.style.height = '2.80003e+06px';
    const scroller = put(document.createElement('div'), new DOMRect(0, 0, 100, 280), 280);
    expect(readView(scroller, rows, 2_800_028)).toEqual({ top: 2_800_000, height: 280, scale: 1 });
    expect(readView(scroller, rows).top).not.toBe(2_800_000);
  });

  it('takes the window for the page', () => {
    const rows = put(document.createElement('div'), new DOMRect(0, -300, 100, 1000), 1000);
    rows.style.height = '1000px';
    const page = put(document.createElement('div'), new DOMRect(0, -400, 100, 2000), 700);
    // jsdom has no scrollingElement
    Object.defineProperty(document, 'scrollingElement', { value: page, configurable: true });
    expect(readView(page, rows)).toEqual({ top: 300, height: 700, scale: 1 });
  });
});
