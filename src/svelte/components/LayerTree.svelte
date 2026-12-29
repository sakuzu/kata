<script lang="ts" module>
  export type { TreeNode } from '../lib/treeRows.js';

  /** The keys held when a row was pressed: Shift (range) and ⌘ or Ctrl (toggle), and its id */
  export interface TreeSelectModifiers {
    range: boolean;
    toggle: boolean;
    /** The id of the row that was pressed */
    pressed: string;
  }

  /**
   * A node dropped in a new place: its new parent (null for the root) and its index there, among
   * the parent's children without the node. ref is the child of the parent it landed next to, and
   * side the side of it: before the first child, that child and above. ref is null, side above and
   * index 0 for a node dropped on the parent itself, and in an empty parent
   */
  export interface TreeMove {
    id: string;
    parentId: string | null;
    index: number;
    ref: string | null;
    side: 'above' | 'below';
  }
</script>

<script lang="ts">
  import '../styles/components.css';
  import type { Snippet } from 'svelte';
  import { flushSync, tick, untrack } from 'svelte';
  import type { MenuModel } from '../lib/menuModel.js';
  import { getMessages } from '../messages.js';
  import { type DragRows, staysPut, TreeDrag } from '../lib/treeDrag.js';
  import {
    nodeOf,
    sourceOfNodes,
    type TreeNode,
    type TreeRowData,
    type TreeSource,
  } from '../lib/treeRows.js';
  import {
    type DrawnRow,
    keepPlace,
    layoutOf,
    OVERSCAN,
    type RowLayout,
    RowHeights,
    rangeOf,
    readHeight,
    readView,
    watchSizes,
  } from '../lib/virtualRows.js';
  import Button from './Button.svelte';
  import DropLine from './DropLine.svelte';
  import Dropdown from './Dropdown.svelte';
  import Icon from './Icon.svelte';
  import InlineEdit from './InlineEdit.svelte';
  import Markbox from './Markbox.svelte';
  import MenuList from './MenuList.svelte';
  import SectionHeader from './SectionHeader.svelte';
  import Swatch from './Swatch.svelte';
  import Text from './Text.svelte';
  import Tree from './Tree.svelte';
  import TreeRow from './TreeRow.svelte';

  // LayerTree: the layers of a drawing and what they hold, as a tree: a Tree of TreeRows with a
  // head (a SectionHeader with the add menu). The nodes are data of one general shape (TreeNode);
  // the tree knows nothing of what a kind is. The application keeps the nodes, the selection and
  // the open groups, and applies what the tree reports.
  //
  // A row shows the node's mark and name, and on the right its actions, the eye and the lock (each
  // when its callback is given). row(node, name) draws the part before the actions for a kind of
  // its own, and renders name(node) where the name goes; actions(node) adds actions before the
  // eye, or after the lock with actionsAfter. subrows(node) draws what the application puts under
  // a row, before its children, from the column of the row's name: not a row, without a grip or
  // a selection. A press selects (Shift adds the range, ⌘ or Ctrl toggles), F2 or a double click
  // renames in place, and with onmove the rows are reordered by dragging: a node goes into any
  // open group, but a group keeps its depth unless allowNesting, so a group never enters another
  // group. A node may turn off its own eye, lock, dragging or selection (eye, lock, draggable,
  // selectable), disable its eye with a reason (eyeDisabled) and mark itself current.
  //
  // The rows are flat: one treeitem each, with its depth, its place among its siblings and their
  // number. A drag is the tree's own (lib/treeDrag): a mouse picks a row up anywhere but on its
  // buttons and fields, touch and a pen by its grip only (the rest of the row scrolls the page and
  // selects), and gripOnly asks for the grip with any pointer. The rows do not move while dragging;
  // a DropLine shows where the row would land, a container it would go into is outlined, and a copy
  // of the row follows the pointer.
  //
  // A tree of many rows is given as a source instead of nodes: the rows that show, read by position
  // (lib/treeRows). The source then holds which rows are selected and open, and a press reports the
  // row and the keys only. With scroller, the element that scrolls the tree, only the rows in
  // sight and some around them are in the DOM, each at its own place (lib/virtualRows); the row
  // with the focus, the one being renamed and the one being dragged stay in the DOM out of sight
  // too. What is seen stays in its place when rows come, go or change their height above it.
  //
  //   <LayerTree label="Layers" {nodes} bind:selected bind:expanded
  //     onvisible={show} onlock={lock} onrename={rename} onmove={move}
  //     addMenu={[{ id: 'layer', label: 'Layer' }]} onadd={add} />
  let {
    nodes,
    source,
    scroller,
    label,
    head = true,
    selected = $bindable([]),
    onselect,
    onpress,
    expanded = $bindable([]),
    onexpand,
    onvisible,
    onlock,
    onrename,
    onmove,
    allowNesting = false,
    canDrop,
    gripOnly = false,
    addMenu,
    onadd,
    addLabel,
    row,
    actions,
    actionsAfter = false,
    subrows,
  }: {
    /** The nodes at the root, in the order they show; this or source */
    nodes?: TreeNode[];
    /**
     * The rows that show, read by position, instead of nodes. Give a new one whenever the rows
     * change. selected and expanded are not used: the rows tell
     */
    source?: TreeSource;
    /**
     * The element around the tree that scrolls it. With it only the rows in sight are drawn;
     * without it all of them are. Show the tree once the element is there
     */
    scroller?: HTMLElement;
    /** The name of the tree, and the title of its head */
    label: string;
    /** Shows the head (the title and the add menu) */
    head?: boolean;
    /** The ids of the selected nodes */
    selected?: string[];
    /** Called with the new selection and the keys held */
    onselect?: (ids: string[], modifiers: TreeSelectModifiers) => void;
    /** Called with the id of a row that is not selectable (selectable: false) when it is pressed */
    onpress?: (id: string) => void;
    /** The ids of the open groups */
    expanded?: string[];
    /** Called when a group opens or closes */
    onexpand?: (id: string, open: boolean) => void;
    /** Shows the eye; called with the node's new visibility */
    onvisible?: (id: string, visible: boolean) => void;
    /** Shows the lock; called with the node's new state */
    onlock?: (id: string, locked: boolean) => void;
    /** Lets a name be changed in place; called with the new name */
    onrename?: (id: string, name: string) => void;
    /** Lets the rows be reordered by dragging; called after a drop */
    onmove?: (move: TreeMove) => void;
    /** A group may go into another group */
    allowNesting?: boolean;
    /** A rule of the application: whether a node may go into a parent (null for the root) */
    canDrop?: (node: TreeNode, parent: TreeNode | null) => boolean;
    /** Rows are picked up by their grip only, which always shows (screens without hover) */
    gripOnly?: boolean;
    /** The menu of the add button in the head */
    addMenu?: MenuModel[];
    /** Called with the id of the item of the add menu that was chosen */
    onadd?: (id: string) => void;
    /** The text of the add button ("Add" by default) */
    addLabel?: string;
    /** Draws the part of a row before its actions: the mark, name(node) and anything after it */
    row?: Snippet<[TreeNode, Snippet<[TreeNode]>]>;
    /** Actions of a row before the eye and the lock */
    actions?: Snippet<[TreeNode]>;
    /** Puts the actions after the eye and the lock */
    actionsAfter?: boolean;
    /** Draws what goes under a row and before its children: not a row (a snippet of the node) */
    subrows?: Snippet<[TreeNode]>;
  } = $props();

  const openSet = $derived(new Set(expanded));
  const selSet = $derived(new Set(selected));
  // The rows that show, in order, from the application's source or from the nodes. The children of
  // a closed group are not walked: the keys, the selection and a drop only reach the rows that show
  const src = $derived(source ?? sourceOfNodes(nodes ?? [], openSet, () => selSet));
  const rowAt = (i: number): TreeRowData | undefined =>
    i < 0 || i >= src.count ? undefined : src.rows(i, i + 1)[0];
  // The row of an id; undefined when the source gives another one in its place, for a change it has
  // not told of yet
  const at = (id: string) => {
    const row = rowAt(src.indexOf(id));
    return row?.id === id ? row : undefined;
  };
  const hasEnd = $derived(!!(onvisible || onlock || actions));

  let root = $state<HTMLElement>();
  let rowsEl = $state<HTMLElement>();

  // ---- The rows in the DOM ----
  const virtual = $derived(!!scroller);
  const heights = new RowHeights();
  let known = $state.raw(heights.now);
  const layout = $derived(virtual ? layoutOf(src, known) : null);
  // The visible part of the scroller, in the rows' px
  let viewTop = $state(0);
  let viewHeight = $state(0);
  // How many rows are drawn around the visible ones: none in a frame where the visible ones are all
  // new (a jump), so that it draws no more than what is seen. The others are drawn once a frame has
  // passed without a jump
  let around = $state(OVERSCAN);
  let jumped = false;
  const range = $derived(layout ? rangeOf(layout, viewTop, viewHeight, around) : [0, src.count]);
  // Numbers, so that the rows are read again only when one of them changes
  const start = $derived(range[0]);
  const end = $derived(range[1]);
  // The rows that stay in the DOM out of sight: the one with the focus, the one being renamed and
  // the one being dragged
  let focusId = $state<string | null>(null);
  let renaming = $state<string | null>(null);
  // Whether its name is being changed; it ends before the box is gone (endRename)
  let typing = $state(false);
  let draggingId = $state<string | null>(null);

  interface Drawn extends DrawnRow {
    row: TreeRowData;
  }
  const drawn = $derived.by(() => {
    const out: Drawn[] = src
      .rows(start, end)
      .map((row, i) => ({ at: start + i, id: row.id, parentId: row.parentId, row }));
    if (!virtual) return out;
    const ids = new Set(out.map((d) => d.id));
    for (const id of [focusId, renaming, draggingId]) {
      if (id === null || ids.has(id)) continue;
      const row = at(id);
      if (!row) continue;
      ids.add(id);
      out.push({ at: src.indexOf(id), id, parentId: row.parentId, row });
    }
    // In their order, so that the element of a row with the focus is not moved by scrolling
    return out.sort((a, b) => a.at - b.at);
  });

  // What is in the DOM now: the layout and the rows before a change
  let shown: { layout: RowLayout; drawn: Drawn[] } | null = null;
  // Where the visible part is to start once the rows of a new layout are in the DOM
  let wanted: number | null = null;

  // framed: in a frame of its own, the only one that draws the rows around again after a jump
  function look(framed = false) {
    if (!scroller || !rowsEl) return;
    const view = readView(scroller, rowsEl);
    const [from, to] = [start, end];
    viewTop = view.top;
    viewHeight = view.height;
    if (!layout) return;
    const [first, last] = rangeOf(layout, view.top, view.height, 0);
    if (first < last && (last <= from || first >= to)) {
      around = 0;
      jumped = true;
      later();
    } else if (framed && jumped) {
      jumped = false;
      later();
    } else if (framed) around = OVERSCAN;
  }

  // A row with the focus that a new source moves loses it, as its element is moved: it gets it back
  let held: HTMLElement | null = null;
  $effect.pre(() => {
    void src;
    const el = document.activeElement;
    held = el instanceof HTMLElement && untrack(() => rowsEl)?.contains(el) ? el : null;
  });
  $effect(() => {
    void drawn;
    if (held?.isConnected && document.activeElement === document.body)
      held.focus({ preventScroll: true });
    held = null;
  });

  // Before a new layout is drawn: where to scroll so that what is seen stays, and the rows there
  let placed: RowLayout | null = null;
  function place(next: RowLayout | null) {
    if (!next || next === placed || !shown || shown.layout === next || !scroller || !rowsEl) return;
    placed = next;
    const { top, height } = readView(scroller, rowsEl);
    wanted = keepPlace(shown, next, src, top, height);
    viewTop = wanted ?? top;
  }
  $effect.pre(() => {
    const next = layout;
    untrack(() => place(next));
  });
  // Once they are in the DOM: scroll there, and measure the rows that are new
  $effect(() => {
    const now = layout;
    const list = drawn;
    untrack(() => {
      if (!now || !scroller || !rowsEl) {
        shown = null;
        wanted = null;
        return;
      }
      // A height measured below may bring this effect again before the one above and before the
      // height of all the rows is in the DOM: without it the browser would not scroll so far
      place(now);
      const changed = shown?.layout !== now;
      if (changed) {
        rowsEl.style.height = `${now.total}px`;
        rowsEl.setAttribute('data-height', String(now.total));
      }
      shown = { layout: now, drawn: list };
      if (wanted !== null) {
        const by = wanted - readView(scroller, rowsEl).top;
        // A scroller may round where it is
        if (Math.abs(by) >= 1) scroller.scrollTop += by;
        wanted = null;
        look();
      } else if (changed && viewTop + viewHeight > now.total) {
        // The rows end before the bottom of the view: the browser may have scrolled back
        look();
      }
      const fresh: [string, number][] = [];
      for (const [id, el] of els) if (!heights.has(id)) fresh.push([id, readHeight(el)]);
      if (heights.measure(fresh)) known = heights.now;
    });
  });

  // The elements of the rows, by id, and the sizes that are watched. The sizes are watched from
  // the next frame, so that what a change of size draws is not told of in the same frame
  const els = new Map<string, HTMLElement>();
  const ids = new WeakMap<HTMLElement, string>();
  const unwatched = new Set<HTMLElement>();
  const rowSizes = watchSizes((changed) => {
    const rows: [string, number][] = [];
    for (const el of changed) {
      const id = ids.get(el);
      if (id !== undefined && els.get(id) === el) rows.push([id, readHeight(el)]);
    }
    if (!heights.measure(rows)) return;
    // The elements around the rows grow with them: they are watched again in the next frame
    viewSizes.disconnect();
    resized = true;
    known = heights.now;
    later();
  });
  const viewSizes = watchSizes(() => later());
  let resized = false;
  let frame = 0;
  function later() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      for (const el of unwatched) rowSizes.observe(el);
      unwatched.clear();
      if (resized) watchAround();
      look(true);
    });
  }
  // The scroller, what is between it and the rows, and what is above the rows in each of them now:
  // a change of their sizes may move the rows in the scroller
  function watchAround() {
    resized = false;
    if (!scroller) return;
    viewSizes.observe(scroller);
    for (let el: Element | null | undefined = rowsEl; el && el !== scroller; el = el.parentElement) {
      if (el !== rowsEl) viewSizes.observe(el);
      for (let up = el.previousElementSibling; up; up = up.previousElementSibling)
        viewSizes.observe(up);
    }
  }
  function seat(el: HTMLElement, id: string) {
    els.set(id, el);
    ids.set(el, id);
    unwatched.add(el);
    if (virtual) later();
    return {
      destroy() {
        rowSizes.unobserve(el);
        unwatched.delete(el);
        if (els.get(id) !== el) return;
        els.delete(id);
        heights.leave(id);
      },
    };
  }
  $effect(() => {
    const el = scroller;
    if (!el || !rowsEl) return;
    // The page's own scrolling is told to the window, not to the root element
    const target: EventTarget = el === document.scrollingElement ? window : el;
    // The tree keeps what is seen in its place itself; the browser would add its own scrolling
    const anchor = el.style.overflowAnchor;
    el.style.overflowAnchor = 'none';
    target.addEventListener('scroll', later, { passive: true });
    watchAround();
    untrack(() => {
      for (const row of els.values()) unwatched.add(row);
      look();
      later();
    });
    return () => {
      el.style.overflowAnchor = anchor;
      target.removeEventListener('scroll', later);
      viewSizes.disconnect();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
  });
  $effect(() => () => rowSizes.disconnect());

  function onfocusin(e: FocusEvent) {
    const item = (e.target as Element).closest('[data-row]')?.querySelector('[role="treeitem"]');
    focusId = item?.getAttribute('data-node') ?? null;
  }
  // The focus left the rows, and not only the window
  function onfocusout() {
    if (!rowsEl?.contains(document.activeElement)) focusId = null;
  }

  // Scrolls until the row at a position is in sight
  function reveal(i: number) {
    if (!layout || !scroller || !rowsEl) return;
    const view = readView(scroller, rowsEl);
    const over = layout.top(i) - view.top;
    const under = layout.top(i) + layout.height(i) - (view.top + view.height);
    if (over < 0) scroller.scrollTop += over;
    else if (under > 0) scroller.scrollTop += Math.min(under, over);
    look();
  }
  function focusRow(id: string) {
    if (virtual) {
      focusId = id;
      flushSync();
    }
    rowOf(id)?.focus({ preventScroll: virtual });
  }
  // Moves the focus to the row at a position, which may not be in the DOM yet
  function go(i: number) {
    const id = rowAt(i)?.id;
    if (id === undefined) return;
    if (virtual) {
      reveal(i);
      focusId = id;
      flushSync();
      // The rows drawn on the way may have another height than thought
      reveal(src.indexOf(id));
    }
    focusRow(id);
  }

  function setOpen(id: string, open: boolean) {
    if (source) {
      if (at(id)?.expanded !== open) onexpand?.(id, open);
      return;
    }
    if (open === openSet.has(id)) return;
    expanded = open ? [...expanded, id] : expanded.filter((x) => x !== id);
    onexpand?.(id, open);
  }

  // ---- Selection ----
  // The node a range starts from: the last one pressed without Shift
  let anchor: string | null = null;

  function pick(row: TreeRowData, e?: MouseEvent) {
    // A row that is not selectable is not selected by a press: the application is told of it
    if (row.selectable === false) {
      onpress?.(row.id);
      return;
    }
    const modifiers = {
      range: !!e?.shiftKey,
      toggle: !!(e?.metaKey || e?.ctrlKey),
      pressed: row.id,
    };
    // The application knows the selection of its source, and what the keys do to it
    if (source) {
      onselect?.([row.id], modifiers);
      return;
    }
    let ids: string[];
    const from = anchor ? src.indexOf(anchor) : -1;
    const to = src.indexOf(row.id);
    if (modifiers.range && from !== -1 && to !== -1) {
      ids = src
        .rows(Math.min(from, to), Math.max(from, to) + 1)
        .filter((r) => r.selectable !== false)
        .map((r) => r.id);
    } else if (modifiers.toggle) {
      ids = selSet.has(row.id) ? selected.filter((x) => x !== row.id) : [...selected, row.id];
      anchor = row.id;
    } else {
      ids = [row.id];
      anchor = row.id;
    }
    selected = ids;
    onselect?.(ids, modifiers);
  }

  // ---- Renaming ----
  function startRename(id: string) {
    if (!onrename) return;
    renaming = id;
    typing = true;
  }
  // The box is gone: with its row, or once the press that ended the edit is over, so that the rows
  // under it stay where they were pressed
  function endRename(id: string) {
    if (renaming !== id) return;
    renaming = null;
    // The focus returns to the row, unless it went somewhere else or the row or the tree is gone
    void tick().then(() => {
      if (!root || src.indexOf(id) < 0) return;
      if (document.activeElement && document.activeElement !== document.body) return;
      focusRow(id);
    });
  }
  // With the id as it is now: the node may be gone from the application's data by then
  const renameEnd = (id: string) => () => endRename(id);

  // ---- Keys ----
  function rowOf(id: string): HTMLElement | undefined {
    return root?.querySelector<HTMLElement>(
      `[role="treeitem"][data-node="${CSS.escape(id)}"] > [data-role="list-item"]`,
    ) ?? undefined;
  }

  // The up and down arrows, Home and End move between the rows; the right arrow goes into an open
  // group and the left one out to the parent (a row that opens or closes handles them first); F2
  // renames. Enter and Space press the row (ListItem).
  function onkeydown(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (!target.matches('[role="treeitem"] > [data-role="list-item"]')) return;
    const id = target.parentElement?.getAttribute('data-node');
    const i = id ? src.indexOf(id) : -1;
    const row = id ? at(id) : undefined;
    if (!row || e.defaultPrevented) return;
    const to = (next: number) => {
      e.preventDefault();
      go(next);
    };
    if (e.key === 'ArrowDown') to(i + 1);
    else if (e.key === 'ArrowUp') to(i - 1);
    else if (e.key === 'Home') to(0);
    else if (e.key === 'End') to(src.count - 1);
    else if (e.key === 'ArrowRight' && row.expanded && rowAt(i + 1)?.parentId === row.id) to(i + 1);
    else if (e.key === 'ArrowLeft' && row.parentId !== null) to(src.indexOf(row.parentId));
    else if (e.key === 'F2' && onrename) {
      e.preventDefault();
      startRename(row.id);
    }
  }
  function keys(node: HTMLElement) {
    node.addEventListener('keydown', onkeydown);
    return { destroy: () => node.removeEventListener('keydown', onkeydown) };
  }

  // ---- Dragging ----
  // Whether a node may go into a parent: never into itself or below it; a group keeps its depth
  // unless allowNesting; then the application's rule
  function allowed(id: string, parentId: string | null): boolean {
    const row = at(id);
    if (!row) return false;
    const parent = parentId === null ? undefined : at(parentId);
    if (parentId !== null && !parent?.expandable) return false;
    for (let p = parent; p; p = p.parentId === null ? undefined : at(p.parentId))
      if (p.id === id) return false;
    if (!allowNesting && row.expandable && (parent ? parent.depth + 1 : 0) !== row.depth)
      return false;
    return canDrop ? canDrop(nodeOf(row), parent ? nodeOf(parent) : null) : true;
  }

  // Where the drop of the dragged row (draggingId) would land, and the copy that follows the pointer
  let line = $state<{ y: number; depth: number } | null>(null);
  let intoId = $state<string | null>(null);
  // The copy is fixed to the window, out of the scroller's overflow. Where it is grabbed (dx, dy)
  let dragCopy: { el: HTMLElement; dx: number; dy: number } | null = null;
  // The left of the content of a row at depth 0, and the step of a depth, read when a drag starts
  let indentStep = 0;

  // The rows and their places, in the px of the window: from the layout, or from the elements when
  // all of them are in the DOM
  function dragRows(): DragRows {
    const rows = { count: src.count, row: rowAt, indexOf: (id: string) => src.indexOf(id) };
    const l = layout;
    if (l && scroller && rowsEl) {
      const { scale } = readView(scroller, rowsEl);
      return { ...rows, top: (i) => l.top(i) * scale, height: (i) => l.height(i) * scale };
    }
    const items = drawn.map((d) => els.get(d.id));
    const base = rowsEl?.getBoundingClientRect().top ?? 0;
    return {
      ...rows,
      top: (i) => (items[i]?.getBoundingClientRect().top ?? base) - base,
      height: (i) => items[i]?.getBoundingClientRect().height ?? 0,
    };
  }
  // Where the line above the row at a position is, in the rows' px
  function lineY(at: number): number {
    if (layout) return layout.top(at);
    const rows = dragRows();
    if (rows.count === 0) return 0;
    if (at < rows.count) return rows.top(at);
    return rows.top(rows.count - 1) + rows.height(rows.count - 1);
  }
  // The line is centred on its boundary. At the front and at the end it stays in the rows by half of
  // its square (gap-xs), so that it is seen whole and adds nothing to what the scroller scrolls
  function dropTop(y: number): string {
    const half = 'var(--kata-gap-xs) / 2';
    return `clamp(${half}, ${y}px, 100% - ${half})`;
  }
  // The nearest element around the tree that scrolls, for the scrolling near its edges; the
  // page's own scrolling above the body (a body with overflow-x hidden says auto, and does not)
  function scrollParent(): HTMLElement | null {
    for (
      let el = root?.parentElement;
      el && el !== document.body && el !== document.documentElement;
      el = el.parentElement
    ) {
      const y = getComputedStyle(el).overflowY;
      if ((y === 'auto' || y === 'scroll') && el.scrollHeight > el.clientHeight) return el;
    }
    // The body scrolls on its own only when the root element does not take its overflow
    const body = document.body;
    const y = getComputedStyle(body).overflowY;
    if (
      getComputedStyle(document.documentElement).overflowY !== 'visible' &&
      (y === 'auto' || y === 'scroll') &&
      body.scrollHeight > body.clientHeight
    )
      return body;
    return (document.scrollingElement as HTMLElement | null) ?? null;
  }

  const drag = new TreeDrag({
    pick(e) {
      if (!onmove || !rowsEl) return null;
      const t = e.target as Element;
      const item = t.closest<HTMLElement>('[data-sortable-item]');
      if (!item || !rowsEl.contains(item)) return null;
      const row = at(item.getAttribute('data-id') ?? '');
      if (!row || row.draggable === false) return null;
      // Not from the actions, a field, or what is under a row
      if (t.closest('button, input, textarea, select, [contenteditable="true"], [data-subrows]'))
        return null;
      // Touch and a pen pick a row up by its grip, and any pointer does with gripOnly
      if ((gripOnly || e.pointerType !== 'mouse') && !t.closest('[data-grip]')) return null;
      return row.id;
    },
    rows: dragRows,
    origin: () => {
      const box = rowsEl?.getBoundingClientRect();
      return { left: box?.left ?? 0, top: box?.top ?? 0 };
    },
    allowed,
    indent: (depth) => indentStep * (depth + 1),
    scroller: () => scroller ?? scrollParent(),
    // Not the row, which may leave the DOM
    capture: () => scroller ?? root ?? null,
    expand: (id) => setOpen(id, true),
    start(id, x, y) {
      draggingId = id;
      const first = rowsEl?.querySelector<HTMLElement>('[data-role="list-item"]');
      const pad = first ? Number.parseFloat(getComputedStyle(first).paddingLeft) : Number.NaN;
      indentStep = Number.isFinite(pad) && pad > 0 ? pad : 12;
      const el = els.get(id);
      if (!el) return;
      const box = el.getBoundingClientRect();
      const copy = el.cloneNode(true) as HTMLElement;
      // A picture of the row: nothing in it is found, focused or read
      for (const c of [copy, ...copy.querySelectorAll('*')]) {
        for (const a of ['id', 'role', 'tabindex', 'data-row', 'data-node', 'data-id'])
          c.removeAttribute(a);
        c.removeAttribute('data-sortable-item');
      }
      copy.setAttribute('aria-hidden', 'true');
      copy.inert = true;
      copy.setAttribute('data-drag-copy', '');
      // In CSS px, which a scale or a zoom around the tree does not change
      copy.style.width = `${el.offsetWidth || box.width}px`;
      copy.style.left = '0px';
      copy.style.top = '0px';
      // The inset of the rows, which the copy, out of their parent, would not have
      const inset = el.parentElement ? getComputedStyle(el.parentElement) : undefined;
      copy.style.setProperty('--kata-inset', inset?.getPropertyValue('--kata-inset') || null);
      root?.appendChild(copy);
      dragCopy = { el: copy, dx: x - box.left, dy: y - box.top };
      placeCopy(x, y);
    },
    move(target, x, y) {
      placeCopy(x, y);
      // The drag may have scrolled: the rows there are drawn in this frame, not in the next one
      look();
      intoId = target?.kind === 'into' ? (rowAt(target.at)?.id ?? null) : null;
      line = target?.kind === 'line' ? { y: lineY(target.at), depth: target.depth } : null;
    },
    end(id, target) {
      dragCopy?.el.remove();
      dragCopy = null;
      draggingId = null;
      line = null;
      intoId = null;
      const into = target?.parentId ?? null;
      if (!target || src.indexOf(id) < 0 || (into !== null && src.indexOf(into) < 0)) return;
      // Where the source cannot give the row or the parent (it is about to change), the target
      // stands as it was worked out
      const from = at(id);
      const known = from && (into === null || at(into));
      if (known && (staysPut(from, target) || !allowed(id, into))) return;
      onmove?.({
        id,
        parentId: target.parentId,
        index: target.index,
        ref: target.ref,
        side: target.side,
      });
    },
  });
  // Where the copy's box is against its left, top and width tells where its containing block is
  // and its scale: the window, or an ancestor with a transform or a zoom, which may move as the
  // list scrolls. The box is at c + k × left
  function placeCopy(x: number, y: number) {
    if (!dragCopy) return;
    const s = dragCopy.el.style;
    const box = dragCopy.el.getBoundingClientRect();
    const width = Number.parseFloat(s.width);
    const ratio = width > 0 ? box.width / width : 1;
    const k = ratio > 0 ? ratio : 1;
    const cx = box.left - k * (Number.parseFloat(s.left) || 0);
    const cy = box.top - k * (Number.parseFloat(s.top) || 0);
    s.left = `${(x - dragCopy.dx - cx) / k}px`;
    s.top = `${(y - dragCopy.dy - cy) / k}px`;
  }
  // The rows change while dragging (a group opened under the pointer): the drop is worked out again
  $effect(() => {
    void src;
    void layout;
    if (drag.active) void tick().then(() => drag.refresh());
  });
  $effect(() => () => drag.destroy());

  function onpointerdown(e: PointerEvent) {
    drag.down(e);
  }

  function rowProps(r: TreeRowData) {
    const drags = !!onmove && r.draggable !== false;
    const selectable = r.selectable !== false;
    return {
      depth: r.depth,
      expandable: r.expandable,
      ontoggle: (open: boolean) => setOpen(r.id, open),
      grip: drags,
      gripShow: gripOnly && drags,
      hidden: !r.visible,
      dimmed: r.dimmed,
      sel: selectable && r.selected,
      onclick: (e: MouseEvent) => pick(r, e),
      ondblclick: (e: MouseEvent) => {
        if (!(e.target as HTMLElement).closest('button')) startRename(r.id);
      },
      dragging: draggingId === r.id,
      'data-node': r.id,
      'data-sortable-item': '',
      'data-id': r.id,
      'data-kind': r.kind,
      'data-drop-into': intoId === r.id ? '' : undefined,
      'aria-setsize': r.siblings,
      'aria-posinset': r.index + 1,
      // A row that is not selectable has no aria-selected (this comes after the row's own)
      ...(selectable ? {} : { 'aria-selected': undefined }),
      'aria-current': r.current ? ('true' as const) : undefined,
      'data-fixed': !!onmove && r.draggable === false ? '' : undefined,
    };
  }
</script>

{#snippet name(node: TreeNode)}
  {#if renaming === node.id}
    <span class="rename">
      <InlineEdit
        value={node.name}
        placeholder={getMessages().rename}
        bind:editing={typing}
        onCommit={(v) => onrename?.(node.id, v)}
        onclose={renameEnd(node.id)}
      />
    </span>
  {:else}
    <Text clamp role={node.current ? 'label' : undefined}>{node.name}</Text>
  {/if}
{/snippet}

{#snippet mark(node: TreeNode)}
  {#if node.icon}
    <Markbox>
      {#if node.iconColor}
        <Swatch shape="icon" icon={node.icon} color={node.iconColor} />
      {:else}
        <Icon name={node.icon} />
      {/if}
    </Markbox>
  {/if}
{/snippet}

{#snippet body(node: TreeNode)}
  {#if row}
    {@render row(node, name)}
  {:else}
    {@render mark(node)}
    {@render name(node)}
  {/if}
{/snippet}

{#snippet tools(node: TreeNode)}
  {#if !actionsAfter}{@render actions?.(node)}{/if}
  {#if onvisible && node.eye !== false}
    <Button
      variant="ghost"
      icon
      aria-label={node.visible ? getMessages().hide : getMessages().show}
      data-keep={node.visible ? undefined : ''}
      disabled={!!node.eyeDisabled}
      tip={node.eyeDisabled || undefined}
      onclick={(e: MouseEvent) => {
        e.stopPropagation();
        onvisible?.(node.id, !node.visible);
      }}><Icon name={node.visible ? 'eye' : 'eye-off'} /></Button
    >
  {/if}
  {#if onlock && node.lock !== false}
    <Button
      variant="ghost"
      icon
      aria-label={node.locked ? getMessages().unlock : getMessages().lock}
      data-keep={node.locked ? '' : undefined}
      onclick={(e: MouseEvent) => {
        e.stopPropagation();
        onlock?.(node.id, !node.locked);
      }}><Icon name={node.locked ? 'lock' : 'lock-open'} /></Button
    >
  {/if}
  {#if actionsAfter}{@render actions?.(node)}{/if}
{/snippet}

{#snippet item({ row: r, at }: Drawn)}
  {@const node = nodeOf(r)}
  <!-- Whether the row is open is the source's to say: a press only asks for it -->
  <div
    class="item"
    role="none"
    data-row
    use:seat={r.id}
    style:top={layout ? `${layout.top(at)}px` : undefined}
  >
    {#if hasEnd}
      <TreeRow {...rowProps(r)} bind:expanded={() => r.expanded, () => {}}>
        {@render body(node)}
        {#snippet end()}{@render tools(node)}{/snippet}
      </TreeRow>
    {:else}
      <TreeRow {...rowProps(r)} bind:expanded={() => r.expanded, () => {}}>
        {@render body(node)}
      </TreeRow>
    {/if}
    {#if subrows}
      <div
        class="subrows"
        class:marked={!!node.icon && !row}
        data-subrows
        style:--kata-tree-depth={r.depth}
      >
        {@render subrows(node)}
      </div>
    {/if}
  </div>
{/snippet}

{#snippet add()}
  <Dropdown menu align="end" role="box">
    {#snippet trigger(toggle, open)}
      <Button leading="plus" aria-haspopup="menu" aria-expanded={open} onclick={toggle}
        >{addLabel ?? getMessages().add}</Button
      >
    {/snippet}
    {#snippet panel(close)}
      <MenuList items={addMenu ?? []} onselect={onadd} onclose={close} />
    {/snippet}
  </Dropdown>
{/snippet}

{#snippet tree()}
  <Tree {label}>
    <div
      class="rows"
      class:dragging={draggingId !== null}
      class:virtual
      style:height={layout ? `${layout.total}px` : undefined}
      data-height={layout?.total}
      role="none"
      bind:this={rowsEl}
      {onpointerdown}
      {onfocusin}
      {onfocusout}
    >
      {#each drawn as d (d.id)}
        {@render item(d)}
      {/each}
      {#if line}
        <div class="drop" style:top={dropTop(line.y)}><DropLine depth={line.depth} /></div>
      {/if}
    </div>
  </Tree>
{/snippet}

<div class="layer-tree" bind:this={root} use:keys>
  {#if head}
    <SectionHeader {label} flush actions={addMenu ? add : undefined}>{@render tree()}</SectionHeader>
  {:else}
    {@render tree()}
  {/if}
</div>

<style lang="scss">
  @use '../styles/kata' as *;

  // Only holds the tree; the distances belong to the SectionHeader and the rows
  .layer-tree,
  .item,
  .rows {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: none;
  }
  // What the application puts under a row: the width of the tree, indented as its row, with its
  // content in the column of the row's name (after the chevron's place and gap-sm, and the mark
  // and gap-sm when the row has one). A row the application redraws (row) starts its content
  // where the row's content starts
  .subrows {
    display: grid;
    grid-template-columns: h(icon-button) minmax(0, 1fr);
    column-gap: gap(sm);
    min-width: 0;
    flex: none;
    padding-left: calc(#{pad(md)} + var(--kata-tree-depth, 0) * #{pad(md)});
    padding-right: var(--kata-inset, #{pad(md)});
    // The rows take the inset, so what is under them takes none
    > :global(*) {
      grid-column: 2;
      --kata-inset: 0px;
    }
  }
  .subrows.marked {
    grid-template-columns: h(icon-button) h(icon) minmax(0, 1fr);
    > :global(*) {
      grid-column: 3;
    }
  }
  // The rows hold the line of a drop, placed over them
  .rows {
    position: relative;
  }
  // Only the rows in sight are there, each at its own place in the height of all of them
  .virtual > .item {
    position: absolute;
    left: 0;
    right: 0;
  }
  .rows.dragging {
    user-select: none;
    -webkit-user-select: none;
  }
  .drop {
    position: absolute;
    left: 0;
    right: 0;
    pointer-events: none;
  }
  // The copy of the dragged row, which follows the pointer. Fixed to the window, it adds nothing to
  // what the scroller around the tree scrolls
  .layer-tree > :global([data-drag-copy]) {
    position: fixed;
    z-index: z(floating);
    pointer-events: none;
    @include surface(panel);
    border: bw() solid color(line-strong);
  }
  // The input of a rename takes the width of the name
  .rename {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
  }
</style>
