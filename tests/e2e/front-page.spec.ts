import { expect, test } from '@playwright/test';

// The front page (kardabra.app): its drawings start hidden and play once on
// scroll, so pin that nothing is ever left hidden, and that no width
// scrolls sideways (the side reveals start off-screen).

const URL = 'http://localhost:4176/';

test('no width from 320 to 3840 px scrolls sideways', async ({ page }) => {
  for (const width of [320, 375, 768, 1440, 3840]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(URL);
    for (const at of [0, 0.5, 1]) {
      await page.evaluate(
        (f) => scrollTo(0, f * document.documentElement.scrollHeight),
        at,
      );
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll, `${width} px wide, ${at * 100}% down`).toBe(client);
    }
  }
});

test('every drawing plays once scrolled to', async ({ page }) => {
  await page.goto(URL);
  const panels = page.locator('.reveal');
  await expect(panels).toHaveCount(3);
  for (const panel of await panels.all()) {
    await panel.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 300);
    await expect(panel).toHaveClass(/\bin\b/);
  }
});

test('printing shows every drawing, scrolled to or not', async ({ page }) => {
  await page.goto(URL);
  await page.emulateMedia({ media: 'print' });
  for (const panel of await page.locator('.reveal').all()) {
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel).toHaveCSS('translate', 'none');
  }
  for (const part of await page.locator('.art .bar, .art .coin').all()) {
    await expect(part).toHaveCSS('opacity', '1');
    await expect(part).toHaveCSS('stroke-dashoffset', '0px');
  }
});

test('with reduced motion, every drawing shows without scrolling', async ({
  browser,
}) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(URL);
  for (const panel of await page.locator('.reveal').all()) {
    await expect(panel).toHaveCSS('opacity', '1');
  }
  await context.close();
});
