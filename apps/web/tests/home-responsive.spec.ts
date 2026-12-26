import { expect, test } from '@playwright/test';
import { authenticate, mockApi } from './fixtures';

test('navigation has one layout at every breakpoint and the menu remains usable', async ({ page }) => {
  await mockApi(page);
  await page.goto('/');
  await expect(page.locator('#loginBtn')).toBeEnabled();

  for (const width of [320, 360, 390, 600, 601, 768, 769, 900, 901, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const layout = await page.evaluate(() => {
      const burger = document.querySelector<HTMLElement>('#burger')!;
      const links = document.querySelector<HTMLElement>('.navbar .nav-links')!;
      const login = document.querySelector<HTMLElement>('#loginBtn')!;
      const nav = document.querySelector<HTMLElement>('.navbar')!;
      const bounds = [burger, links, login, nav].map((element) => element.getBoundingClientRect());
      const visible = (element: HTMLElement) => getComputedStyle(element).display !== 'none';
      return {
        burgerVisible: visible(burger),
        linksVisible: visible(links),
        bounds: bounds.map(({ left, right }) => ({ left, right })),
        loginNoWrap: getComputedStyle(login).whiteSpace === 'nowrap',
        pageFits: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    expect(layout.burgerVisible, `burger at ${width}px`).toBe(width <= 900);
    expect(layout.linksVisible, `links at ${width}px`).toBe(width > 900);
    expect(layout.pageFits, `page overflow at ${width}px`).toBeTruthy();
    expect(layout.loginNoWrap, `login wrapped at ${width}px`).toBeTruthy();
    for (const index of [2, 3, ...(width > 900 ? [1] : [])]) {
      expect(layout.bounds[index].left, `left edge at ${width}px`).toBeGreaterThanOrEqual(-1);
      expect(layout.bounds[index].right, `right edge at ${width}px`).toBeLessThanOrEqual(width + 1);
    }
  }

  await page.setViewportSize({ width: 601, height: 850 });
  await page.locator('#burger').click();
  await expect(page.locator('#burger')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#mobileMenu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#burger')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#burger').click();
  await page.locator('#closeMobileMenu').click();
  await expect(page.locator('#mobileMenu')).toBeHidden();
});

test('legacy HTML URLs resolve to clean Next.js routes', async ({ page }) => {
  await mockApi(page);
  await page.goto('/index.html');
  await expect(page).toHaveURL(/(?:127\.0\.0\.1|localhost):\d+\/$/);
  await expect(page.locator('.gx-hero h1')).toBeVisible();
  await page.goto('/chat.html');
  await expect(page).toHaveURL(/(?:127\.0\.0\.1|localhost):\d+\/chat$/);
});

test('glass follows the active section without distorting the mark or hiding links', async ({page}) => {
  await mockApi(page);
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/');
  const nav = page.locator('.navbar');
  await expect(nav).toHaveAttribute('data-surface','hero');
  const glass = nav.locator('.gx-nav-glass');
  await expect(glass).toHaveCSS('backdrop-filter',/blur/);
  for (const y of [82,118,182]) {
    await page.evaluate(y => window.scrollTo({top:y,behavior:'instant'}),y);
    await expect.poll(() => nav.locator('.gx-nav-brain').evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return Math.abs(rect.width-rect.height);
    })).toBeLessThan(0.1);
  }
  await expect(nav.locator('.nav-logo')).toBeHidden();
  for (const [section,tone] of [['#compare','dark'],['#free','dark'],['#products','packs'],['#about','light'],['.gx-footer','footer']]) {
    await page.locator(section).first().evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+scrollY,behavior:'instant'}));
    await expect(nav).toHaveAttribute('data-surface',tone);
    if(section==='#products'||section==='#about') await expect(nav.locator('[aria-current="location"]')).toHaveAttribute('href',section);
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(glass).not.toHaveAttribute('data-lens','');
  await expect(nav.locator('.gx-nav-bubble')).toHaveCSS('transition-duration','0s');
});

test('profile keeps a single round target through scroll and resize', async ({page}) => {
  await authenticate(page);
  await mockApi(page);
  await page.goto('/');
  const trigger = page.locator('.navbar button[aria-haspopup="menu"]');
  await expect(trigger).toBeEnabled();
  for (const width of [1440, 390]) {
    await page.setViewportSize({width,height:844});
    // Target the card itself so the glass is over the section, past the anchor offset.
    await page.locator('.pack-amount').first().evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+scrollY-25,behavior:'instant'}));
    await expect(page.locator('.navbar')).toHaveAttribute('data-surface','packs');
    await expect(trigger).toHaveCSS('width','44px');
    await expect(trigger).toHaveCSS('height','44px');
    await expect(page.locator('.navbar .right-side')).toHaveCSS('padding','0px');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded','true');
    await page.keyboard.press('Escape');
    await expect(trigger).toHaveAttribute('aria-expanded','false');
  }
});
