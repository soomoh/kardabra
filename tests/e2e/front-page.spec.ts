import { expect, test } from '@playwright/test';

// The front page (kardabra.app): its sections start hidden and play once on
// scroll, so pin that nothing is ever left hidden, and that no width
// scrolls sideways (the badge and the trust shape hang past their boxes).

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

test('every section plays once scrolled to', async ({ page }) => {
  await page.goto(URL);
  const panels = page.locator('.reveal');
  await expect(panels).toHaveCount(5);
  for (const panel of await panels.all()) {
    await panel.scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 300);
    await expect(panel).toHaveClass(/\bin\b/);
  }
});

// The first screen showed blank space under the hero until a scroll
// (user, 2026-12-14): whatever is on screen at load plays with the opening.
test('nothing on the first screen waits for a scroll', async ({ page }) => {
  for (const [width, height] of [
    [1280, 1400],
    [1440, 2560],
    [390, 2000],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto(URL);
    const first = () =>
      page.evaluate(() => {
        const shown = [...document.querySelectorAll('.reveal')].filter(
          (p) => p.getBoundingClientRect().top < innerHeight,
        );
        return {
          any: shown.length > 0,
          waiting: shown.filter((p) => !p.classList.contains('in')).length,
        };
      });
    // Something below the hero is on screen, or the check proves nothing.
    expect((await first()).any, `${width}×${height}`).toBe(true);
    await expect
      .poll(async () => (await first()).waiting, {
        message: `${width}×${height}`,
        timeout: 3000,
      })
      .toBe(0);
  }
});

test('printing shows every section, scrolled to or not', async ({ page }) => {
  await page.goto(URL);
  await page.emulateMedia({ media: 'print' });
  for (const panel of await page.locator('.reveal').all()) {
    await expect(panel).toHaveCSS('opacity', '1');
    await expect(panel).toHaveCSS('translate', 'none');
  }
  for (const bar of await page.locator('.demo-merch i').all()) {
    await expect(bar).toHaveCSS('scale', '1');
  }
});

test('with reduced motion, every section shows without scrolling', async ({
  browser,
}) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(URL);
  for (const panel of await page.locator('.reveal').all()) {
    await expect(panel).toHaveCSS('opacity', '1');
  }
  await expect(page.locator('.morph .due')).toHaveCSS('opacity', '1');
  await context.close();
});

// The window's bar matched the coral field behind it (user, 2026-12-14).
test('the app window shows the other theme from the page', async ({
  browser,
}) => {
  for (const [scheme, other] of [
    ['light', 'dark'],
    ['dark', 'light'],
  ] as const) {
    const context = await browser.newContext({ colorScheme: scheme });
    const page = await context.newPage();
    await page.goto(URL);
    await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
    await expect(page.locator('.win')).toHaveAttribute('data-theme', other);
    const [field, bar] = await page.evaluate(() =>
      ['.field', '.win-bar'].map(
        (s) => getComputedStyle(document.querySelector(s)!).backgroundColor,
      ),
    );
    expect(bar, scheme).not.toBe(field);
    await context.close();
  }
});

// A one-line heading beside two-line ones broke the row (user, 2026-12-14).
test('the feature cards line up row by row', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(URL);
  // Line counts depend on the heading face, not its fallback.
  await page.evaluate(() => document.fonts.ready);
  const edges = await page.evaluate(() =>
    [...document.querySelectorAll('.feat')].map((card) => ({
      heading: Math.round(
        card.querySelector('h2')!.getBoundingClientRect().bottom,
      ),
      text: Math.round(card.querySelector('p')!.getBoundingClientRect().top),
      lines: Math.round(
        card.querySelector('h2')!.getBoundingClientRect().height /
          parseFloat(getComputedStyle(card.querySelector('h2')!).lineHeight),
      ),
    })),
  );
  expect(new Set(edges.map((e) => e.heading)).size).toBe(1);
  expect(new Set(edges.map((e) => e.text)).size).toBe(1);
  expect(edges.map((e) => e.lines)).toEqual([2, 2, 2]);
});

// The label changed over a colour halfway between due and paid, and drifted
// out of step with the shape (user, 2026-12-14).
test('due and paid labels show only on a settled colour', async ({ page }) => {
  await page.goto(URL);
  await page.locator('.morph').scrollIntoViewIfNeeded();
  const samples = await page.evaluate(
    () =>
      new Promise<{ k: string; due: number; paid: number }[]>((done) => {
        const box = document.querySelector<HTMLElement>('.morph')!;
        const out: { k: string; due: number; paid: number }[] = [];
        const started = performance.now();
        (function sample() {
          out.push({
            k: box.style.getPropertyValue('--k') || '0.0%', // unset before the first frame: due
            due: Number(getComputedStyle(box.querySelector('.due')!).opacity),
            paid: Number(getComputedStyle(box.querySelector('.paid')!).opacity),
          });
          if (performance.now() - started < 8000) requestAnimationFrame(sample);
          else done(out);
        })();
      }),
  );
  const ks = new Set(samples.map((s) => s.k));
  expect(ks.has('100.0%'), 'reaches paid').toBe(true);
  expect(
    samples.some((s) => s.paid === 1),
    'paid label shows',
  ).toBe(true);
  expect(
    samples.some((s) => s.due === 1),
    'due label shows',
  ).toBe(true);
  for (const s of samples) {
    if (s.due > 0) expect(s.k, 'due label on its colour').toBe('0.0%');
    if (s.paid > 0) expect(s.k, 'paid label on its colour').toBe('100.0%');
  }
});
