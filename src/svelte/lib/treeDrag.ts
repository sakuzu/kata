// treeDrag: reordering the rows of a LayerTree by dragging, with Pointer Events. The rows are not
// moved while dragging; the place where the dragged row would land is worked out from the
// pointer and the rows' positions, and shown by the tree.
//
// Two parts. The rules are functions of numbers, without the DOM: which row is under the pointer
// (rowAtY), where a drop lands (dropAt) and how fast the scroller moves near its edges
// (scrollStep). The pointer is followed by TreeDrag, which takes the events of the pointer and
// reads the rows, their positions and the scroller through the functions it is given; it tells
// the tree when a drag starts, moves, lands and ends.

/** A row as the rules of a drop read it */
export interface DragRow {
  id: string;
  /** The depth, from 0 */
  depth: number;
  /** The id of the parent row, or null at the root */
  parentId: string | null;
  /** Its place among the children of its parent, from 0, and their number */
  index: number;
  siblings: number;
  /** The row may have children (a container, even empty) */
  expandable: boolean;
  /** Its children show */
  expanded: boolean;
}

/** The rows in their order, and where each one is (in px, down from the top of the first row) */
export interface DragRows {
  readonly count: number;
  /** The row at a position, or undefined when there is none */
  row(i: number): DragRow | undefined;
  /** The position of the row of an id, or -1 */
  indexOf(id: string): number;
  /** The top of the row at a position */
  top(i: number): number;
  /** The height of the row at a position */
  height(i: number): number;
}

/** Where a drop lands */
export interface DropTarget {
  /** line: between two rows; into: in the container under the pointer, before its children */
  kind: 'line' | 'into';
  /** line: the position of the row the line is above (count: after the last row); into: the row */
  at: number;
  /** The new parent (null for the root) */
  parentId: string | null;
  /** The depth of the place: the depth of the new parent's children */
  depth: number;
  /** A child of the new parent next to the place, and on which side of it; null at its front */
  ref: string | null;
  side: 'above' | 'below';
  /** The place among the parent's children without the dragged row, from 0 */
  index: number;
}

/** The share of a row's height, at its top and at its bottom, that is the boundary there */
export const EDGE_SHARE = 0.25;
/** How far the pointer moves before a drag starts, by its kind: a mouse, and touch or a pen */
export const START_MOUSE = 10;
export const START_TOUCH = 4;
/** How long the pointer stays on a closed container before it opens (ms) */
export const SPRING_MS = 550;
/** The band at the top and the bottom of the scroller where it scrolls by itself (px) */
export const SCROLL_EDGE = 40;
/** The speed at the edge when the pointer has just arrived there (px per ms) */
export const SCROLL_BASE = 0.72;
/** How the speed grows with the time spent at the edge: base × min(1 + GROW × s², MAX) */
export const SCROLL_GROW = 4;
export const SCROLL_MAX = 150;

/** The position of the row at y, or -1 above the first row and count below the last */
export function rowAtY(rows: DragRows, y: number): number {
  const n = rows.count;
  if (n === 0 || y < rows.top(0)) return -1;
  if (y >= rows.top(n - 1) + rows.height(n - 1)) return n;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rows.top(mid) <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Where the dragged row lands with the pointer at x and y (y in the rows' coordinates). allowed
 * says whether the dragged row may go into a parent (null for the root); indent gives the left
 * edge of the content of a row at a depth. null when it may land nowhere.
 */
export function dropAt(
  rows: DragRows,
  drag: DragRow,
  x: number,
  y: number,
  allowed: (parentId: string | null) => boolean,
  indent: (depth: number) => number,
): DropTarget | null {
  const r = rowAtY(rows, y);
  let boundary: number;
  if (r < 0) boundary = 0;
  else if (r >= rows.count) boundary = rows.count;
  else {
    const row = rows.row(r);
    const top = rows.top(r);
    const h = rows.height(r);
    const share = h > 0 ? (y - top) / h : 0;
    if (share < EDGE_SHARE) boundary = r;
    else if (share > 1 - EDGE_SHARE) boundary = r + 1;
    else if (row?.expandable && allowed(row.id)) {
      return {
        kind: 'into',
        at: r,
        parentId: row.id,
        depth: row.depth + 1,
        ref: null,
        side: 'above',
        index: 0,
      };
    } else boundary = share < 0.5 ? r : r + 1;
  }
  return lineAt(rows, drag, boundary, x, allowed, indent);
}

// The parent a line between two rows puts the dragged row in, and its place there
function lineAt(
  rows: DragRows,
  drag: DragRow,
  boundary: number,
  x: number,
  allowed: (parentId: string | null) => boolean,
  indent: (depth: number) => number,
): DropTarget | null {
  const upper = boundary > 0 ? rows.row(boundary - 1) : undefined;
  const lower = boundary < rows.count ? rows.row(boundary) : undefined;
  const depthOf = (id: string | null) => (id === null ? -1 : (rowOf(rows, id)?.depth ?? -1));

  // The parents the line may mean: the parent of the row below (the row above, when it is an open
  // container and the row below is its child), and the containers around the row above out to the
  // root
  const ids: (string | null)[] = [];
  const add = (id: string | null) => {
    if (!ids.includes(id)) ids.push(id);
  };
  if (lower) add(lower.parentId);
  for (let p = upper; p; p = p.parentId === null ? undefined : rowOf(rows, p.parentId)) {
    add(p.parentId);
  }
  if (!upper && !lower) add(null);
  const candidates = ids
    .filter((id) => allowed(id))
    .map((id) => ({ id, depth: depthOf(id) }))
    .sort((a, b) => b.depth - a.depth);
  if (candidates.length === 0) return null;
  // The deepest one whose children start left of the pointer; else the shallowest
  const chosen =
    candidates.find((c) => x > indent(c.depth + 1)) ?? candidates[candidates.length - 1];

  let ref: DragRow | undefined;
  let side: 'above' | 'below' = 'above';
  if (lower && lower.parentId === chosen.id) ref = lower;
  else {
    for (let p = upper; p; p = p.parentId === null ? undefined : rowOf(rows, p.parentId)) {
      if (p.parentId === chosen.id) {
        ref = p;
        side = 'below';
        break;
      }
    }
  }
  let index = 0;
  if (ref) {
    index = side === 'above' ? ref.index : ref.index + 1;
    if (drag.parentId === chosen.id && drag.index < index) index--;
  }
  return {
    kind: 'line',
    at: boundary,
    parentId: chosen.id,
    depth: chosen.depth + 1,
    ref: ref?.id ?? null,
    side,
    index,
  };
}

function rowOf(rows: DragRows, id: string): DragRow | undefined {
  const i = rows.indexOf(id);
  return i < 0 ? undefined : rows.row(i);
}

/** Whether a drop leaves the dragged row where it was */
export function staysPut(drag: DragRow, target: DropTarget): boolean {
  return target.parentId === drag.parentId && target.index === drag.index;
}

/**
 * How far the scroller moves in ms milliseconds, with the pointer at y and the scroller's visible
 * part from top to bottom (all in the same coordinates), after dwell ms at the edge: negative up,
 * positive down, 0 away from the edges. The nearer the edge, the faster; the longer at the edge,
 * the faster.
 */
export function scrollStep(y: number, top: number, bottom: number, dwell: number, ms: number) {
  const band = Math.min(SCROLL_EDGE, (bottom - top) / 3);
  if (band <= 0) return 0;
  let dir = 0;
  let near = 0;
  if (y < top + band) {
    dir = -1;
    near = (top + band - y) / band;
  } else if (y > bottom - band) {
    dir = 1;
    near = (y - (bottom - band)) / band;
  }
  if (dir === 0) return 0;
  const s = dwell / 1000;
  const speed =
    SCROLL_BASE * Math.max(0.2, Math.min(1, near)) * Math.min(1 + SCROLL_GROW * s * s, SCROLL_MAX);
  return dir * speed * ms;
}

export interface TreeDragOptions {
  /** The id of the row a press picks up, or null when the press does not start a drag */
  pick(e: PointerEvent): string | null;
  /** The rows now, with their positions */
  rows(): DragRows;
  /** Where the top and the left of the first row are, in the window's coordinates */
  origin(): { left: number; top: number };
  /** Whether a row may go into a parent (null for the root) */
  allowed(id: string, parentId: string | null): boolean;
  /** The left edge of the content of a row at a depth, from the left of the rows */
  indent(depth: number): number;
  /** The element that scrolls with the rows, or null */
  scroller(): HTMLElement | null;
  /** The element that captures the pointer during a drag */
  capture(): Element | null;
  /** Opens a closed container */
  expand(id: string): void;
  /** A drag started from a row, with the pointer at x and y in the window */
  start(id: string, x: number, y: number): void;
  /** The pointer is at x and y in the window, and the drop would land at target */
  move(target: DropTarget | null, x: number, y: number): void;
  /** The drag ended: dropped at target, or canceled (null) */
  end(id: string, target: DropTarget | null): void;
}

/**
 * Follows the pointer from a press on a row to a drop. Give it the presses on the rows (down);
 * it listens to the window itself until the press ends. Call destroy when the tree goes.
 */
export class TreeDrag {
  #o: TreeDragOptions;
  #press: { id: string; pointerId: number; x: number; y: number; type: string } | null = null;
  #dragging = false;
  #drag: DragRow | null = null;
  #x = 0;
  #y = 0;
  #target: DropTarget | null = null;
  #spring: { id: string; timer: ReturnType<typeof setTimeout> } | null = null;
  #frame = 0;
  #last = 0;
  #dwell = 0;
  #scroller: HTMLElement | null = null;
  #scrollTarget: EventTarget | null = null;
  #captured: Element | null = null;

  constructor(options: TreeDragOptions) {
    this.#o = options;
  }

  /** A drag is going on */
  get active(): boolean {
    return this.#dragging;
  }

  /** A press on a row: a drag starts once the pointer has moved far enough */
  down(e: PointerEvent): void {
    if (this.#press || e.button !== 0 || !e.isPrimary) return;
    const id = this.#o.pick(e);
    if (id === null) return;
    this.#forgetRelease();
    this.#press = {
      id,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      type: e.pointerType,
    };
    window.addEventListener('pointermove', this.#onMove);
    window.addEventListener('pointerup', this.#onUp);
    window.addEventListener('pointercancel', this.#onCancel);
    // A press whose release is lost (a menu of the system opened, the window went) is forgotten
    window.addEventListener('contextmenu', this.#onMenu);
    window.addEventListener('blur', this.#onCancel);
    // No text is selected while pressing and dragging
    window.addEventListener('selectstart', this.#noDefault, true);
    // Nor does the browser drag an image, a link or selected text of the row in its own way, which
    // would take the pointer from this drag
    window.addEventListener('dragstart', this.#noDefault, true);
  }

  /** Ends a drag without a drop, and forgets a press */
  cancel(): void {
    this.#finish(false);
  }

  /** Ends everything, for good: the tree goes */
  destroy(): void {
    this.#finish(false);
    this.#forgetRelease();
    this.#stopEating();
  }

  /**
   * Works out the drop again at the last pointer position: the rows changed. A group that opened
   * may have made another element the one that scrolls
   */
  refresh(): void {
    if (!this.#dragging) return;
    this.#follow();
    this.#update();
    this.#autoScroll();
  }

  #onMove = (e: PointerEvent) => {
    const press = this.#press;
    if (!press || e.pointerId !== press.pointerId) return;
    // A mouse that moves with its button up has lost its release
    if (press.type === 'mouse' && (e.buttons & 1) === 0) {
      this.#finish(false);
      return;
    }
    this.#x = e.clientX;
    this.#y = e.clientY;
    if (!this.#dragging) {
      const far = press.type === 'mouse' ? START_MOUSE : START_TOUCH;
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) <= far) return;
      if (!this.#begin(press, e)) return;
    }
    this.#update();
    this.#autoScroll();
  };

  #onUp = (e: PointerEvent) => {
    if (!this.#press || e.pointerId !== this.#press.pointerId) return;
    this.#finish(this.#dragging, true);
  };

  #onCancel = (e: Event) => {
    if (e instanceof PointerEvent && this.#press && e.pointerId !== this.#press.pointerId) return;
    this.#finish(false);
  };

  // The menu of the system: a mouse that opens it loses its release; a finger or a pen held still
  // opens it too (a long press), and that is how a drag by the grip often starts, so it is kept shut
  #onMenu = (e: Event) => {
    // The menu of another pointer is not this press's (a key opens one with the id -1)
    const id = e instanceof PointerEvent ? e.pointerId : -1;
    if (id !== -1 && this.#press && id !== this.#press.pointerId) return;
    if (this.#press?.type === 'mouse') this.#finish(false);
    else if (this.#press) e.preventDefault();
  };

  #onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    this.#finish(false);
  };

  #onScroll = () => {
    if (this.#dragging) this.#update();
  };

  #noDefault = (e: Event) => e.preventDefault();

  // The click that follows a drag does not press the row it ends on. It is heard, once, on the
  // element that captures the pointer, which holds the rows: right after the release, or, when the
  // drag stopped with the button still down (Escape, the window went), after the release that
  // comes later
  #eater: { el: EventTarget; timer: ReturnType<typeof setTimeout> } | null = null;
  #release: { el: EventTarget; pointerId: number } | null = null;
  #eatClick = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    this.#stopEating();
  };
  #eatNextClick(el: EventTarget): void {
    this.#stopEating();
    el.addEventListener('click', this.#eatClick, true);
    this.#eater = { el, timer: setTimeout(() => this.#stopEating(), 0) };
  }
  #stopEating(): void {
    if (!this.#eater) return;
    this.#eater.el.removeEventListener('click', this.#eatClick, true);
    clearTimeout(this.#eater.timer);
    this.#eater = null;
  }
  #onLateUp = (e: PointerEvent) => {
    const wait = this.#release;
    if (!wait || e.pointerId !== wait.pointerId) return;
    this.#forgetRelease();
    this.#eatNextClick(wait.el);
  };
  #forgetRelease(): void {
    if (!this.#release) return;
    this.#release = null;
    window.removeEventListener('pointerup', this.#onLateUp, true);
    window.removeEventListener('pointerdown', this.#onLateDown, true);
  }
  // A new press before that release: the release was lost, and the next click is the new press's
  #onLateDown = () => this.#forgetRelease();

  #begin(press: { id: string; pointerId: number }, e: PointerEvent): boolean {
    const rows = this.#o.rows();
    const i = rows.indexOf(press.id);
    const drag = i < 0 ? undefined : rows.row(i);
    if (!drag) {
      this.#finish(false);
      return false;
    }
    this.#drag = drag;
    this.#dragging = true;
    this.#captured = this.#o.capture();
    try {
      (this.#captured as HTMLElement | null)?.setPointerCapture?.(press.pointerId);
    } catch {
      // The pointer is gone already; the window still hears it
    }
    this.#follow();
    window.addEventListener('keydown', this.#onKey, true);
    window.getSelection?.()?.removeAllRanges();
    this.#o.start(press.id, e.clientX, e.clientY);
    return true;
  }

  // The element that scrolls with the rows, and its scrolling
  #follow(): void {
    const el = this.#o.scroller();
    if (el === this.#scroller) return;
    this.#scrollTarget?.removeEventListener('scroll', this.#onScroll);
    this.#scroller = el;
    // It starts slowly, however long the pointer stayed at the edge of the one before
    this.#dwell = 0;
    this.#last = performance.now();
    // The page's own scrolling is told to the window, not to the root element
    this.#scrollTarget = el && el === document.scrollingElement ? window : el;
    this.#scrollTarget?.addEventListener('scroll', this.#onScroll);
  }

  #update(): void {
    const old = this.#drag;
    if (!old) return;
    const o = this.#o;
    const rows = o.rows();
    // The dragged row as it is now: rows may have come or gone before it
    const now = rows.indexOf(old.id);
    if (now < 0) {
      this.#finish(false);
      return;
    }
    // Another row, or none, where it or the parent of the last target is: the rows changed and are
    // about to be told of. The last target stands
    const drag = rows.row(now);
    const into = this.#target?.parentId ?? null;
    const at = into === null ? -1 : rows.indexOf(into);
    if (drag?.id !== old.id || (at >= 0 && rows.row(at)?.id !== into)) return;
    this.#drag = drag;
    const from = o.origin();
    const target = dropAt(
      rows,
      drag,
      this.#x - from.left,
      this.#y - from.top,
      (parentId) => o.allowed(drag.id, parentId),
      (depth) => o.indent(depth),
    );
    this.#target = target;
    this.#springOn(target, rows);
    o.move(target, this.#x, this.#y);
  }

  // A closed container under the pointer opens after a moment
  #springOn(target: DropTarget | null, rows: DragRows): void {
    const row = target?.kind === 'into' ? rows.row(target.at) : undefined;
    const id = row && !row.expanded ? row.id : null;
    if (this.#spring?.id === id) return;
    this.#springOff();
    if (id === null) return;
    this.#spring = {
      id,
      timer: setTimeout(() => {
        this.#spring = null;
        if (this.#dragging) this.#o.expand(id);
      }, SPRING_MS),
    };
  }

  #springOff(): void {
    if (this.#spring) clearTimeout(this.#spring.timer);
    this.#spring = null;
  }

  // Near the top or the bottom of the scroller, it scrolls each frame
  #autoScroll(): void {
    if (this.#frame || !this.#scroller) return;
    this.#last = performance.now();
    this.#dwell = 0;
    const step = (now: number) => {
      this.#frame = 0;
      const el = this.#scroller;
      if (!this.#dragging || !el) return;
      // The time of a frame may come before the time the pointer moved
      const ms = Math.max(0, Math.min(now - this.#last, 50));
      this.#last = now;
      const page = el === document.scrollingElement;
      const box = el.getBoundingClientRect();
      // Its part in the window, whose edges the pointer can reach
      const top = page ? 0 : Math.max(0, box.top);
      const bottom = page ? window.innerHeight : Math.min(window.innerHeight, box.bottom);
      // Away from the edges the scrolling stops; a frame of no time moves nothing but goes on
      const speed = scrollStep(this.#y, top, bottom, this.#dwell, 1);
      if (speed === 0) return;
      this.#dwell += ms;
      const before = el.scrollTop;
      el.scrollTop = before + speed * ms;
      if (el.scrollTop !== before) this.#update();
      // The update may have ended the drag (the dragged row went)
      if (!this.#dragging) return;
      this.#frame = requestAnimationFrame(step);
    };
    this.#frame = requestAnimationFrame(step);
  }

  #finish(drop: boolean, released = false): void {
    const press = this.#press;
    const dragged = this.#dragging;
    const target = this.#target;
    this.#press = null;
    this.#dragging = false;
    this.#drag = null;
    this.#target = null;
    this.#springOff();
    if (this.#frame) cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    window.removeEventListener('pointermove', this.#onMove);
    window.removeEventListener('pointerup', this.#onUp);
    window.removeEventListener('pointercancel', this.#onCancel);
    window.removeEventListener('contextmenu', this.#onMenu);
    window.removeEventListener('blur', this.#onCancel);
    window.removeEventListener('selectstart', this.#noDefault, true);
    window.removeEventListener('dragstart', this.#noDefault, true);
    window.removeEventListener('keydown', this.#onKey, true);
    this.#scrollTarget?.removeEventListener('scroll', this.#onScroll);
    this.#scrollTarget = null;
    this.#scroller = null;
    if (press && this.#captured) {
      try {
        (this.#captured as HTMLElement).releasePointerCapture?.(press.pointerId);
      } catch {
        // Released already
      }
    }
    const captured = this.#captured;
    this.#captured = null;
    if (!press || !dragged) return;
    if (captured) {
      if (released) this.#eatNextClick(captured);
      else {
        this.#forgetRelease();
        this.#release = { el: captured, pointerId: press.pointerId };
        window.addEventListener('pointerup', this.#onLateUp, true);
        window.addEventListener('pointerdown', this.#onLateDown, true);
      }
    }
    this.#o.end(press.id, drop ? target : null);
  }
}
