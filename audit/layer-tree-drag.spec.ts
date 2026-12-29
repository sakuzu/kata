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

test('a row is dragged from an image in it, which the browser would drag on its own', async ({
  page,
}) => {
  await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
  const t = tree(page);
  const pond = rowOf(t, 'pond');
  await pond.evaluate((el) => {
    const img = document.createElement('img');
    img.src =
      'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="16" height="16"/%3E';
    img.style.cssText = 'position: absolute; left: 50%; width: 16px; height: 16px';
    el.append(img);
  });
  const img = await pond.locator('img').boundingBox();
  const river = await rowOf(t, 'river').boundingBox();
  if (!img || !river) throw new Error('no box');
  await page.mouse.move(img.x + 8, img.y + 8);
  await page.mouse.down();
  await page.mouse.move(img.x + 8, river.y + river.height * 0.1, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => (await idsOf(t)).slice(4, 6)).toEqual(['pond', 'river']);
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

test('the line of a drop at the end of the list adds nothing to scroll', async ({ page }) => {
  await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
  const t = tree(page);
  const frame = t.locator('xpath=ancestor::*[@data-role="surface"]');
  await frame.evaluate((el) => {
    el.style.overflow = 'auto';
  });
  const over = () => frame.evaluate((el) => el.scrollHeight - el.clientHeight);
  expect(await over()).toBe(0);
  const from = await rowOf(t, 'sketch').boundingBox();
  const last = await rowOf(t, 'background').boundingBox();
  if (!from || !last) throw new Error('no box');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, last.y + last.height - 2, { steps: 10 });
  await expect(t.locator('[data-role="rule"]')).toHaveCount(1);
  expect(await over()).toBe(0);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('an element that starts to scroll during the drag, as a group opens, scrolls at its edge', async ({
  page,
}) => {
  await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
  const t = tree(page);
  await rowOf(t, 'sketch').getByRole('button').first().click();
  await expect(rowOf(t, 'river')).toHaveCount(0);
  // The frame of the tree, as tall as the rows there are now
  const frame = t.locator('xpath=ancestor::*[@data-role="surface"]');
  await frame.evaluate((el) => {
    el.style.height = `${el.getBoundingClientRect().height + 1}px`;
    el.style.overflow = 'auto';
  });
  const top = () => frame.evaluate((el) => el.scrollTop);
  const from = await rowOf(t, 'to-pond').boundingBox();
  const over = await rowOf(t, 'sketch').boundingBox();
  const box = await frame.boundingBox();
  if (!from || !over || !box) throw new Error('no box');
  const x = from.x + from.width / 2;
  await page.mouse.move(x, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, over.y + over.height / 2, { steps: 8 });
  // Held over the closed group, it opens and its rows no longer fit
  await expect(rowOf(t, 'river')).toBeVisible();
  expect(await top()).toBe(0);
  await page.mouse.move(x, box.y + box.height - 4, { steps: 4 });
  await expect.poll(top).toBeGreaterThan(20);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

// 10,000 rows in a panel (layer-tree-rows): only the rows in sight are in the DOM
test.describe('many rows', () => {
  const panel = (page: Page) => page.locator('section[data-role="panel"] > .scroll');
  const topOf = (page: Page) => panel(page).evaluate((el) => el.scrollTop);
  // The ids of the rows whose boxes are in the visible part of the panel, from the top, and the
  // part of its height that they do not cover (the tree is taller than it there)
  const inSight = (page: Page) =>
    panel(page).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const rows = [...el.querySelectorAll('[role="treeitem"]')]
        .map((r) => ({ id: r.getAttribute('data-id'), box: r.getBoundingClientRect() }))
        .filter((r) => r.box.bottom > box.top + 0.5 && r.box.top < box.bottom - 0.5)
        .sort((a, b) => a.box.top - b.box.top);
      const covered = rows.reduce(
        (sum, r) => sum + Math.min(r.box.bottom, box.bottom) - Math.max(r.box.top, box.top),
        0,
      );
      return { ids: rows.map((r) => r.id), empty: box.height - covered };
    });
  let errors: string[] = [];
  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.setViewportSize({ width: 1024, height: 700 });
    await page.goto('/layer-tree-rows/', { waitUntil: 'networkidle' });
    await expect(rowOf(tree(page), 'shop-1')).toBeVisible();
  });
  test.afterEach(() => expect(errors).toEqual([]));

  test('a few rows are in the DOM, they cover the panel wherever it scrolls, and End works', async ({
    page,
  }) => {
    const t = tree(page);
    expect(await t.locator('[role="treeitem"]').count()).toBeLessThan(50);
    for (const top of [3000, 150_001, 400]) {
      await panel(page).evaluate((el, y) => {
        el.scrollTop = y;
      }, top);
      await expect.poll(async () => Math.abs((await inSight(page)).empty)).toBeLessThan(1);
      expect(await t.locator('[role="treeitem"]').count()).toBeLessThan(50);
    }
    await rowOf(t, 'shop-5').focus();
    await page.keyboard.press('End');
    await expect(rowOf(t, 'note-3')).toBeFocused();
    await expect(rowOf(t, 'note-3')).toBeInViewport({ ratio: 0.99 });
    // What comes after the tree is right under its last row
    const last = await rowOf(t, 'note-3').boundingBox();
    const after = await page.getByText('Background').locator('xpath=..').boundingBox();
    if (!last || !after) throw new Error('no box');
    expect(after.y).toBeGreaterThanOrEqual(last.y + last.height - 1);
    expect(after.y - last.y - last.height).toBeLessThan(30);
  });

  test('the last row stays whole after End when the rows above those in sight are taller', async ({
    page,
  }) => {
    const t = tree(page);
    // Nothing after the tree, so that the end of the rows is the end of the scroller
    const alone = () =>
      t.evaluate((el) => {
        let up: Element | null = el;
        for (; up && !up.matches('section[data-role="panel"] > .scroll'); up = up.parentElement)
          for (let next = up.nextElementSibling; next; next = next.nextElementSibling)
            (next as HTMLElement).style.display = 'none';
      });
    const end = async () => {
      await alone();
      await rowOf(t, 'shop-5').focus();
      await page.keyboard.press('End');
      await expect(rowOf(t, 'note-3')).toBeFocused();
      await page.waitForTimeout(200);
    };
    await end();
    const first = Number((await inSight(page)).ids[0]?.split('-')[1]);
    await page.reload({ waitUntil: 'networkidle' });
    const above = Array.from({ length: 6 }, (_, i) => `[data-id="shop-${first - 1 - i}"]`);
    await page.addStyleTag({ content: `:is(${above.join()}) { min-height: 60px; }` });
    await end();
    const taller = await t.locator(`[data-id="shop-${first - 1}"]`).boundingBox();
    expect(taller?.height).toBeGreaterThanOrEqual(60);
    const last = await rowOf(t, 'note-3').boundingBox();
    const box = await panel(page).boundingBox();
    if (!last || !box) throw new Error('no box');
    expect(last.y + last.height).toBeLessThanOrEqual(box.y + box.height + 1);
  });

  test('what is seen stays when rows come in at the front and a row above it grows', async ({
    page,
  }) => {
    const t = tree(page);
    await rowOf(t, 'shops').click();
    await expect(t.getByText('New shapes go into this layer.')).toBeVisible();
    await panel(page).evaluate((el) => {
      el.scrollTop = 200;
    });
    const before = await inSight(page);
    const y = (await rowOf(t, before.ids[2] ?? '').boundingBox())?.y ?? 0;
    // The line under the first row goes, above what is seen
    await rowOf(t, before.ids[2] ?? '').click();
    await expect(t.getByText('New shapes go into this layer.')).toHaveCount(0);
    const at = async () => (await rowOf(t, before.ids[2] ?? '').boundingBox())?.y ?? 0;
    await expect.poll(async () => Math.abs((await at()) - y)).toBeLessThan(1);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Add 5 in front' }).click();
    await page.waitForTimeout(100);
    expect(Math.abs((await at()) - y)).toBeLessThan(1);
    // At the front, what comes in is seen
    await panel(page).evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.getByRole('button', { name: 'Add 5 in front' }).click();
    await expect(rowOf(t, 'new-16')).toBeInViewport();
    expect(await topOf(page)).toBe(0);
  });

  test('a drag held at the edge crosses 10,000 rows in 10 seconds, over drawn rows', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const t = tree(page);
    const from = await rowOf(t, 'shop-1').boundingBox();
    const box = await panel(page).boundingBox();
    if (!from || !box) throw new Error('no box');
    const x = from.x + from.width / 2;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    // Each frame: how long since the last one, and what the rows leave empty at the bottom edge
    await panel(page).evaluate((el) => {
      const seen = { frames: 0, slowest: 0, empty: 0, ms: 0, px: el.scrollHeight };
      (window as unknown as { seen: typeof seen }).seen = seen;
      const start = performance.now();
      let last = start;
      const edge = el.getBoundingClientRect();
      const step = (now: number) => {
        seen.frames++;
        seen.slowest = Math.max(seen.slowest, now - last);
        last = now;
        // In a task of its own, after every callback of this frame
        setTimeout(() => {
          const under = document.elementFromPoint(edge.left + 60, edge.bottom - 60);
          if (!under?.closest('[role="treeitem"]')) seen.empty++;
        });
        if (el.scrollTop + el.clientHeight < el.scrollHeight - 1) requestAnimationFrame(step);
        else seen.ms = performance.now() - start;
      };
      requestAnimationFrame(step);
    });
    // 4px inside the bottom edge
    await page.mouse.move(x, box.y + box.height - 4, { steps: 8 });
    const read = () =>
      page.evaluate(
        () =>
          (window as unknown as { seen: Record<'frames' | 'slowest' | 'empty' | 'ms', number> })
            .seen,
      );
    await expect.poll(async () => (await read()).ms, { timeout: 20_000 }).toBeGreaterThan(0);
    const seen = await read();
    console.log(`10,000 rows crossed: ${JSON.stringify(seen)}`);
    expect(seen.ms).toBeLessThan(10_000);
    // Rows are drawn in each frame (the last ones show what comes after the tree)
    expect(seen.empty).toBeLessThan(5);
    // The dragged row is still in the DOM, 10,000 rows away
    await expect(t.locator('[role="treeitem"][data-id="shop-1"][data-dragging]')).toHaveCount(1);
    expect(await t.locator('[role="treeitem"]').count()).toBeLessThan(50);
    // Onto the top of the last note: into Notes
    const note = await rowOf(t, 'note-3').boundingBox();
    if (!note) throw new Error('no box');
    await page.mouse.move(x, note.y + 3, { steps: 4 });
    await page.mouse.up();
    await expect(rowOf(t, 'shop-1')).toBeInViewport();
    const ids = await idsOf(t);
    expect(ids.slice(-4)).toEqual(['note-1', 'note-2', 'shop-1', 'note-3']);
  });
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
