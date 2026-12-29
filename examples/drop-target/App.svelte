<script lang="ts">
  import Upload from '@lucide/svelte/icons/upload';
  import { Button, DropTarget, FileInput, Icon, Text } from '@sakuzu/kata/svelte';
  import Case from '../_shared/Case.svelte';
  import Example from '../_shared/Example.svelte';

  let over = $state(false);
  let picker = $state<FileInput>();
  let names = $state<string[]>([]);
  const add = (files: File[]) => (names = files.map((f) => f.name));
</script>

<Example>
  <Case label="Drag files over it: the line turns blue and the surface raise; the button chooses them with a FileInput">
    <div
      role="region"
      aria-label="Drop files"
      ondragover={(e) => {
        e.preventDefault();
        over = true;
      }}
      ondragleave={() => (over = false)}
      ondrop={(e) => {
        e.preventDefault();
        over = false;
        add([...(e.dataTransfer?.files ?? [])]);
      }}
    >
      <DropTarget {over}>
        <Icon name={Upload} />
        <Text as="span">Drop files here</Text>
        <Button onclick={() => picker?.pick()}>Choose files</Button>
      </DropTarget>
    </div>
    <FileInput bind:this={picker} multiple onpick={add} />
    <Text role="caption" muted>{names.length > 0 ? names.join(', ') : 'No files yet'}</Text>
  </Case>
  <Case label="over">
    <DropTarget over>
      <Icon name={Upload} />
      <Text as="span">Release to add the files</Text>
    </DropTarget>
  </Case>
</Example>
