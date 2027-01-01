// What a persistent modal does with Escape, for the two browsers that run it. The key has to be a
// real one: a browser closes a dialog on a repeated Escape by its own rule, which jsdom does not have.
import { expect, type Page } from '@playwright/test';

export async function holdsAgainstEscape(page: Page): Promise<void> {
  await page.goto('/modal/', { waitUntil: 'networkidle' });
  // The first modal opens with the page, and a plain one closes on Escape
  const plain = page.getByRole('dialog', { name: 'New document' });
  await expect(plain).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(plain).toBeHidden();

  await page.getByRole('button', { name: 'Remove the access…' }).click();
  const modal = page.getByRole('dialog', { name: 'No access' });
  await expect(modal).toBeVisible();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Escape');
  await page.mouse.click(2, 2);
  await page.waitForTimeout(300);
  await expect(modal).toBeVisible();
  await modal.getByRole('button', { name: 'Leave the document' }).click();
  await expect(modal).toBeHidden();
}
