// virtualRows: which rows of a long list are drawn, and where. The list is as tall as all its rows,
// and only the rows in the visible part of its scroller, and some before and after, are in the
// DOM, each one at its own place.
//
// Most rows have one height, the normal one, so the place of a row is its position times that
// height, plus what the taller rows before it add. The taller rows are few and are kept by id
// (RowHeights). A layout (layoutOf) is the places for one source and one set of heights, and is
// never changed: a new source or a new height makes a new one, and the difference between the two
// says how far to scroll so that what is seen stays where it is (keepPlace).
//
// What is read from the DOM is read by the functions at the end, which a test replaces.
import type { TreeSource } from './treeRows.js';

/** How many rows are drawn before and after the visible ones */
export const OVERSCAN = 4;
/** How many rows are taken as visible while the scroller has no height (before it is laid out) */
export const ROWS_UNSEEN = 50;
/** How many rows, those measured last, tell the normal height */
const COUNTED = 256;
/** The height of a row before one was measured */
const FIRST_GUESS = 28;

/** Where the rows are, in px down from the top of the first one */
export interface RowLayout {
  readonly count: number;
  /** The height of all the rows */
  readonly total: number;
  /** The top of the row at a position (count: the end of the last one) */
  top(i: number): number;
  height(i: number): number;
  /** The position of the row at y: the first one above the rows, the last one below them */
  at(y: number): number;
}

/** The heights of the rows: the normal one, and those of the rows of another height */
export interface Heights {
  readonly normal: number;
  readonly others: ReadonlyMap<string, number>;
}

export function layoutOf(source: TreeSource, { normal, others }: Heights): RowLayout {
  const count = source.count;
  const odd: { at: number; height: number }[] = [];
  for (const [id, height] of others) {
    const at = source.indexOf(id);
    if (at >= 0 && at < count) odd.push({ at, height });
  }
  odd.sort((a, b) => a.at - b.at);
  // What the rows of another height before each of them add
  const added = [0];
  for (const o of odd) added.push(added[added.length - 1] + o.height - normal);
  // How many of them are before a position
  const before = (i: number) => {
    let lo = 0;
    let hi = odd.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (odd[mid].at < i) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const top = (i: number) => i * normal + added[before(i)];
  const height = (i: number) => {
    const o = odd[before(i)];
    return o?.at === i ? o.height : normal;
  };
  return {
    count,
    total: top(count),
    top,
    height,
    at(y) {
      let lo = 0;
      let hi = Math.max(0, count - 1);
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (top(mid) <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    },
  };
}

// The last visible row
function lastSeen(layout: RowLayout, top: number, height: number): number {
  return height > 0 ? layout.at(top + height) : layout.at(top) + ROWS_UNSEEN - 1;
}

/** The rows to draw, [start, end), with the visible part of the scroller at top, height px tall */
export function rangeOf(
  layout: RowLayout,
  top: number,
  height: number,
  around = OVERSCAN,
): [number, number] {
  if (layout.count === 0) return [0, 0];
  const last = lastSeen(layout, top, height);
  return [Math.max(0, layout.at(top) - around), Math.min(layout.count, last + 1 + around)];
}

/**
 * The heights of the rows as they are measured. The normal height is the one most of the rows drawn
 * had, of those drawn lately. When every row of the normal height gets another one (a new text size), what was
 * counted is of no use, and the rows drawn now are counted alone.
 */
export class RowHeights {
  // The rows measured last, the latest at the end
  #recent = new Map<string, number>();
  // The rows in the DOM
  #drawn = new Map<string, number>();
  #others = new Map<string, number>();
  #normal = 0;

  get now(): Heights {
    return { normal: this.#normal || FIRST_GUESS, others: new Map(this.#others) };
  }

  /** The row is in the DOM and was measured */
  has(id: string): boolean {
    return this.#drawn.has(id);
  }

  /** Takes the heights of rows in the DOM; true when a height differs from what was known */
  measure(rows: Iterable<readonly [string, number]>): boolean {
    const normal = this.#normal;
    let changed = false;
    let lost = false;
    for (const [id, px] of rows) {
      // A row that is not laid out has no height
      if (!(px > 0)) continue;
      const height = Math.round(px * 100) / 100;
      const old = this.#drawn.get(id);
      if (old === height) continue;
      if (old !== undefined && old === this.#normal) lost = true;
      this.#drawn.set(id, height);
      this.#recent.delete(id);
      this.#recent.set(id, height);
      if ((this.#others.get(id) ?? this.#normal) !== height) changed = true;
    }
    if (lost && ![...this.#drawn.values()].includes(this.#normal)) {
      this.#recent = new Map(this.#drawn);
    }
    // Of the rows measured last, each one once
    for (const id of this.#recent.keys()) {
      if (this.#recent.size <= COUNTED) break;
      this.#recent.delete(id);
    }
    const counts = new Map<number, number>();
    for (const h of this.#recent.values()) counts.set(h, (counts.get(h) ?? 0) + 1);
    let most = counts.get(this.#normal) ?? 0;
    for (const [height, n] of counts) {
      if (n > most) {
        most = n;
        this.#normal = height;
      }
    }
    if (!changed && this.#normal === normal) return false;
    for (const [id, height] of this.#drawn) this.#others.set(id, height);
    for (const [id, height] of this.#others) if (height === this.#normal) this.#others.delete(id);
    return true;
  }

  /** The row left the DOM; its height is still known */
  leave(id: string): void {
    this.#drawn.delete(id);
  }
}

/** A row in the DOM: its position when it was drawn, its id and its parent */
export interface DrawnRow {
  at: number;
  id: string;
  parentId: string | null;
}

// The length of the longest run of growing numbers, not counting the ones between them
function longestRun(list: readonly number[]): number {
  // The least number that ends a run of each length
  const ends: number[] = [];
  for (const n of list) {
    const at = ends.findIndex((e) => e >= n);
    ends[at < 0 ? ends.length : at] = n;
  }
  return ends.length;
}

// The row with a parent that a drawn row is or is inside of, or undefined when it is in none. From
// the first one that is not drawn, the rows between them are those of the new source. When these
// lead to a drawn row again, what is between has gone into that one, and tells nothing
function childOf(
  parentId: string | null,
  d: DrawnRow,
  byId: ReadonlyMap<string, DrawnRow>,
  source: TreeSource,
): string | undefined {
  let at: { id: string; parentId: string | null } | undefined = d;
  let old = true;
  while (at && at.parentId !== parentId) {
    if (at.parentId === null) return undefined;
    const drawn = byId.get(at.parentId);
    if (drawn && !old) return undefined;
    old = !!drawn;
    at = drawn ?? rowOf(source, at.parentId);
  }
  return at?.id;
}

// The row of an id. While the source is behind its rows, another row may be in its place
function rowOf(source: TreeSource, id: string) {
  const at = source.indexOf(id);
  const row = at < 0 ? undefined : source.rows(at, at + 1)[0];
  return row?.id === id ? row : undefined;
}

// Whether a drawn row was itself moved among its siblings, rather than they: the siblings drawn are
// in their old order only without it. An open sibling counts once, however many of its rows are
// drawn, and one that has another parent now tells nothing. When all that is seen, from the top to
// the bottom of the visible part, is the row and what is inside it, it does not matter which one
// moved: what is seen stays in its place when the row is followed. That is known only when the first
// and the last row seen are both drawn
function wasMoved(
  drawn: readonly DrawnRow[],
  row: DrawnRow,
  first: number,
  last: number,
  source: TreeSource,
): boolean {
  const byId = new Map(drawn.map((d) => [d.id, d]));
  const siblings = new Set<string>();
  let alone = row.at === first && drawn.some((d) => d.at === last);
  for (const d of drawn) {
    const sibling = childOf(row.parentId, d, byId, source);
    if (sibling !== row.id && d.at > row.at && d.at <= last) alone = false;
    if (sibling !== undefined) siblings.add(sibling);
  }
  if (alone) return false;
  const order: { id: string; now: number }[] = [];
  for (const id of siblings) {
    if (id !== row.id && rowOf(source, id)?.parentId !== row.parentId) continue;
    order.push({ id, now: source.indexOf(id) });
  }
  const all = longestRun(order.map((o) => o.now));
  const others = longestRun(order.filter((o) => o.id !== row.id).map((o) => o.now));
  return others === all;
}

/**
 * Where the visible part starts in the new layout so that what is seen stays in its place, or null
 * when the scroller stays as it is. top is where it starts in the old one, and height is its height.
 *
 * It follows the row at the top of the visible part. It stays when that row is gone or was moved (it
 * has another parent, or it left its place among its siblings), and when the front of the
 * list is in sight, so that what comes in at the front is seen.
 */
export function keepPlace(
  old: { layout: RowLayout; drawn: readonly DrawnRow[] },
  layout: RowLayout,
  source: TreeSource,
  top: number,
  height: number,
): number | null {
  if (top <= 0 || old.layout.count === 0) return null;
  // The list is above the visible part: what comes after it stays
  if (top >= old.layout.total) return top + layout.total - old.layout.total;
  const at = old.layout.at(top);
  // The row there; the nearest one drawn when the scroller went on since the last drawing
  let row: DrawnRow | undefined;
  for (const d of old.drawn) if (!row || Math.abs(d.at - at) < Math.abs(row.at - at)) row = d;
  if (!row) return null;
  const now = source.indexOf(row.id);
  if (now < 0 || source.rows(now, now + 1)[0]?.parentId !== row.parentId) return null;
  // The last visible row; none when what comes after the list is in sight
  const last = top + height > old.layout.total ? Infinity : lastSeen(old.layout, top, height);
  if (wasMoved(old.drawn, row, at, last, source)) return null;
  return layout.top(now) + top - old.layout.top(row.at);
}

/** The visible part of the scroller, in the rows' own px */
export interface View {
  /** Where it starts, down from the top of the first row (negative above it) */
  top: number;
  height: number;
  /** The px of the window for one px of the rows (a scale or a zoom around the tree) */
  scale: number;
}

/**
 * Reads the visible part of the scroller. rows is the element that holds the rows, and own the height
 * it was given, which tells the scale. It is read from the element when it is not known: a browser
 * tells it in six digits, too few for a million px
 */
export function readView(
  scroller: HTMLElement,
  rows: HTMLElement,
  own = Number.parseFloat(rows.style.height),
): View {
  const box = rows.getBoundingClientRect();
  const scale = own > 0 && box.height > 0 ? box.height / own : 1;
  const page = scroller === document.scrollingElement;
  const top = page ? 0 : scroller.getBoundingClientRect().top + scroller.clientTop * scale;
  return { top: (top - box.top) / scale, height: scroller.clientHeight, scale };
}

/** The height of the element of a row, in its own px, whatever the scale around it */
export function readHeight(el: HTMLElement): number {
  return Number.parseFloat(getComputedStyle(el).height) || 0;
}

/** Calls back with the elements whose size changed; nothing where the browser cannot tell */
export function watchSizes(
  changed: (els: HTMLElement[]) => void,
): Pick<ResizeObserver, 'observe' | 'unobserve' | 'disconnect'> {
  if (typeof ResizeObserver === 'undefined')
    return { observe() {}, unobserve() {}, disconnect() {} };
  return new ResizeObserver((entries) => changed(entries.map((e) => e.target as HTMLElement)));
}
