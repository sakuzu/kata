// A persistent modal in Chromium.
import { test } from '@playwright/test';
import { holdsAgainstEscape } from './modal-persistent.js';

test('a persistent modal stays open when Escape is pressed repeatedly', async ({ page }) => {
  await holdsAgainstEscape(page);
});
