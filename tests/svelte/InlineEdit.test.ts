import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { describe, expect, it, vi } from 'vitest';
import InlineEdit from '../../src/svelte/components/InlineEdit.svelte';

describe('InlineEdit', () => {
  it('offers the action when empty and the text with a pencil when it has a value', () => {
    const empty = render(InlineEdit, { placeholder: 'Add a description', onCommit: () => {} });
    expect(empty.container.querySelector('.add')?.textContent).toContain('Add a description');
    const named = render(InlineEdit, {
      value: 'Plan',
      placeholder: 'Add a name',
      onCommit: () => {},
    });
    expect(named.container.querySelector('.pen')).not.toBeNull();
  });

  it('shows the text alone when not editable, and nothing when empty', () => {
    const read = render(InlineEdit, {
      value: 'Plan',
      editable: false,
      placeholder: 'Name',
      onCommit: () => {},
    });
    expect(read.container.querySelector('button')).toBeNull();
    expect(read.container.textContent).toContain('Plan');
    const none = render(InlineEdit, { editable: false, placeholder: 'Name', onCommit: () => {} });
    expect(none.container.textContent?.trim()).toBe('');
  });

  it('commits a changed value with Enter, trimmed', async () => {
    const onCommit = vi.fn();
    const { getByRole } = render(InlineEdit, { value: 'Plan', placeholder: 'Name', onCommit });
    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    const input = getByRole('textbox', { name: 'Name' }) as HTMLInputElement;
    await fireEvent.input(input, { target: { value: '  Final plan ' } });
    await fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenCalledWith('Final plan');
  });

  it('does not commit an unchanged value or one restored with Escape', async () => {
    const onCommit = vi.fn();
    const { getByRole, container } = render(InlineEdit, {
      value: 'Plan',
      placeholder: 'Name',
      onCommit,
    });
    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    await fireEvent.keyDown(getByRole('textbox'), { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();

    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    const input = getByRole('textbox') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'Other' } });
    await fireEvent.keyDown(input, { key: 'Escape' });
    await fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Plan');
  });

  it('leaves a value that changed during an edit when nothing was typed', async () => {
    const onCommit = vi.fn();
    const props = { value: 'Plan', placeholder: 'Name', onCommit };
    const { getByRole, container, rerender } = render(InlineEdit, props);
    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    await rerender({ ...props, value: 'Remote plan' });
    await fireEvent.blur(getByRole('textbox'));
    expect(onCommit).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Remote plan');
  });

  it('leaves a value that changed during an edit when only spaces were typed around the text', async () => {
    const onCommit = vi.fn();
    const props = { value: 'Plan', placeholder: 'Name', onCommit };
    const { getByRole, rerender } = render(InlineEdit, props);
    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    await rerender({ ...props, value: 'Remote plan' });
    const input = getByRole('textbox');
    await fireEvent.input(input, { target: { value: 'Plan ' } });
    await fireEvent.blur(input);
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('adds a line with Enter when multiline, and commits with Ctrl+Enter', async () => {
    const onCommit = vi.fn();
    const { getByRole } = render(InlineEdit, {
      value: 'A',
      multiline: true,
      placeholder: 'Notes',
      onCommit,
    });
    await fireEvent.click(getByRole('button', { name: 'Notes' }));
    await tick();
    const area = getByRole('textbox') as HTMLTextAreaElement;
    await fireEvent.input(area, { target: { value: 'A\nB' } });
    await fireEvent.keyDown(area, { key: 'Enter' });
    expect(onCommit).not.toHaveBeenCalled();
    await fireEvent.keyDown(area, { key: 'Enter', ctrlKey: true });
    expect(onCommit).toHaveBeenCalledWith('A\nB');
  });

  it('calls onclose once when it is taken away while it is edited, and not when it is only read', async () => {
    const onclose = vi.fn();
    const props = { value: 'Plan', placeholder: 'Name', onCommit: vi.fn(), onclose };
    const read = render(InlineEdit, props);
    read.unmount();
    expect(onclose).not.toHaveBeenCalled();
    const edited = render(InlineEdit, props);
    await fireEvent.click(edited.getByRole('button', { name: 'Name' }));
    await tick();
    edited.unmount();
    await tick();
    expect(onclose).toHaveBeenCalledOnce();
  });

  it('keeps the box until the press that takes the focus away is over, and commits at once', async () => {
    const onCommit = vi.fn();
    const onclose = vi.fn();
    const { getByRole, queryByRole } = render(InlineEdit, {
      value: 'Plan',
      placeholder: 'Name',
      onCommit,
      onclose,
    });
    expect(onclose).not.toHaveBeenCalled();
    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    const input = getByRole('textbox') as HTMLInputElement;
    await fireEvent.input(input, { target: { value: 'Final plan' } });

    // As a browser delivers a press on something else: the focus goes between the two
    await fireEvent.mouseDown(document.body);
    await fireEvent.blur(input);
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('Final plan');
    expect(queryByRole('textbox')).toBe(input);

    // Nothing moves before the click, which follows the release in the same task
    await fireEvent.mouseUp(document.body);
    await fireEvent.click(document.body);
    expect(queryByRole('textbox')).toBe(input);
    expect(onclose).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(queryByRole('textbox')).toBeNull());
    expect(onclose).toHaveBeenCalledOnce();
    expect(getByRole('button', { name: 'Name' }).textContent).toContain('Final plan');
    expect(onCommit).toHaveBeenCalledOnce();
  });

  it('closes at once when the focus leaves without a press', async () => {
    const { getByRole, queryByRole } = render(InlineEdit, {
      value: 'Plan',
      placeholder: 'Name',
      onCommit: () => {},
    });
    await fireEvent.click(getByRole('button', { name: 'Name' }));
    await tick();
    // A press in the input itself is over before the focus leaves
    await fireEvent.mouseDown(getByRole('textbox'));
    await fireEvent.mouseUp(getByRole('textbox'));
    await new Promise((done) => setTimeout(done));
    await fireEvent.blur(getByRole('textbox'));
    expect(queryByRole('textbox')).toBeNull();
  });

  it.each(['drop', 'dragEnd', 'contextMenu'] as const)(
    'closes when the press ends with %s',
    async (end) => {
      const { getByRole, queryByRole } = render(InlineEdit, {
        value: 'Plan',
        placeholder: 'Name',
        onCommit: () => {},
      });
      await fireEvent.click(getByRole('button', { name: 'Name' }));
      await tick();
      await fireEvent.mouseDown(document.body);
      await fireEvent.blur(getByRole('textbox'));
      await fireEvent[end](document.body);
      await vi.waitFor(() => expect(queryByRole('textbox')).toBeNull());
    },
  );

  it('closes when the application ends the edit in a press that left the focus', async () => {
    const onCommit = vi.fn();
    const { getByRole, queryByRole, rerender } = render(InlineEdit, {
      value: 'Plan',
      placeholder: 'Name',
      editing: true,
      onCommit,
    });
    await tick();
    const input = getByRole('textbox') as HTMLInputElement;
    // Chrome gives a blur for an input taken away with the focus; jsdom gives none
    const box = input.parentElement as HTMLElement;
    vi.spyOn(box, 'remove').mockImplementation(() => {
      input.dispatchEvent(new FocusEvent('blur'));
      box.parentNode?.removeChild(box);
    });
    await fireEvent.mouseDown(document.body);
    await fireEvent.mouseUp(document.body);
    await rerender({ editing: false });
    await tick();
    expect(queryByRole('textbox')).toBeNull();
  });
});
