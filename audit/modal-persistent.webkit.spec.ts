// The same in WebKit, the engine of Safari.
import { test } from '@playwright/test';
import { holdsAgainstEscape } from './modal-persistent.js';

test.use({ browserName: 'webkit', launchOptions: {} });

test('a persistent modal stays open when Escape is pressed repeatedly', async ({ page }) => {
  await holdsAgainstEscape(page);
});
