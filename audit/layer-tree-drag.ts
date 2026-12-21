// What the tests of the drag of LayerTree share (layer-tree-drag.spec.ts and its WebKit twin)
import type { Locator, Page } from '@playwright/test';

/** The ids of the rows of a tree, in order */
export const idsOf = (tree: Locator) =>
  tree
    .locator('[role="treeitem"]')
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-id') ?? ''));

/** Drags one row with the mouse onto a share of another one's height (0 its top, 1 its bottom) */
export async function dragWithMouse(page: Page, from: Locator, to: Locator, share: number) {
  const a = await from.boundingBox();
  const b = await to.boundingBox();
  if (!a || !b) throw new Error('no box');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height * share, { steps: 12 });
  await page.mouse.up();
}
