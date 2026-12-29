# ColorPicker

ColorPicker is a board to pick one color.

## When to use

Use it to choose a color for something drawn. In the flow of a page or
a panel, the board draws its own surface and line; inside a surface that
already draws them, such as a [Popover](popover.md), pass `bare`. A
small set of named colors alone is a [ColorGrid](color-grid.md). The
fields show the value as hex, RGB or HSL, starting with `format`. The
names of the parts come from the [messages](README.md#messages)
(`color`, `close`, `hue`, `saturation`, `lightness`, `saturationValue`,
`saturationValueText`, `eyedropper`, `colorCode`, and the names of the
default colors).

## Props

| Prop | Default | Description |
| --- | --- | --- |
| `value` | `#E5484D` | The chosen color as #RRGGBB (bindable) |
| `swatches` | nine colors | The preset colors, `{ name, hex }[]` |
| `format` | `hex` | The format the fields start in: `hex`, `rgb` or `hsl` |
| `bare` | `false` | Keeps only its padding, for a slot with a surface |
| `title` | the `color` message | The title |
| `onpick` | | Called at each change with the color and its name |
| `oninput` | | Called with each color while it is dragged |
| `oncommit` | | Called once with the color settled on and its name |
| `onclose` | | Called by the close button, which shows without it too |

## Contract

The board is 15rem wide and never wider than its container, with pad-md
inside. It stacks, gap-sm apart, the title (h2) and a close button, a
[ColorGrid](color-grid.md), the plane of saturation and value, the strip
of hues with an eyedropper, and the fields with a [Select](select.md) of
the format. The plane and the strip follow the pointer and the arrow
keys; their knobs are the square of an icon with two edges, so they show
on any color. A press of the main button without Control starts a drag,
and a second pointer during it is left out. The eyedropper works
where the browser has the EyeDropper API, and closes with the board. An
invalid hex code is turned back to the current color. A `value` set from
outside, such as by an undo, shows at once and calls nothing; one set
during a drag waits for the release, and shows unless `oncommit` replaced
it. A `value` that is no hex code shows as it is in the hex field, over
black. Hand each color back at once: one that comes back late, after
newer ones, moves the board back to it until the last one comes.

The name of a color that is no preset is its hex. `onpick` comes at each
change of the color. Two others tell the colors of a drag from the one
settled on. `oninput` comes when a pointer presses the plane or the strip
and at each move until it lets go. `oncommit` comes once per choice: when
the pointer lets go (or is canceled), with the last of these colors
again, and at each preset, field, arrow key and use of the eyedropper. A
color picked one of these ways while the pointer is held is part of the
drag: it goes to `oninput`, and the release settles on the last color
under its hex. Use `oncommit` where applying a color is heavy, or where
each choice is one step to undo. A board taken away in the middle of a
drag tells no color settled on.

## Example

[ColorPicker](../../examples/color-picker/)
