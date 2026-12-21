// The drag of LayerTree with a mouse in WebKit, on the layer-tree example. The touch runs in
// Chromium only (layer-tree-drag.spec.ts), whose input it drives through CDP. The browser is set
// for this file only.
import { expect, test } from '@playwright/test';
import { dragWithMouse, idsOf } from './layer-tree-drag.js';

test.use({ browserName: 'webkit' });

test('a mouse reorders the rows of a layer and moves a row into another layer', async ({
  page,
}) => {
  await page.goto('/layer-tree/', { waitUntil: 'networkidle' });
  const t = page.getByRole('tree', { name: 'Layers' }).first();
  const rowOf = (id: string) =>
    t.locator(`[role="treeitem"][data-id="${id}"] > [data-role="list-item"]`);
  const before = await idsOf(t);
  await dragWithMouse(page, rowOf('pond'), rowOf('river'), 0.1);
  await expect
    .poll(() => idsOf(t))
    .toEqual(
      before.flatMap((id) => (id === 'pond' ? [] : id === 'river' ? ['pond', 'river'] : [id])),
    );
  await dragWithMouse(page, rowOf('river'), rowOf('to-pond'), 0.1);
  const after = await idsOf(t);
  expect(after.indexOf('river')).toBe(after.indexOf('notes') + 1);
});
