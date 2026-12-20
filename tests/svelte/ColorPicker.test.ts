import { fireEvent, render } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ColorGrid from '../../src/svelte/components/ColorGrid.svelte';
import ColorPicker from '../../src/svelte/components/ColorPicker.svelte';
import { setMessages } from '../../src/svelte/messages.js';

/** Lets jsdom take a drag: no pointer capture, and a plane of 100 by 100 px at the corner */
function allowDrags() {
  const { prototype } = HTMLElement;
  prototype.setPointerCapture = () => {};
  prototype.releasePointerCapture = () => {};
  vi.spyOn(prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100));
}

describe('ColorPicker', () => {
  afterEach(() => {
    setMessages({}, { reset: true });
    vi.restoreAllMocks();
  });

  it.each([
    ['let go', 'Saturation and value', 'pointerUp'],
    ['canceled', 'Saturation and value', 'pointerCancel'],
    ['let go', 'Hue', 'pointerUp'],
    ['canceled', 'Hue', 'pointerCancel'],
  ] as const)('tells the color settled on once a drag is %s (%s)', async (_how, name, end) => {
    allowDrags();
    const onpick = vi.fn();
    const oninput = vi.fn();
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#FF0000', onpick, oninput, oncommit });
    const part = getByRole('slider', { name });
    await fireEvent.pointerMove(part, { clientX: 10, clientY: 10 });
    expect(onpick).not.toHaveBeenCalled();
    await fireEvent.pointerDown(part, { clientX: 20, clientY: 20 });
    await fireEvent.pointerMove(part, { clientX: 40, clientY: 20 });
    await fireEvent.pointerMove(part, { clientX: 60, clientY: 20 });
    expect(onpick).toHaveBeenCalledTimes(3);
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent[end](part, { clientX: 60, clientY: 20 });
    expect(onpick).toHaveBeenCalledTimes(3);
    expect(oncommit.mock.calls).toEqual([onpick.mock.calls[2]]);
    expect(oninput.mock.calls).toEqual(onpick.mock.calls.map(([hex]) => [hex]));
    // The pointer holds nothing any more
    await fireEvent.pointerUp(part);
    await fireEvent.pointerMove(part, { clientX: 80, clientY: 20 });
    expect(oncommit).toHaveBeenCalledOnce();
    expect(onpick).toHaveBeenCalledTimes(3);
  });

  it('goes on with a drag whose press commits the code typed in the field', async () => {
    allowDrags();
    const oninput = vi.fn();
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#FFFFFF', oninput, oncommit });
    const hue = getByRole('slider', { name: 'Hue' });
    await fireEvent.pointerDown(hue, { clientX: 20 });
    // The press takes the focus from the field, whose change comes then
    await fireEvent.change(getByRole('textbox', { name: 'Color code' }), {
      target: { value: '#00FF00' },
    });
    await fireEvent.pointerMove(hue, { clientX: 0 });
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent.pointerUp(hue);
    expect(oninput.mock.calls).toEqual([['#FFFFFF'], ['#00FF00'], ['#FF0000']]);
    expect(oncommit.mock.calls).toEqual([['#FF0000', '#FF0000']]);
  });

  it('settles on a preset once when it is picked in the middle of a drag', async () => {
    allowDrags();
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#FF0000', oncommit });
    const plane = getByRole('slider', { name: 'Saturation and value' });
    await fireEvent.pointerDown(plane, { clientX: 20, clientY: 20 });
    await fireEvent.click(getByRole('radio', { name: 'Blue' }));
    await fireEvent.pointerUp(plane);
    expect(oncommit.mock.calls).toEqual([['#2D7FF9', '#2D7FF9']]);
  });

  it('settles on a color once both of two pointers have let go', async () => {
    allowDrags();
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#FF0000', oncommit });
    const plane = getByRole('slider', { name: 'Saturation and value' });
    const hue = getByRole('slider', { name: 'Hue' });
    await fireEvent.pointerDown(plane, { clientX: 20, clientY: 20 });
    await fireEvent.pointerDown(hue, { clientX: 40 });
    await fireEvent.pointerUp(hue);
    await fireEvent.pointerMove(plane, { clientX: 30, clientY: 20 });
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent.pointerUp(plane);
    expect(oncommit).toHaveBeenCalledOnce();
  });

  it('tells the color settled on at each preset, field and arrow key', async () => {
    const onpick = vi.fn();
    const oninput = vi.fn();
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#E5484D', onpick, oninput, oncommit });
    await fireEvent.click(getByRole('radio', { name: 'Blue' }));
    expect(oncommit).toHaveBeenLastCalledWith('#2D7FF9', 'Blue');
    await fireEvent.change(getByRole('textbox', { name: 'Color code' }), {
      target: { value: '#0f0' },
    });
    expect(oncommit).toHaveBeenLastCalledWith('#00FF00', '#00FF00');
    await fireEvent.keyDown(getByRole('slider', { name: 'Hue' }), { key: 'ArrowRight' });
    await fireEvent.keyDown(getByRole('slider', { name: 'Saturation and value' }), {
      key: 'ArrowDown',
    });
    expect(oncommit).toHaveBeenCalledTimes(4);
    expect(oncommit.mock.calls).toEqual(onpick.mock.calls);
    expect(oninput).not.toHaveBeenCalled();
  });

  it('tells the color the eyedropper takes, and nothing when it is canceled', async () => {
    const open = vi.fn().mockResolvedValueOnce({ sRGBHex: '#0a0b0c' });
    open.mockRejectedValueOnce(new Error('canceled'));
    vi.stubGlobal(
      'EyeDropper',
      class {
        open = open;
      },
    );
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { oncommit });
    const dropper = getByRole('button', { name: 'Eyedropper' });
    await fireEvent.click(dropper);
    await fireEvent.click(dropper);
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    expect(oncommit.mock.calls).toEqual([['#0A0B0C', '#0A0B0C']]);
    vi.unstubAllGlobals();
  });

  it('names its parts from the messages', () => {
    setMessages({ color: 'Farbe', close: 'Schließen' });
    const { getByRole, getAllByRole } = render(ColorPicker, {});
    expect(getByRole('heading', { name: 'Farbe' })).toBeTruthy();
    expect(getByRole('button', { name: 'Schließen' })).toBeTruthy();
    expect(getAllByRole('radio')).toHaveLength(9);
  });

  it('reports a preset with its name', async () => {
    const onpick = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#E5484D', onpick });
    const blue = getByRole('radio', { name: 'Blue' });
    await fireEvent.click(blue);
    expect(onpick).toHaveBeenCalledWith('#2D7FF9', 'Blue');
    expect(blue.getAttribute('aria-checked')).toBe('true');
  });

  it('takes a hex code and turns back an invalid one', async () => {
    const onpick = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#E5484D', onpick });
    const code = getByRole('textbox', { name: 'Color code' }) as HTMLInputElement;
    await fireEvent.change(code, { target: { value: '#0f0' } });
    expect(onpick).toHaveBeenLastCalledWith('#00FF00', '#00FF00');
    await fireEvent.change(code, { target: { value: 'green' } });
    expect(code.value).toBe('#00FF00');
    expect(onpick).toHaveBeenCalledTimes(1);
  });

  it('moves the hue with the arrow keys', async () => {
    const onpick = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#FF0000', onpick });
    const hue = getByRole('slider', { name: 'Hue' });
    await fireEvent.keyDown(hue, { key: 'ArrowRight' });
    expect(hue.getAttribute('aria-valuenow')).toBe('2');
    expect(onpick).toHaveBeenCalledOnce();
  });

  it('shows the fields of the RGB format', () => {
    const { getByRole } = render(ColorPicker, { value: '#102030', format: 'rgb' });
    expect((getByRole('spinbutton', { name: 'R' }) as HTMLInputElement).value).toBe('16');
    expect((getByRole('spinbutton', { name: 'B' }) as HTMLInputElement).value).toBe('48');
  });

  it('calls onclose from the close button', async () => {
    const onclose = vi.fn();
    const { getByRole } = render(ColorPicker, { onclose });
    await fireEvent.click(getByRole('button', { name: 'Close' }));
    expect(onclose).toHaveBeenCalledOnce();
  });
});

describe('ColorGrid', () => {
  it('marks the value without regard to case', () => {
    const { getAllByRole } = render(ColorGrid, {
      colors: [
        { hex: '#AA0000', name: 'Dark red' },
        { hex: '#00AA00', name: 'Dark green' },
      ],
      value: '#00aa00',
      label: 'Colors',
      onselect: () => {},
    });
    expect(getAllByRole('radio').map((r) => r.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
    ]);
  });
});
