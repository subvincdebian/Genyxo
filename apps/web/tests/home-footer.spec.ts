import { test, expect } from '@playwright/test';
import { mockApi } from './fixtures';

test('footer groups fold below 800px and remain accessible with the keyboard', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 799, height: 900 });
  await page.goto('/');
  const footer = page.locator('.gx-footer');
  const legal = footer.getByRole('button', { name: 'Legal', exact: true });
  const privacy = footer.getByRole('link', { name: 'Privacy policy' });
  await expect(legal).toHaveAttribute('aria-expanded', 'false');
  await expect(privacy).toBeHidden();
  await legal.focus();
  await legal.press('Enter');
  await expect(legal).toHaveAttribute('aria-expanded', 'true');
  await expect(privacy).toBeVisible();
  await legal.press('Enter');
  await expect(privacy).toBeHidden();
  await page.setViewportSize({ width: 800, height: 900 });
  await expect(legal).toHaveAttribute('aria-expanded', 'true');
  await expect(privacy).toBeVisible();
  await expect(footer.locator('.gx-footer-wordmark')).toHaveText('Genyxo');
  await expect(footer.locator('a[href*="instagram"],a[href*="facebook"],a[href*="tiktok"],a[href*="twitter"],a[href*="x.com"]')).toHaveCount(0);
});

test('footer language selection uses the existing i18n and narrow layout fits', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const select = page.locator('.gx-footer-language').getByRole('combobox');
  await select.click();
  const list = page.getByRole('listbox');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(select).toBeFocused();
  await select.press('ArrowDown');
  await list.getByRole('option', { name: 'Українська' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'uk');
  await expect(select).toHaveText('Українська');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await expect(page.locator('.gx-footer')).toHaveCSS('margin-top', '0px');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.locator('.gx-footer-wordmark')).toHaveCSS('opacity', '1');
});

test('the footer stays visible at the very bottom of a wide, short window', async ({ page }) => {
  await mockApi(page);
  // At 1920px the wordmark is tall enough that the top of the footer leaves
  // the screen at the bottom of the page; it must not fade out when it does.
  // The page scrolls smoothly, so drive it with the wheel like a visitor.
  await page.setViewportSize({ width: 1920, height: 820 });
  await page.goto('/');
  await page.locator('.gx-scroll-ready').first().waitFor({ state: 'attached' });
  await page.mouse.move(960, 400);
  const toBottom = async () => {
    await expect(async () => {
      await page.mouse.wheel(0, 4000);
      await page.waitForTimeout(250);
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY)).toBeLessThan(2);
    }).toPass({ timeout: 30000 });
    await page.waitForTimeout(1400);
  };
  for (let pass = 0; pass < 2; pass++) {
    await toBottom();
    for (const part of ['.gx-footer-identity', '.gx-footer-nav', '.gx-footer-bottom', '.gx-footer-wordmark']) {
      await expect(page.locator(part)).toHaveCSS('opacity', '1');
    }
    await page.mouse.wheel(0, -300);
    await page.waitForTimeout(800);
  }
});
