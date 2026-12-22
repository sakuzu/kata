// treeRows: the rows of a LayerTree, in their order, read by position. An application with many
// rows gives a TreeSource of its own, from which the tree reads only the rows it draws; the tree
// makes one of the same shape from its nodes (sourceOfNodes), so that it draws from one place.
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

/** One row of a TreeSource: a node without its children, and its place in the tree */
export interface TreeRowData extends Omit<TreeNode, 'children'> {
  /** The depth, from 0 */
  depth: number;
  /** The id of the parent row, or null at the root */
  parentId: string | null;
  /** The row opens (it has children, even none now) */
  expandable: boolean;
  /** Its children show */
  expanded: boolean;
  selected: boolean;
  /** Its place among the children of its parent, from 0, and their number */
  index: number;
  siblings: number;
  /** Shown faded: a container around it is hidden */
  dimmed: boolean;
}

/**
 * The rows that show, in their order, read by position. Give the tree a new one whenever the rows
 * change: it reads the rows it draws again.
 */
export interface TreeSource {
  /** The number of the rows */
  readonly count: number;
  /** The rows at [start, end), fewer when the source has fewer now */
  rows(start: number, end: number): TreeRowData[];
  /** The position of the row of an id, or -1 when it is not there */
  indexOf(id: string): number;
}

// The row of a node. Its fields are read from the node when they are asked for, so that a change
// of a name draws one row again, and not all of them
class NodeRow implements TreeRowData {
  constructor(
    readonly node: TreeNode,
    readonly depth: number,
    readonly parentId: string | null,
    readonly expanded: boolean,
    readonly index: number,
    readonly siblings: number,
    readonly dimmed: boolean,
    private readonly selection: () => ReadonlySet<string>,
  ) {}
  get id() {
    return this.node.id;
  }
  get kind() {
    return this.node.kind;
  }
  get name() {
    return this.node.name;
  }
  get icon() {
    return this.node.icon;
  }
  get iconColor() {
    return this.node.iconColor;
  }
  get visible() {
    return this.node.visible;
  }
  get locked() {
    return this.node.locked;
  }
  get eye() {
    return this.node.eye;
  }
  get lock() {
    return this.node.lock;
  }
  get draggable() {
    return this.node.draggable;
  }
  get selectable() {
    return this.node.selectable;
  }
  get eyeDisabled() {
    return this.node.eyeDisabled;
  }
  get current() {
    return this.node.current;
  }
  get data() {
    return this.node.data;
  }
  get expandable() {
    return !!this.node.children;
  }
  get selected() {
    return this.selection().has(this.node.id);
  }
}

/**
 * The rows that show of a tree of nodes. The children of a closed group are not read. selected is
 * asked when a row is drawn, so that a new selection does not walk the nodes again.
 */
export function sourceOfNodes(
  nodes: TreeNode[],
  expanded: ReadonlySet<string>,
  selected: () => ReadonlySet<string>,
): TreeSource {
  const all: NodeRow[] = [];
  const places = new Map<string, number>();
  const walk = (list: TreeNode[], parentId: string | null, depth: number, dimmed: boolean) => {
    list.forEach((node, i) => {
      const open = !!node.children && expanded.has(node.id);
      places.set(node.id, all.length);
      all.push(new NodeRow(node, depth, parentId, open, i, list.length, dimmed, selected));
      if (open && node.children) walk(node.children, node.id, depth + 1, dimmed || !node.visible);
    });
  };
  walk(nodes, null, 0, false);
  return {
    count: all.length,
    rows: (start, end) => all.slice(start, end),
    indexOf: (id) => places.get(id) ?? -1,
  };
}

/** What the application's snippets and rules get for a row: its node, or the row of its source */
export function nodeOf(row: TreeRowData): TreeNode {
  return row instanceof NodeRow ? row.node : row;
}
