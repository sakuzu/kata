<script lang="ts">
  import Layers from '@lucide/svelte/icons/layers';
  import {
    Button,
    LayerTree,
    Panel,
    Row,
    SectionHeader,
    Text,
    type TreeMove,
    type TreeRowData,
    type TreeSource,
  } from '@sakuzu/kata/svelte';
  import Case from '../_shared/Case.svelte';
  import Example from '../_shared/Example.svelte';
  import Surface from '../_shared/Surface.svelte';

  // The application's data: a layer of 10,000 shapes and a layer of a few
  const names = $state.raw(
    new Map<string, string>([
      ['shops', 'Shops'],
      ['notes', 'Notes'],
    ]),
  );
  const made = (n: number, from: number, name: string) =>
    Array.from({ length: n }, (_, i) => {
      const id = `${name.toLowerCase()}-${from + i}`;
      names.set(id, `${name} ${from + i}`);
      return id;
    });
  let layers = $state.raw([
    { id: 'shops', open: true, items: made(10000, 1, 'Shop') },
    { id: 'notes', open: true, items: made(3, 1, 'Note') },
  ]);
  let selected = $state.raw<ReadonlySet<string>>(new Set());
  let hidden = $state.raw<ReadonlySet<string>>(new Set());
  let added = 0;

  // The position of each row that shows. The tree asks for positions often, so they are looked up
  // instead of searched for; they change with the layers only, not with the selection
  const positions = $derived.by(() => {
    const found = new Map<string, number>();
    for (const l of layers) {
      found.set(l.id, found.size);
      if (l.open) for (const id of l.items) found.set(id, found.size);
    }
    return found;
  });

  // The rows that show, read by position: nothing is made for a row that is not drawn
  function sourceOf(): TreeSource {
    const list = layers;
    const chosen = selected;
    const off = hidden;
    const places = positions;
    const starts: number[] = [];
    let count = 0;
    for (const l of list) {
      starts.push(count);
      count += 1 + (l.open ? l.items.length : 0);
    }
    const row = (i: number): TreeRowData => {
      const k = starts.findLastIndex((s) => s <= i);
      const layer = list[k];
      const at = i - starts[k] - 1;
      const id = at < 0 ? layer.id : layer.items[at];
      return {
        id,
        kind: at < 0 ? 'layer' : 'shape',
        name: names.get(id) ?? id,
        icon: at < 0 ? Layers : 'point',
        iconColor: at < 0 ? undefined : '#3f9d5a',
        visible: !off.has(id),
        locked: false,
        depth: at < 0 ? 0 : 1,
        parentId: at < 0 ? null : layer.id,
        expandable: at < 0,
        expanded: at < 0 && layer.open,
        selected: chosen.has(id),
        index: at < 0 ? k : at,
        siblings: at < 0 ? list.length : layer.items.length,
        dimmed: at >= 0 && off.has(layer.id),
      };
    };
    return {
      count,
      rows: (start, end) =>
        Array.from({ length: Math.max(0, Math.min(end, count) - start) }, (_, i) => row(start + i)),
      indexOf: (id) => places.get(id) ?? -1,
    };
  }
  const source = $derived(sourceOf());

  // The first shape of a range: the last one pressed without Shift
  let anchor = '';
  function select(id: string, { range, toggle }: { range: boolean; toggle: boolean }) {
    const from = range ? source.indexOf(anchor) : -1;
    if (from >= 0) {
      const to = source.indexOf(id);
      const rows = source.rows(Math.min(from, to), Math.max(from, to) + 1);
      selected = new Set(rows.map((r) => r.id));
      return;
    }
    anchor = id;
    const next = new Set(toggle ? selected : []);
    if (!next.delete(id)) next.add(id);
    selected = next;
  }
  function move({ id, parentId, index }: TreeMove) {
    if (parentId === null) {
      const layer = layers.find((l) => l.id === id);
      if (!layer) return;
      const rest = layers.filter((l) => l !== layer);
      layers = [...rest.slice(0, index), layer, ...rest.slice(index)];
      return;
    }
    layers = layers.map((l) => {
      const items = l.items.filter((x) => x !== id);
      return l.id === parentId ? { ...l, items: items.toSpliced(index, 0, id) } : { ...l, items };
    });
  }
  function addInFront() {
    const ids = made(5, added + 1, 'New');
    added += 5;
    layers = layers.map((l) => (l.id === 'shops' ? { ...l, items: [...ids, ...l.items] } : l));
  }

  let scroller = $state<HTMLElement>();
</script>

<Example>
  <Case label="10,000 rows read by position (source): only the rows in sight are in the DOM (scroller)">
    <Surface width="22.5rem">
      <div class="frame">
        <Panel side="fill" label="Contents" bind:scroller>
          {#if scroller}
            <LayerTree
              label="Layers"
              {source}
              {scroller}
              onselect={([id], keys) => select(id, keys)}
              onexpand={(id, open) => {
                layers = layers.map((l) => (l.id === id ? { ...l, open } : l));
              }}
              onvisible={(id, visible) => {
                const next = new Set(hidden);
                if (visible) next.delete(id);
                else next.add(id);
                hidden = next;
              }}
              onrename={(id, name) => {
                names.set(id, name);
                layers = [...layers];
              }}
              canDrop={(node, parent) => (node.kind === 'shape') === (parent !== null)}
              onmove={move}
            >
              {#snippet subrows(node)}
                {#if node.id === 'shops' && selected.has('shops')}
                  <Text role="caption" muted>New shapes go into this layer.</Text>
                {/if}
              {/snippet}
            </LayerTree>
          {/if}
          <SectionHeader label="Background">
            <Text muted>What comes after the tree scrolls with it.</Text>
          </SectionHeader>
        </Panel>
      </div>
    </Surface>
    <Row gap="sm" wrap>
      <Button onclick={addInFront}>Add 5 in front</Button>
      <Text role="caption" muted>{selected.size} selected</Text>
    </Row>
  </Case>
</Example>

<style>
  /* The height the panel has in an application */
  .frame {
    display: flex;
    height: 25rem;
  }
</style>
