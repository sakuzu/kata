<script lang="ts" module>
  import type { IconSource } from '../icons.js';

  /** One node of a LayerTree. A node with children (an array, even empty) is a group. */
  export interface TreeNode {
    id: string;
    /** What the node is, in the application's words; the tree only passes it back */
    kind: string;
    name: string;
    /** The mark before the name */
    icon?: IconSource;
    /** The color of the mark (a CSS color) */
    iconColor?: string;
    visible: boolean;
    locked: boolean;
    children?: TreeNode[];
    /** false shows no eye on this row; by default the eye shows when onvisible is given */
    eye?: boolean;
    /** false shows no lock on this row; by default the lock shows when onlock is given */
    lock?: boolean;
    /** false: the row is not picked up by dragging and shows no grip, even with gripOnly */
    draggable?: boolean;
    /**
     * false: a press does not select the row (it calls onpress) and it has no aria-selected; the
     * arrows still move
     */
    selectable?: boolean;
    /** The eye of this row cannot be pressed, and this text shows in its tooltip */
    eyeDisabled?: string;
    /** The row is the current one (where new things go): aria-current, and its name strong */
    current?: boolean;
    /** The application's own fields */
    data?: unknown;
  }

  /** The keys held when a row was pressed: Shift (range) and ⌘ or Ctrl (toggle), and its id */
  export interface TreeSelectModifiers {
    range: boolean;
    toggle: boolean;
    /** The id of the row that was pressed */
    pressed: string;
  }

  /**
   * A node dropped in a new place: its new parent (null for the root) and its index there, among
   * the parent's children without the node. ref is the child of the parent next to the place, the
   * place being on its side; null at the front of the parent (and in an empty one)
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
  import { tick } from 'svelte';
  import type { MenuModel } from '../lib/menuModel.js';
  import { getMessages } from '../messages.js';
  import { type DragRow, type DragRows, staysPut, TreeDrag } from '../lib/treeDrag.js';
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
  //   <LayerTree label="Layers" {nodes} bind:selected bind:expanded
  //     onvisible={show} onlock={lock} onrename={rename} onmove={move}
  //     addMenu={[{ id: 'layer', label: 'Layer' }]} onadd={add} />
  let {
    nodes,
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
    /** The nodes at the root, in the order they show */
    nodes: TreeNode[];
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

  /** A row that shows: its node, where it is in the tree, and whether a container around it hides */
  interface Shown {
    node: TreeNode;
    parent: TreeNode | null;
    depth: number;
    /** Its place among the children of its parent, and their number */
    index: number;
    siblings: number;
    parentHidden: boolean;
  }

  const openSet = $derived(new Set(expanded));
  // The rows that show, in order. The children of a closed group are not walked: the keys, the
  // selection and a drop only reach the rows that show
  const flat = $derived.by(() => {
    const out: Shown[] = [];
    const walk = (list: TreeNode[], parent: TreeNode | null, depth: number, hid: boolean) => {
      list.forEach((node, i) => {
        out.push({ node, parent, depth, index: i, siblings: list.length, parentHidden: hid });
        if (node.children && openSet.has(node.id))
          walk(node.children, node, depth + 1, hid || !node.visible);
      });
    };
    walk(nodes, null, 0, false);
    return out;
  });
  // The position of each row that shows
  const posOf = $derived(new Map(flat.map((r, i) => [r.node.id, i])));
  const at = (id: string) => {
    const i = posOf.get(id);
    return i === undefined ? undefined : flat[i];
  };
  const selSet = $derived(new Set(selected));
  // The ids of the rows that show, in order
  const shown = $derived(flat.map((r) => r.node.id));
  const hasEnd = $derived(!!(onvisible || onlock || actions));

  let root = $state<HTMLElement>();

  function setOpen(id: string, open: boolean) {
    if (open === openSet.has(id)) return;
    expanded = open ? [...expanded, id] : expanded.filter((x) => x !== id);
    onexpand?.(id, open);
  }

  // ---- Selection ----
  // The node a range starts from: the last one pressed without Shift
  let anchor: string | null = null;

  function pick(node: TreeNode, e?: MouseEvent) {
    // A row that is not selectable is not selected by a press: the application is told of it
    if (node.selectable === false) {
      onpress?.(node.id);
      return;
    }
    const modifiers = {
      range: !!e?.shiftKey,
      toggle: !!(e?.metaKey || e?.ctrlKey),
      pressed: node.id,
    };
    let ids: string[];
    const from = anchor ? shown.indexOf(anchor) : -1;
    const to = shown.indexOf(node.id);
    if (modifiers.range && from !== -1 && to !== -1) {
      ids = shown
        .slice(Math.min(from, to), Math.max(from, to) + 1)
        .filter((id) => at(id)?.node.selectable !== false);
    } else if (modifiers.toggle) {
      ids = selSet.has(node.id) ? selected.filter((x) => x !== node.id) : [...selected, node.id];
      anchor = node.id;
    } else {
      ids = [node.id];
      anchor = node.id;
    }
    selected = ids;
    onselect?.(ids, modifiers);
  }

  // ---- Renaming ----
  let renaming = $state<string | null>(null);

  function startRename(id: string) {
    if (onrename) renaming = id;
  }
  function endRename(id: string) {
    if (renaming !== id) return;
    renaming = null;
    // The focus returns to the row, unless it went somewhere else
    void tick().then(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      rowOf(id)?.focus();
    });
  }
  // ---- Keys ----
  function rows(): HTMLElement[] {
    if (!root) return [];
    return [...root.querySelectorAll<HTMLElement>('[role="treeitem"] > [data-role="list-item"]')];
  }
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
    const row = id ? at(id) : undefined;
    if (!row || e.defaultPrevented) return;
    const list = rows();
    const i = list.indexOf(target);
    const go = (el: HTMLElement | undefined) => {
      e.preventDefault();
      el?.focus();
    };
    if (e.key === 'ArrowDown') go(list[i + 1]);
    else if (e.key === 'ArrowUp') go(list[i - 1]);
    else if (e.key === 'Home') go(list[0]);
    else if (e.key === 'End') go(list[list.length - 1]);
    else if (e.key === 'ArrowRight' && row.node.children?.length && openSet.has(row.node.id))
      go(list[i + 1]);
    else if (e.key === 'ArrowLeft' && row.parent) go(rowOf(row.parent.id));
    else if (e.key === 'F2' && onrename) {
      e.preventDefault();
      startRename(row.node.id);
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
    const parent = parentId === null ? null : (at(parentId)?.node ?? null);
    if (parentId !== null && !parent?.children) return false;
    for (let p = parent; p; p = at(p.id)?.parent ?? null) if (p.id === id) return false;
    if (!allowNesting && row.node.children) {
      const depth = parent ? (at(parent.id)?.depth ?? 0) + 1 : 0;
      if (depth !== row.depth) return false;
    }
    return canDrop ? canDrop(row.node, parent) : true;
  }

  let rowsEl = $state<HTMLElement>();
  // The row being dragged, where its drop would land, and the copy that follows the pointer
  let draggingId = $state<string | null>(null);
  let line = $state<{ y: number; depth: number } | null>(null);
  let intoId = $state<string | null>(null);
  // The copy is fixed to the window, out of the scroller's overflow. Where it is grabbed (dx, dy)
  let dragCopy: { el: HTMLElement; dx: number; dy: number } | null = null;
  // The left of the content of a row at depth 0, and the step of a depth, read when a drag starts
  let indentStep = 0;

  // The elements of the rows, in order (a row with what is under it)
  const items = () =>
    rowsEl ? [...rowsEl.querySelectorAll<HTMLElement>(':scope > [data-row]')] : [];

  function dragRow(i: number): DragRow | undefined {
    const r = flat[i];
    if (!r) return undefined;
    return {
      id: r.node.id,
      depth: r.depth,
      parentId: r.parent?.id ?? null,
      index: r.index,
      siblings: r.siblings,
      expandable: !!r.node.children,
      expanded: openSet.has(r.node.id),
    };
  }
  function dragRows(): DragRows {
    const els = items();
    const base = rowsEl?.getBoundingClientRect().top ?? 0;
    return {
      count: flat.length,
      row: dragRow,
      indexOf: (id) => posOf.get(id) ?? -1,
      top: (i) => (els[i]?.getBoundingClientRect().top ?? base) - base,
      height: (i) => els[i]?.getBoundingClientRect().height ?? 0,
    };
  }
  function lineY(rows: DragRows, at: number): number {
    if (rows.count === 0) return 0;
    if (at < rows.count) return rows.top(at);
    return rows.top(rows.count - 1) + rows.height(rows.count - 1);
  }
  // The nearest element around the tree that may scroll, for the scrolling near its edges; the
  // page's own scrolling above the body (a body with overflow-x hidden says auto, and does not)
  function scrollParent(): HTMLElement | null {
    for (
      let el = root?.parentElement;
      el && el !== document.body && el !== document.documentElement;
      el = el.parentElement
    ) {
      const y = getComputedStyle(el).overflowY;
      if (y === 'auto' || y === 'scroll') return el;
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
      const node = at(item.getAttribute('data-id') ?? '')?.node;
      if (!node || node.draggable === false) return null;
      // Not from the actions, a field, or what is under a row
      if (t.closest('button, input, textarea, select, [contenteditable="true"], [data-subrows]'))
        return null;
      // Touch and a pen pick a row up by its grip, and any pointer does with gripOnly
      if ((gripOnly || e.pointerType !== 'mouse') && !t.closest('[data-grip]')) return null;
      return node.id;
    },
    rows: dragRows,
    origin: () => {
      const box = rowsEl?.getBoundingClientRect();
      return { left: box?.left ?? 0, top: box?.top ?? 0 };
    },
    allowed,
    indent: (depth) => indentStep * (depth + 1),
    scroller: scrollParent,
    capture: () => root ?? null,
    expand: (id) => setOpen(id, true),
    start(id, x, y) {
      draggingId = id;
      const first = rowsEl?.querySelector<HTMLElement>('[data-role="list-item"]');
      const pad = first ? Number.parseFloat(getComputedStyle(first).paddingLeft) : Number.NaN;
      indentStep = Number.isFinite(pad) && pad > 0 ? pad : 12;
      const el = items()[posOf.get(id) ?? -1];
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
      intoId = target?.kind === 'into' ? (flat[target.at]?.node.id ?? null) : null;
      line =
        target?.kind === 'line' ? { y: lineY(dragRows(), target.at), depth: target.depth } : null;
    },
    end(id, target) {
      dragCopy?.el.remove();
      dragCopy = null;
      draggingId = null;
      line = null;
      intoId = null;
      const row = at(id);
      if (!target || !row) return;
      const from = dragRow(posOf.get(id) ?? -1);
      if (!from || staysPut(from, target) || !allowed(id, target.parentId)) return;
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
    void flat;
    if (drag.active) void tick().then(() => drag.refresh());
  });
  $effect(() => () => drag.destroy());

  function onpointerdown(e: PointerEvent) {
    drag.down(e);
  }

  function rowProps(r: Shown) {
    const { node, depth, parentHidden } = r;
    const drags = !!onmove && node.draggable !== false;
    const selectable = node.selectable !== false;
    return {
      depth,
      expandable: !!node.children,
      expanded: openSet.has(node.id),
      ontoggle: (open: boolean) => setOpen(node.id, open),
      grip: drags,
      gripShow: gripOnly && drags,
      hidden: !node.visible,
      dimmed: parentHidden,
      sel: selectable && selSet.has(node.id),
      onclick: (e: MouseEvent) => pick(node, e),
      ondblclick: (e: MouseEvent) => {
        if (!(e.target as HTMLElement).closest('button')) startRename(node.id);
      },
      dragging: draggingId === node.id,
      'data-node': node.id,
      'data-sortable-item': '',
      'data-id': node.id,
      'data-kind': node.kind,
      'data-drop-into': intoId === node.id ? '' : undefined,
      'aria-setsize': r.siblings,
      'aria-posinset': r.index + 1,
      // A row that is not selectable has no aria-selected (this comes after the row's own)
      ...(selectable ? {} : { 'aria-selected': undefined }),
      'aria-current': node.current ? ('true' as const) : undefined,
      'data-fixed': !!onmove && node.draggable === false ? '' : undefined,
    };
  }
</script>

{#snippet name(node: TreeNode)}
  {#if renaming === node.id}
    <span class="rename">
      <InlineEdit
        value={node.name}
        placeholder={getMessages().rename}
        bind:editing={() => true, (v) => !v && endRename(node.id)}
        onCommit={(v) => onrename?.(node.id, v)}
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

{#snippet item(r: Shown)}
  <div class="item" role="none" data-row>
    {#if hasEnd}
      <TreeRow {...rowProps(r)}>
        {@render body(r.node)}
        {#snippet end()}{@render tools(r.node)}{/snippet}
      </TreeRow>
    {:else}
      <TreeRow {...rowProps(r)}>{@render body(r.node)}</TreeRow>
    {/if}
    {#if subrows}
      <div
        class="subrows"
        class:marked={!!r.node.icon && !row}
        data-subrows
        style:--kata-tree-depth={r.depth}
      >
        {@render subrows(r.node)}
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
      role="none"
      bind:this={rowsEl}
      {onpointerdown}
    >
      {#each flat as r (r.node.id)}
        {@render item(r)}
      {/each}
      {#if line}
        <div class="drop" style:top="{line.y}px"><DropLine depth={line.depth} /></div>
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
