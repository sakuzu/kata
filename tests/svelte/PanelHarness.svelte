<script lang="ts">
  import Panel from '../../src/svelte/components/Panel.svelte';

  // Tells the element the panel gives as its scroller
  let { onscroller }: { onscroller: (el: HTMLElement | undefined) => void } = $props();
  let scroller = $state<HTMLElement>();
  $effect(() => onscroller(scroller));
</script>

<Panel label="Contents" bind:scroller><p>Inside</p></Panel>
