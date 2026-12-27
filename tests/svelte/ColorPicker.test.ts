import { fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ColorGrid from '../../src/svelte/components/ColorGrid.svelte';
import ColorPicker from '../../src/svelte/components/ColorPicker.svelte';
import { setMessages } from '../../src/svelte/messages.js';

/** Lets jsdom take a drag: no pointer capture, and a plane of 100 by 100 px at the corner */
function allowDrags() {
  HTMLElement.prototype.setPointerCapture = () => {};
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 100, 100),
  );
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
    await fireEvent.pointerMove(part, { clientX: 10, clientY: 10, buttons: 1 });
    expect(onpick).not.toHaveBeenCalled();
    await fireEvent.pointerDown(part, { clientX: 20, clientY: 20 });
    await fireEvent.pointerMove(part, { clientX: 40, clientY: 20, buttons: 1 });
    await fireEvent.pointerMove(part, { clientX: 60, clientY: 20, buttons: 1 });
    expect(onpick).toHaveBeenCalledTimes(3);
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent[end](part, { clientX: 60, clientY: 20 });
    expect(onpick).toHaveBeenCalledTimes(3);
    expect(oncommit.mock.calls).toEqual([onpick.mock.calls[2]]);
    expect(oninput.mock.calls).toEqual(onpick.mock.calls.map(([hex]) => [hex]));
    // The pointer holds nothing any more
    await fireEvent.pointerUp(part);
    await fireEvent.pointerMove(part, { clientX: 80, clientY: 20, buttons: 1 });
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
    await fireEvent.pointerMove(hue, { clientX: 0, buttons: 1 });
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

  it('closes the eyedropper with the board, and tells no color after it', async () => {
    let take: (color: { sRGBHex: string }) => void = () => {};
    const open = vi.fn(
      (_options: { signal: AbortSignal }) =>
        new Promise<{ sRGBHex: string }>((resolve) => {
          take = resolve;
        }),
    );
    vi.stubGlobal(
      'EyeDropper',
      class {
        open = open;
      },
    );
    const onpick = vi.fn();
    const { getByRole, unmount } = render(ColorPicker, { onpick });
    await fireEvent.click(getByRole('button', { name: 'Eyedropper' }));
    const { signal } = open.mock.calls[0][0];
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
    take({ sRGBHex: '#0a0b0c' });
    await tick();
    expect(onpick).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it.each(['Saturation and value', 'Hue'])(
    'drags with the main button alone, without Control (%s)',
    async (name) => {
      allowDrags();
      const onpick = vi.fn();
      const { getByRole } = render(ColorPicker, { value: '#FF0000', onpick });
      const part = getByRole('slider', { name });
      await fireEvent.pointerDown(part, { clientX: 20, clientY: 20, button: 2 });
      await fireEvent.pointerDown(part, { clientX: 20, clientY: 20, ctrlKey: true });
      await fireEvent.pointerMove(part, { clientX: 40, clientY: 20, buttons: 1 });
      expect(onpick).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['Saturation and value', 'Saturation and value'],
    ['Saturation and value', 'Hue'],
    ['Hue', 'Hue'],
    ['Hue', 'Saturation and value'],
  ])('follows the first of two pointers (%s, then %s)', async (a, b) => {
    allowDrags();
    const onpick = vi.fn();
    const oncommit = vi.fn();
    const { getByRole } = render(ColorPicker, { value: '#FF0000', onpick, oncommit });
    const first = getByRole('slider', { name: a });
    const second = getByRole('slider', { name: b });
    await fireEvent.pointerDown(first, { clientX: 20, clientY: 20, pointerId: 1 });
    await fireEvent.pointerDown(second, { clientX: 80, clientY: 80, pointerId: 2 });
    await fireEvent.pointerMove(second, { clientX: 70, clientY: 80, pointerId: 2, buttons: 1 });
    await fireEvent.pointerUp(second, { pointerId: 2 });
    expect(onpick).toHaveBeenCalledOnce();
    expect(oncommit).not.toHaveBeenCalled();
    await fireEvent.pointerMove(first, { clientX: 40, clientY: 20, pointerId: 1, buttons: 1 });
    await fireEvent.pointerUp(first, { pointerId: 1 });
    expect(onpick).toHaveBeenCalledTimes(2);
    expect(oncommit.mock.calls).toEqual([onpick.mock.calls[1]]);
  });

  describe.each(['Saturation and value', 'Hue'])(
    'a drag whose release never comes (%s)',
    (name) => {
      async function press() {
        allowDrags();
        const onpick = vi.fn();
        const oncommit = vi.fn();
        const { getByRole } = render(ColorPicker, { value: '#FF0000', onpick, oncommit });
        const part = getByRole('slider', { name });
        await fireEvent.pointerDown(part, { clientX: 20, clientY: 20, pointerId: 5 });
        return { getByRole, part, onpick, oncommit };
      }

      it('ends with the next press of its pointer', async () => {
        const { getByRole, onpick, oncommit } = await press();
        const other = name === 'Hue' ? 'Saturation and value' : 'Hue';
        await fireEvent.pointerDown(getByRole('slider', { name: other }), {
          clientX: 40,
          clientY: 40,
          pointerId: 5,
        });
        expect(onpick).toHaveBeenCalledTimes(2);
        expect(oncommit.mock.calls).toEqual([onpick.mock.calls[0]]);
        await fireEvent.pointerUp(document, { pointerId: 5 });
        expect(oncommit.mock.calls).toEqual(onpick.mock.calls);
      });

      it.each([
        // A part moved in the page is told on the document
        ['loses the capture', () => new PointerEvent('lostpointercapture', { pointerId: 5 })],
        ['is let go elsewhere', () => new PointerEvent('pointerup', { pointerId: 5 })],
        ['moves with the button up', () => new PointerEvent('pointermove', { pointerId: 5 })],
        [
          'moves with another button down',
          () => new PointerEvent('pointermove', { pointerId: 5, buttons: 2 }),
        ],
      ])('ends once its pointer %s', async (_, event) => {
        const { getByRole, part, onpick, oncommit } = await press();
        await fireEvent(document, event());
        expect(onpick).toHaveBeenCalledOnce();
        expect(oncommit.mock.calls).toEqual(onpick.mock.calls);
        // The same pointer passes over the part, and is let go there
        await fireEvent.pointerMove(part, { clientX: 60, clientY: 60, pointerId: 5 });
        await fireEvent.pointerUp(part, { pointerId: 5 });
        expect(onpick).toHaveBeenCalledOnce();
        expect(oncommit).toHaveBeenCalledOnce();
        await fireEvent.click(getByRole('radio', { name: 'Blue' }));
        expect(oncommit).toHaveBeenLastCalledWith('#2D7FF9', 'Blue');
        await fireEvent.pointerDown(part, { clientX: 20, clientY: 20, pointerId: 6 });
        await fireEvent.pointerUp(part, { pointerId: 6 });
        expect(onpick).toHaveBeenCalledTimes(3);
        expect(oncommit).toHaveBeenCalledTimes(3);
      });
    },
  );

  it('holds the pointer, and hears it where the page stops its events', async () => {
    allowDrags();
    const capture = vi.spyOn(HTMLElement.prototype, 'setPointerCapture');
    const onpick = vi.fn();
    const oncommit = vi.fn();
    const { container, getByRole } = render(ColorPicker, { value: '#FF0000', onpick, oncommit });
    for (const type of ['pointermove', 'pointerup', 'pointercancel', 'lostpointercapture'])
      container.addEventListener(type, (e) => e.stopPropagation());
    const plane = getByRole('slider', { name: 'Saturation and value' });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      onpick.mockClear();
      oncommit.mockClear();
      await fireEvent.pointerDown(plane, { clientX: 20, clientY: 20, pointerId: 3 });
      expect(capture).toHaveBeenLastCalledWith(3);
      expect(capture.mock.contexts.at(-1)).toBe(plane);
      await fireEvent.pointerMove(plane, { clientX: 40, clientY: 20, pointerId: 3, buttons: 1 });
      expect(onpick).toHaveBeenCalledTimes(2);
      await fireEvent(plane, new PointerEvent(end, { pointerId: 3, bubbles: true }));
      expect(oncommit.mock.calls).toEqual([onpick.mock.calls[1]]);
    }
  });

  it('keeps the drags of two boards apart, and tells nothing once taken away', async () => {
    allowDrags();
    const board = () => {
      const told = { onpick: vi.fn(), oncommit: vi.fn() };
      const { container, unmount } = render(ColorPicker, { value: '#FF0000', ...told });
      const plane = container.querySelector('[role="slider"]') as HTMLElement;
      return { ...told, plane, unmount };
    };
    const a = board();
    const b = board();
    await fireEvent.pointerDown(a.plane, { clientX: 20, clientY: 20, pointerId: 1 });
    await fireEvent.pointerDown(b.plane, { clientX: 20, clientY: 20, pointerId: 2 });
    a.unmount();
    for (const pointerId of [1, 2]) {
      await fireEvent.pointerMove(document, { clientX: 40, clientY: 20, pointerId, buttons: 1 });
      await fireEvent.pointerUp(document, { pointerId });
    }
    expect(a.onpick).toHaveBeenCalledOnce();
    expect(a.oncommit).not.toHaveBeenCalled();
    expect(b.onpick).toHaveBeenCalledTimes(2);
    expect(b.oncommit).toHaveBeenCalledOnce();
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
  it('shows a color set from outside, and keeps the format and the focus', async () => {
    const oncommit = vi.fn();
    const { getByRole, getByLabelText, rerender } = render(ColorPicker, {
      value: '#FF0000',
      format: 'rgb',
      oncommit,
    });
    const red = getByLabelText('R') as HTMLInputElement;
    red.focus();
    await rerender({ value: '#112233' });
    expect(red.value).toBe('17');
    expect(document.activeElement).toBe(red);
    expect(oncommit).not.toHaveBeenCalled();
    // The next color is built on it
    await fireEvent.change(red, { target: { value: '255' } });
    expect(oncommit.mock.calls[0][0].toLowerCase()).toBe('#ff2233');
    // Its own color coming back moves nothing: white keeps the hue of the blue it came from
    const hue = getByRole('slider', { name: 'Hue' });
    await rerender({ value: '#FAFAFF' });
    await fireEvent.keyDown(getByRole('slider', { name: 'Saturation and value' }), {
      key: 'ArrowLeft',
    });
    expect(oncommit).toHaveBeenLastCalledWith('#FFFFFF', '#FFFFFF');
    expect(hue.getAttribute('aria-valuenow')).toBe('240');
  });

  it('shows a value that is no hex code as when it opens with it', async () => {
    const { getByRole, rerender } = render(ColorPicker, { value: '#2D7FF9' });
    const code = getByRole('textbox', { name: 'Color code' }) as HTMLInputElement;
    await rerender({ value: 'rgba(0,0,0,0.5)' });
    expect(code.value).toBe('rgba(0,0,0,0.5)');
    expect(getByRole('slider', { name: 'Hue' }).getAttribute('aria-valuenow')).toBe('0');
  });

  it('shows at the release a color set from outside during a drag, where nothing settles over it', async () => {
    allowDrags();
    const { getByRole, rerender } = render(ColorPicker, { value: '#FF0000', onpick: vi.fn() });
    const code = getByRole('textbox', { name: 'Color code' }) as HTMLInputElement;
    const plane = getByRole('slider', { name: 'Saturation and value' });
    await fireEvent.pointerDown(plane, { clientX: 20, clientY: 20 });
    const held = code.value;
    await rerender({ value: '#00FF00' });
    expect(code.value).toBe(held);
    await fireEvent.pointerUp(plane, { clientX: 20, clientY: 20 });
    expect(code.value).toBe('#00FF00');
  });

  it('settles a drag over a color set from outside, and shows the next one', async () => {
    allowDrags();
    const { getByRole, rerender } = render(ColorPicker, { value: '#FF0000' });
    const oncommit = vi.fn((value: string) => void rerender({ value }));
    await rerender({ oncommit });
    const code = getByRole('textbox', { name: 'Color code' }) as HTMLInputElement;
    const plane = getByRole('slider', { name: 'Saturation and value' });
    await fireEvent.pointerDown(plane, { clientX: 20, clientY: 20 });
    const held = code.value;
    await rerender({ value: '#00FF00' });
    expect(code.value).toBe(held);
    await fireEvent.pointerUp(plane, { clientX: 20, clientY: 20 });
    expect(oncommit).toHaveBeenCalledExactlyOnceWith(held, held);
    expect(code.value).toBe(held);
    await rerender({ value: '#00FF00' });
    expect(code.value).toBe('#00FF00');
  });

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
