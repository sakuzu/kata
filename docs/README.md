# kata

kata is the design system of sakuzu's drawing tools: a numeric scale
derived from the golden ratio, CSS tokens and Svelte components for
drawing applications on the web. Start with the
[Principles](principles.md) and the [Scale](scale.md), then use the
[Components](components/README.md) and the parts of the
[Workbench](workbench/README.md).

## Install

```sh
npm install @sakuzu/kata svelte
```

Import the stylesheet once, then the components where they are used. They
need Svelte 5.57 or later.

```svelte
<script>
  import '@sakuzu/kata';
  import { Button, Page, PageHeader, Stack, Text } from '@sakuzu/kata/svelte';
  let count = $state(0);
</script>

<Page>
  {#snippet head()}<PageHeader title="Drawings" />{/snippet}
  <Stack gap="md" align="start">
    <Text>{count} drawings</Text>
    <Button onclick={() => (count += 1)}>New drawing</Button>
  </Stack>
</Page>
```

Without Svelte, install `@sakuzu/kata` alone and use its CSS: import
`@sakuzu/kata`, or link `node_modules/@sakuzu/kata/dist/kata.css` from the
page, and write with the [tokens](tokens.md).

| Entry | Contents |
| --- | --- |
| `@sakuzu/kata` | The scale, the tokens and the base CSS |
| `@sakuzu/kata/tokens.css` | The scale and the tokens, no global rules |
| `@sakuzu/kata/base.css` | The base CSS alone (it needs the tokens) |
| `@sakuzu/kata/svelte` | The Svelte components (they need the tokens) |
| `@sakuzu/kata/svelte/styles/kata.scss` | The Sass functions and mixins |

A drawing application starts from the [Shell](workbench/shell.md), the
frame of the whole screen; [a workbench](patterns/workbench.md) shows it
with its parts.

## Chapters

Read the chapters in order; each one builds on the ones before it.

1. [Principles](principles.md). The six rules behind every value and
   component.
2. [Scale](scale.md). The single root φ, the steps, the seven sizes and the
   type roles, with their formulas and values.
3. [Tokens](tokens.md). The CSS custom properties for spacing, type, color
   and the rest, and the base CSS.
4. [Measuring](measuring.md). Where a distance starts and ends: the
   visible edge, the ink of text, padding and gaps.
5. [Layout](layout.md). Containers, stacks and rows, gaps, the three
   widths, and how a page is composed.
6. [Components](components/README.md). How to use the Svelte components,
   then one page per component: its props, its height, padding and states,
   and a live example.
7. [Workbench](workbench/README.md). One page per part of a drawing
   application: its boundary with the application, and a live example.
8. [Patterns](patterns/README.md). The shapes of screen that come back:
   a modal with a form, a menu, a list, a panel, a settings page and the
   workbench.
9. [Checks](checks.md). What the automated checks of the components
   measure and what they reject.
