<script lang="ts">
  import { Button, ColorPicker, Row, Text } from '@sakuzu/kata/svelte';
  import Case from '../_shared/Case.svelte';
  import Example from '../_shared/Example.svelte';
  import Surface from '../_shared/Surface.svelte';

  let value = $state('#2D7FF9');

  // One step to undo for each color settled on; the colors of a drag are only shown
  let fill = $state('#E5484D');
  let seen = $state('#E5484D');
  let before = $state.raw<string[]>([]);
  let open = $state(true);
  function settle(hex: string) {
    seen = hex;
    if (hex === fill) return;
    before = [...before, fill];
    fill = hex;
  }
  function undo() {
    fill = seen = before.at(-1) ?? fill;
    before = before.slice(0, -1);
  }
</script>

<Example>
  <Case label="In the content: the board draws its surface and line">
    <ColorPicker bind:value />
    <Text role="caption" muted>{value}</Text>
  </Case>
  <Case label="oninput and oncommit: the colors of a drag, and the one settled on, which is one step to undo; onclose">
    {#if open}
      <ColorPicker
        title="Fill"
        value={fill}
        oninput={(hex) => (seen = hex)}
        oncommit={settle}
        onclose={() => (open = false)}
      />
    {/if}
    <Row>
      <Button disabled={open} onclick={() => (open = true)}>Choose a color</Button>
      <Button disabled={before.length === 0} onclick={undo}>Undo</Button>
    </Row>
    <Text role="caption" muted>Under the pointer {seen}, settled on {fill}</Text>
  </Case>
  <Case label="The components of RGB">
    <ColorPicker value="#8A5CF6" format="rgb" />
  </Case>
  <Case label="bare, in a slot that draws the surface and the line">
    <Surface width="15rem"><ColorPicker value="#2E9E5B" format="hsl" bare title="Fill" /></Surface>
  </Case>
</Example>
