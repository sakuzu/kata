# LayerTree

LayerTree is the tree of the layers of a drawing and of what they hold,
with the eye, the lock, renaming in place, reordering by dragging and an
add menu.

## When to use

Use it in a panel beside the stage of a drawing application. The
application passes its layers, groups and items as nodes of one general
shape and keeps them: the tree reports what the person does, and the
application applies it to its data, from which the tree is drawn again.
The tree knows nothing of what a kind is; `row` draws a kind in its own
way. For a list with depth that is not a stack of layers, use a
[Tree](../components/tree.md) directly.

```svelte
<script lang="ts">
  import { LayerTree, type TreeMove, type TreeNode } from '@sakuzu/kata/svelte';

  let nodes = $state<TreeNode[]>([
    {
      id: 'l1', kind: 'layer', name: 'Sketch', visible: true, locked: false,
      children: [
        { id: 's1', kind: 'shape', name: 'River', visible: true, locked: false },
        { id: 's2', kind: 'shape', name: 'Pond', visible: true, locked: false },
      ],
    },
    {
      id: 'l2', kind: 'layer', name: 'Notes', visible: true, locked: false,
      children: [],
    },
  ]);
  let selected = $state<string[]>([]);
  let expanded = $state(['l1']);

  // The list a node is in
  function listOf(id: string, list = nodes): TreeNode[] | undefined {
    if (list.some((n) => n.id === id)) return list;
    for (const n of list) {
      const inner = n.children && listOf(id, n.children);
      if (inner) return inner;
    }
  }
  const find = (id: string) => listOf(id)?.find((n) => n.id === id);

  function show(id: string, visible: boolean) {
    const node = find(id);
    if (node) node.visible = visible;
  }
  function move({ id, parentId, index }: TreeMove) {
    const from = listOf(id);
    const to = parentId === null ? nodes : find(parentId)?.children;
    if (!from || !to) return;
    const [node] = from.splice(from.findIndex((n) => n.id === id), 1);
    to.splice(index, 0, node);
  }
</script>

<LayerTree label="Layers" {nodes} bind:selected bind:expanded
  onvisible={show} onmove={move}
  canDrop={(node, parent) => (node.kind === 'layer') === (parent === null)} />
```

`canDrop` here keeps the layers at the root and the shapes in a layer.

## The nodes

A `TreeNode` needs `id`, `kind`, `name`, `visible` and `locked`; the
other fields are optional.

| Field | Description |
| --- | --- |
| `id` | Unique in the tree |
| `kind` | What the node is, in the application's words |
| `name` | The name in the row |
| `icon` | The mark before the name (a name or a component) |
| `iconColor` | The color of the mark, a CSS color |
| `visible` | Shown; a hidden node dims its row and the rows below it |
| `locked` | Locked |
| `children` | The nodes inside; with it, even empty, the node is a group |
| `eye` | `false` shows no eye on this row |
| `lock` | `false` shows no lock on this row |
| `draggable` | `false`: the row is not dragged and shows no grip |
| `selectable` | `false`: a press does not select the row but calls `onpress` |
| `eyeDisabled` | The eye cannot be pressed; the text says why, in its tooltip |
| `current` | The row is the current one: `aria-current` and a strong name |
| `data` | The application's own fields, passed through |

## Props

| Prop | Default | Description |
| --- | --- | --- |
| `nodes` | | The nodes at the root, `TreeNode[]`; this or `source` |
| `source` | | The rows read by position, a `TreeSource` |
| `scroller` | | The element that scrolls the tree: draws the rows in sight |
| `label` | required | The name of the tree and the title of its head |
| `head` | `true` | Shows the head: the title and the add menu |
| `selected` | `[]` | The ids of the selected nodes (bindable) |
| `onselect` | | Called with `(ids, keys)`, `keys` a `TreeSelectModifiers` |
| `onpress` | | Called with the id of a pressed row that is not selectable |
| `expanded` | `[]` | The ids of the open groups (bindable) |
| `onexpand` | | Called with `(id, open)` |
| `onvisible` | | Shows the eye; called with `(id, visible)` |
| `onlock` | | Shows the lock; called with `(id, locked)` |
| `onrename` | | Lets a name change in place; called with `(id, name)` |
| `onmove` | | Lets the rows be dragged; called with a `TreeMove` |
| `allowNesting` | `false` | A group may go into another group |
| `canDrop` | | The application's rule: `(node, parent)` may drop |
| `gripOnly` | `false` | Any pointer takes a row by its grip, always shown |
| `addMenu` | | The menu of the add button in the head, `MenuModel[]` |
| `onadd` | | Called with the id of the chosen item of `addMenu` |
| `addLabel` | "Add" | The text of the add button |
| `row` | | Draws the part before the actions: `(node, name)` |
| `actions` | | Actions of a row before the eye and the lock: `(node)` |
| `actionsAfter` | `false` | Puts `actions` after the eye and the lock |
| `subrows` | | Draws what goes under a row, before its children: `(node)` |

## Many rows

For a tree of thousands of rows, give `source` instead of `nodes`, and
`scroller`. A `TreeSource` is the rows that show, in their order, read by
position:

| Member | Description |
| --- | --- |
| `count` | The number of the rows that show |
| `rows(start, end)` | The rows from `start` up to `end`, `TreeRowData[]` |
| `indexOf(id)` | The position of the row of an id, or -1 |

The rows inside a closed group do not show: `count` leaves them out,
`rows` skips them and `indexOf` gives -1 for them. The tree calls
`indexOf` often, once for each row it draws and at each move of a drag,
so with many rows look the position up in a `Map` instead of searching a
list.

A `TreeRowData` has the fields of a node but `children`, and its place in
the tree, in fields that are all required. The snippets and `canDrop` get
it where they get a node otherwise.

| Field | Description |
| --- | --- |
| `depth` | The depth, 0 at the root |
| `parentId` | The id of the parent, `null` at the root |
| `expandable` | The row is a group, even an empty one |
| `expanded` | The group is open |
| `selected` | The row is selected |
| `index` | The place among all the children of the parent, from 0 |
| `siblings` | The number of the children of the parent |
| `dimmed` | Any of the groups around the row is hidden |

```svelte
<script lang="ts">
  import {
    LayerTree, Panel, type TreeMove, type TreeRowData, type TreeSource,
  } from '@sakuzu/kata/svelte';

  let ids = $state.raw(Array.from({ length: 10000 }, (_, i) => `s${i + 1}`));
  let selected = $state.raw<ReadonlySet<string>>(new Set());
  let scroller = $state<HTMLElement>();

  function sourceOf(ids: string[], selected: ReadonlySet<string>): TreeSource {
    const places = new Map(ids.map((id, i) => [id, i]));
    const row = (id: string, index: number): TreeRowData => ({
      id, kind: 'shape', name: id, visible: true, locked: false,
      depth: 0, parentId: null, expandable: false, expanded: false,
      selected: selected.has(id), index, siblings: ids.length, dimmed: false,
    });
    return {
      count: ids.length,
      rows: (start, end) =>
        ids.slice(start, end).map((id, i) => row(id, start + i)),
      indexOf: (id) => places.get(id) ?? -1,
    };
  }
  const source = $derived(sourceOf(ids, selected));

  function move({ id, index }: TreeMove) {
    ids = ids.filter((x) => x !== id).toSpliced(index, 0, id);
  }
</script>

<div style="display: flex; height: 25rem">
  <Panel side="fill" label="Shapes" bind:scroller>
    {#if scroller}
      <LayerTree label="Shapes" {source} {scroller}
        onselect={([id]) => (selected = new Set([id]))} onmove={move} />
    {/if}
  </Panel>
</div>
```

The Panel scrolls when its height is limited: by a flex box with a height,
as here, or by a region of a [Shell](shell.md). The example with 10,000 rows
below has groups, a selection with Shift and ⌘ or Ctrl, and rows that are
hidden and renamed; [its source][rows] is a start for a source of your own.

Give a new source whenever the rows change; the tree then reads the rows
it draws again. The source holds the selection and which rows are open,
so `selected` and `expanded` are not used: a press calls `onselect` with
the id of the row pressed alone and the keys held, and the application
works out a range or adds the row; the chevron calls `onexpand`, and the
row opens when the source says so.

`scroller` is the element around the tree that scrolls it, such as the
one a [Panel](../components/panel.md) gives with `bind:scroller`. With it
only the rows in sight and four before and after them are in the DOM;
without it all of them are, so show the tree once the element is there.
The tree is as tall as all its rows, and what comes after it in the
scroller follows its last row. The row with the focus, the one being
renamed and the one being dragged stay in the DOM out of sight. The keys
move by position, and scroll to a row that is not in the DOM. `scroller`
works with `nodes` too.

Most rows are taken to have one height; a taller one (with subrows, or a
note under its name) is measured when it is drawn, and there should be
few of them. When rows come, go or change their height above what is
seen, the tree scrolls by as much, so that it stays in its place, and
turns the scroll anchoring of the browser off on the scroller. It does
not when the front of the tree is in sight, so that what comes in there
is seen, nor when the row at the top is gone or was itself moved.

## Contract

The tree is a [SectionHeader](../components/section-header.md) with
`flush`, the label in its head and the add button (a
[Dropdown](../components/dropdown.md) with a
[MenuList](menu-list.md) of `addMenu`) on its right, over a
[Tree](../components/tree.md) of [TreeRow](../components/tree-row.md)s
indented by depth; `head={false}` leaves the Tree alone. A row shows the
mark (the icon in a [Markbox](../components/markbox.md), drawn as a
[Swatch](../components/swatch.md) of `iconColor` when it has one) and the
name on one line with an ellipsis; `row` replaces them and renders
`name(node)` where the name goes, so that renaming still works. On the
right come `actions`, the eye and the lock (`actions` last with
`actionsAfter`), which show on hover and focus, and always when they
are not in their default state (hidden, locked). A hidden node dims its
row and its children's rows.

Each node can change its own row. `eye: false` and `lock: false` leave
out its eye and its lock. `eyeDisabled` disables the eye and shows its
text in the eye's [Tooltip](../components/tooltip.md), to say why the
node cannot be shown or hidden. `draggable: false` keeps the row in its
place: it shows no grip, even with `gripOnly`, and is never picked up,
while the rows around it still move. `selectable: false` makes a press
select nothing, takes the row out of a range made with Shift, and leaves
out its `aria-selected`; the arrows still move the focus to it, and a
press (or Enter and Space) calls `onpress` with its id, for a row that
does something of its own, such as showing the rest of a long group.
`current` marks the row where new things go: it has
`aria-current="true"` and its name is in the label role, at the same
size and with more weight.

`subrows(node)` draws what the application puts right under a row and
before its children, such as a line of settings of that node. It is not
a row: it spans the width of the tree, starts at the column of its
row's name, and has no grip and no selection; a press in it
neither selects nor starts a drag. Its distances are the application's.
When the `row` snippet redraws a row, a subrow starts where the row's
content starts.

A press selects the row alone; Shift adds the rows from the last one
pressed, and ⌘ or Ctrl adds or removes one row. `onselect` receives the
new selection, the keys held (`range` for Shift, `toggle` for ⌘ or
Ctrl) and the id of the row pressed (`pressed`); the application may
apply its own rule instead. Only the rows that show take part: the
children of a closed group are not read. The chevron opens and closes
a group. The up and down arrows, Home and End move between the rows;
the right arrow opens a group and then goes into it, the left one
closes it and then goes to the parent; Enter and Space press the row;
F2 or a double click renames it in place with an
[InlineEdit](../components/inline-edit.md): Enter keeps the name and
Escape restores it.

With `onmove`, the rows are reordered by dragging. The tree follows the
pointer itself, with Pointer Events. A mouse picks a row up anywhere but
on its buttons, its fields and its subrows, once it has moved 10px; a
smaller move is a click. A finger or a pen picks a row up by its grip
only, once it has moved 4px: the rest of the row scrolls the page with a
swipe and selects with a tap, and on a screen with a coarse pointer the
grip always shows. `gripOnly` asks for the grip with a mouse too.

The rows do not move while dragging. The row picked up is dimmed and a
copy of it follows the pointer; a [DropLine](../components/drop-line.md)
shows where it would land, at the depth of the place. The upper and the
lower quarter of a row are the boundaries above and below it; its middle
puts the node into it when it is a group that may take the node (the
group is outlined), and is the nearer boundary otherwise. At a boundary
between rows of different depths, the pointer across chooses the parent:
the deepest one whose children start left of the pointer, among the
parents that may take the node. A closed group under the pointer opens
after 550 ms. Near the top or the bottom of the element that scrolls the
tree, it scrolls, faster nearer the edge and the longer the pointer stays
there. Escape, a canceled pointer and the window losing the focus stop
the drag without a drop, and the click that ends a drag selects nothing.

A drop calls `onmove` with a `TreeMove`, `{ id, parentId, index, ref, side
}`: the node, its new parent (`null` at the root) and its index among the
children of that parent, counted without the node. `ref` is the child of the
parent it landed next to, and `side` says on which side of it, `above` or
`below`; before the first child, `ref` is that child and `side` is `above`.
A node dropped on a group itself goes to its front: `index` is 0, `ref` is
`null` and `side` is `above`. A closed group takes a drop in the same way
and stays closed, so an application that loads the children of a group when
it opens gets a move into one it has not loaded. `ref` is `null` in an empty
parent too. A drop where the node already is reports nothing. A group moves
with its children. A node without children goes into any group, and to the
root. A group keeps its depth unless `allowNesting`: it moves among its
siblings and into other parents at the same depth, and never enters another
group. No node goes into itself, and `canDrop` adds the application's own
rule. It is called for each place the pointer passes, so it answers at once
and changes nothing.

The rows are flat: each one is a `treeitem` with its `aria-level`,
`aria-posinset` and `aria-setsize`, and with `data-sortable-item`,
`data-id` and `data-kind`. No element holds the children of a group. The
messages are `hide`, `show`, `lock`, `unlock`, `rename` (the name of the
input) and `add`.

## Example

[LayerTree](../../examples/layer-tree/)

[LayerTree with 10,000 rows](../../examples/layer-tree-rows/)

[rows]: ../../examples/layer-tree-rows/App.svelte
