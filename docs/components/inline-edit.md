# InlineEdit

InlineEdit is text that is changed where it stands.

## When to use

Use it for a name or a description shown in a panel or a header, where a
field would be too heavy. Empty and editable, it shows the action "+
placeholder"; with a value, the text and a pencil; not editable, the text
alone (nothing when empty). Enter or leaving the field commits, and Escape
restores; with `multiline`, Enter adds a line and ⌘/Ctrl+Enter commits. When
the text is emptied, the application decides what takes its place. A name
entered in a form is a [TextInput](text-input.md) in a [Field](field.md).

## Props

| Prop | Default | Description |
| --- | --- | --- |
| `value` | `''` | The text (bindable) |
| `placeholder` | required | The action shown when empty |
| `onCommit` | required | Called with the changed text, trimmed |
| `editable` | `true` | `false` shows the text only |
| `title` | `false` | The size and weight of h2 |
| `multiline` | `false` | Several lines |
| `label` | | The accessible name (the placeholder by default) |
| `editing` | `false` | Being edited (bindable); `true` starts an edit |
| `onclose` | | Called when the box is gone, committed or not |

## Contract

Read, it is a control without a line or a surface: it is laid out as its
text and the pencil, as text is (its line box in a layout, trimmed at the
edge of a container and inside a control), without padding, so its edge
lines up with the text around it. The area that is pressed and the raise
surface that hover shows reach the control's height around it without taking
room, and hover turns the faint pencil muted. Edited, it is a control with a
blue-ink line and pad-sm at the sides, of the height its container declares,
so entering the edit makes it taller. The text of one line ends with an
ellipsis; several lines wrap, with the pencil centred on the ink of the
first line. The empty action is blue-ink, underlined on hover, laid out as
LinkAction is: its + sits in a seat, centred on the ink of the text, so its
first baseline is the text's and a `top` [Pair](pair.md) sets its name level
with the text ([a mark beside text](../measuring.md#a-mark-beside-text)).
Escape does not reach a panel or a modal around it. When `value` changes
during an edit, an edit that leaves the text as it was keeps the new value,
and a changed text replaces it. When a press elsewhere
ends the edit, the text is committed at once and the box keeps its place
until the press is over, so that what is pressed gets its click; `onclose`
tells when the box is gone, for a caller that puts something else in its
place. It is also called right after the InlineEdit was removed in the
middle of an edit; what the listener reads is as it is after the removal,
and an `editing` that is bound may still be `true`.

## Example

[InlineEdit](../../examples/inline-edit/)
