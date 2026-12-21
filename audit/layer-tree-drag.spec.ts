// The drag of LayerTree in a browser (Chromium), on the layer-tree example: a mouse picks a row up
// anywhere, and a finger picks it up by its grip only, so that a swipe on a row scrolls and a tap
// selects. The touch is Chromium's own input (CDP), through the gestures of the browser.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { dragWithMouse, idsOf } from './layer-tree-drag.js';

const tree = (page: Page) => page.getByRole('tree', { name: 'Layers' }).first();
const rowOf = (t: Locator, id: string) =>
  t.locator(`[role="treeitem"][data-id="${id}"] > [data-role="list-item"]`);

test('a mouse reorders the rows of a layer and moves a row into another layer', async ({
  page,
}) => {
  await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
  const t = tree(page);
  await expect
    .poll(() => idsOf(t))
    .toEqual([
      'sketch',
      'trees',
      'oak',
      'pine',
      'river',
      'pond',
      'notes',
      'to-pond',
      'reminder',
      'background',
    ]);
  // Pond onto the top of River: before it, in Sketch
  await dragWithMouse(page, rowOf(t, 'pond'), rowOf(t, 'river'), 0.1);
  await expect
    .poll(() => idsOf(t))
    .toEqual([
      'sketch',
      'trees',
      'oak',
      'pine',
      'pond',
      'river',
      'notes',
      'to-pond',
      'reminder',
      'background',
    ]);
  // River onto the top of the first note: into Notes
  await dragWithMouse(page, rowOf(t, 'river'), rowOf(t, 'to-pond'), 0.1);
  await expect
    .poll(() => idsOf(t))
    .toEqual([
      'sketch',
      'trees',
      'oak',
      'pine',
      'pond',
      'notes',
      'river',
      'to-pond',
      'reminder',
      'background',
    ]);
  // The click that ends a drag selects nothing: River, selected from the start, stays the only one
  await expect(t.locator('[role="treeitem"][aria-selected="true"]')).toHaveAttribute(
    'data-id',
    'river',
  );
});

test('held at the bottom edge, the page scrolls to the end of the list and stops there', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 360 });
  await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
  const t = tree(page);
  const from = await rowOf(t, 'oak').boundingBox();
  if (!from) throw new Error('no box');
  const end = () =>
    page.evaluate(() => {
      const el = document.scrollingElement as HTMLElement;
      return { top: el.scrollTop, max: el.scrollHeight - el.clientHeight };
    });
  const before = await end();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, 355, { steps: 12 });
  // The copy of the row, below the bottom edge, adds nothing to what the page scrolls
  await expect.poll(async () => (await end()).top).toBe(before.max);
  await page.waitForTimeout(800);
  const held = await end();
  expect(held.max).toBe(before.max);
  expect(held.top).toBe(before.max);
  await page.mouse.up();
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  async function touch(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      });
    return {
      async tap(x: number, y: number) {
        await send('touchStart', x, y);
        await send('touchEnd', x, y);
      },
      async drag(from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
        await send('touchStart', from.x, from.y);
        for (let i = 1; i <= steps; i++) {
          await send(
            'touchMove',
            from.x + ((to.x - from.x) * i) / steps,
            from.y + ((to.y - from.y) * i) / steps,
          );
          await page.waitForTimeout(16);
        }
        await send('touchEnd', to.x, to.y);
      },
    };
  }
  const centre = async (l: Locator) => {
    const b = await l.boundingBox();
    if (!b) throw new Error('no box');
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  test('a swipe on a row scrolls, a tap selects, and the grip reorders', async ({ page }) => {
    // Short enough for the page to scroll
    await page.setViewportSize({ width: 390, height: 360 });
    await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
    const t = tree(page);
    const finger = await touch(page);
    const river = rowOf(t, 'river');
    await river.scrollIntoViewIfNeeded();
    const start = await page.evaluate(() => window.scrollY);
    const at = await centre(river);
    // A swipe up on the row scrolls the page down, and moves no row
    await finger.drag(at, { x: at.x, y: at.y - 120 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(start + 40);
    const before = await idsOf(t);
    await page.waitForTimeout(300);
    // A tap selects
    await finger.tap(...(Object.values(await centre(river)) as [number, number]));
    await expect(river.locator('..')).toHaveAttribute('aria-selected', 'true');
    expect(await idsOf(t)).toEqual(before);
    // The grip of Pond, onto the top of River
    const grip = rowOf(t, 'pond').locator('[data-grip]');
    const target = await river.boundingBox();
    if (!target) throw new Error('no box');
    await finger.drag(await centre(grip), { x: target.x + target.width / 2, y: target.y + 3 });
    await expect
      .poll(() => idsOf(t))
      .toEqual(
        before.flatMap((id) => (id === 'pond' ? [] : id === 'river' ? ['pond', 'river'] : [id])),
      );
  });
});
